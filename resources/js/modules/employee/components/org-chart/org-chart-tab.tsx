import { useT } from '@/lang';
import { ROW_INTENT_MS } from '@/shared/components/data-table';
import { EmptyState } from '@/shared/components/empty-state';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { localName, otherName } from '@/shared/lib/local-name';
import { markMenuItemPicked, rememberMenuTrigger } from '@/shared/lib/menu-return-focus';
import { matchesAllWords } from '@/shared/lib/search-words';
import { cn } from '@/shared/lib/utils';
import type { OrgChartNode } from '@/shared/types';
import { Skeleton } from '@/shared/ui/skeleton';
import { useUiStore } from '@/stores/ui';
import {
    Background,
    Controls,
    getViewportForBounds,
    Position,
    ReactFlow,
    ReactFlowProvider,
    useReactFlow,
    useStore,
    useUpdateNodeInternals,
    type Edge,
    type NodeChange,
    type NodeHandle,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useOrgChart, usePrefetchEmployee } from '../../hooks/use-employees';
import { useOrgLayout } from '../../hooks/use-org-layout';
import { ORG_MOTION_MS, prefersReducedMotion, useOrgMotion } from '../../hooks/use-org-motion';
import { useOrgTurn } from '../../hooks/use-org-turn';
import { easeOut, joinBoxes, keepCard, keepLine, personInMiddle, placeCard, topHead, viewBox, viewKeepingMiddle } from '../../lib/org-motion';
import {
    deptColor,
    layoutBounds,
    layoutPositions,
    loneIds,
    NODE_H,
    NODE_W,
    nodesWithReports,
    rootIds,
    startingFolds,
    teamBounds,
    visibleGraph,
    type OrgDir,
    type OrgFlowNode,
    type OrgNodeData,
} from '../../lib/org-tree';
import { OrgChartToolbar } from './org-chart-toolbar';
import { OrgLoneHeading } from './org-lone-heading';
import { OrgMinimap } from './org-minimap';
import { OrgNode } from './org-node';

const nodeTypes = { orgNode: OrgNode };

// Fixed props, so a frame of card motion does not reset React Flow's settings
const FIT_VIEW_OPTIONS = { padding: 0.05 };
const PRO_OPTIONS = { hideAttribution: true };

const HANDLE = { width: 6, height: 6 };
/** Where lines meet a card, given up front so a line to a card off screen (not in the page) is still drawn. */
const CARD_HANDLES: Record<OrgDir, NodeHandle[]> = {
    TB: [
        { ...HANDLE, type: 'target', position: Position.Top, x: NODE_W / 2 - 3, y: -3 },
        { ...HANDLE, type: 'source', position: Position.Bottom, x: NODE_W / 2 - 3, y: NODE_H - 3 },
    ],
    LR: [
        { ...HANDLE, type: 'target', position: Position.Left, x: -3, y: NODE_H / 2 - 3 },
        { ...HANDLE, type: 'source', position: Position.Right, x: NODE_W - 3, y: NODE_H / 2 - 3 },
    ],
};

// React Flow's zoom buttons stay white in dark mode unless told otherwise
const DARK_CONTROLS =
    'dark:border-border dark:border dark:[--xy-controls-button-background-color-hover:var(--accent)] dark:[--xy-controls-button-background-color:var(--card)] dark:[--xy-controls-button-border-color:var(--border)]';

// Zoom bounds; minZoom low so deep trees fit
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 2.5;
// How close the camera comes to one person, after a search pick or a fold
const FOCUS_ZOOM = 2.2;

/**
 * A camera move that zooms straight from one view to the next. React Flow's default flies: it zooms out past both
 * views on a long trip, which puts hundreds of cards on screen at once.
 */
const cameraMove = (duration: number) => ({ duration: prefersReducedMotion() ? 0 : duration, ease: easeOut, interpolate: 'linear' as const });

/** Fades the chart in after it changed in one step, so the swap reads as a change and not a flicker. */
function fadeChartIn(pane: HTMLElement | null) {
    if (!prefersReducedMotion()) {
        pane?.querySelector('.react-flow__viewport')?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
    }
}

/** Folded heads, and the head folded or opened last (`opened` true when their team just opened). */
type Folds = { collapsed: Set<number>; focus: { id: number; opened: boolean } | null };
// Trackpad pinch (ctrl+wheel, tiny deltas) vs mouse wheel (big notches)
const PINCH_SENSITIVITY = 0.02;
const WHEEL_SENSITIVITY = 0.003;

/** One search text per person for both the suggestions and the dimming: names (also without the space), code, title, section, department. */
function orgSearchText(n: {
    name: string;
    name_th?: string | null;
    code: string;
    title?: string | null;
    section?: string | null;
    section_th?: string | null;
    department?: string | null;
    department_th?: string | null;
    department_code?: string | null;
}): string {
    const joined = (name?: string | null) => (name ?? '').replace(/\s+/g, '');
    return [
        n.name,
        joined(n.name),
        n.name_th,
        joined(n.name_th),
        n.code,
        n.title,
        n.section,
        n.section_th,
        n.department,
        n.department_th,
        n.department_code,
    ]
        .filter(Boolean)
        .join(' ');
}

/** The org chart card an event happened in, if any. */
function cardOf(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('.react-flow__node') : null;
}

/** Runs `cb` once the next frame has been painted; returns a cancel function. */
function afterPaint(cb: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
        timer = setTimeout(cb);
    });
    return () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
    };
}

function OrgChartInner({ data, onOpenProfile }: { data: OrgChartNode[]; onOpenProfile?: (id: number) => void }) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    // Folded heads, and who was folded or opened last so the camera can go to them
    const [folds, setFolds] = useState<Folds>({ collapsed: new Set(), focus: null });
    const { collapsed } = folds;
    const [dir, setDir] = useState<OrgDir>('TB');
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [query, setQuery] = useState('');
    const rf = useReactFlow();
    // Lets a "jump to person" skip the next auto-refit
    const skipFit = useRef(false);
    const paneRef = useRef<HTMLDivElement | null>(null);
    const turnLayerRef = useRef<HTMLDivElement | null>(null);
    const turn = useOrgTurn(paneRef, turnLayerRef);

    // Opens on as many whole levels as the canvas has room for; nothing is laid out before that is known
    const [opened, setOpened] = useState(false);
    const openingFolds = useCallback(() => {
        const width = paneRef.current?.clientWidth || window.innerWidth;
        const height = paneRef.current?.clientHeight || window.innerHeight / 2;
        return startingFolds(data, dir, { width, height });
    }, [data, dir]);
    useLayoutEffect(() => {
        if (opened) {
            return;
        }
        setFolds({ collapsed: openingFolds(), focus: null });
        setOpened(true);
    }, [opened, openingFolds]);

    // Wheel zoom toward the cursor; capture phase keeps it from React Flow, touch pinch stays with React Flow
    useEffect(() => {
        const el = paneRef.current;
        if (!el) {
            return;
        }
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            turn.stop();
            const { x, y, zoom } = rf.getViewport();
            // Normalise line-mode deltas (Firefox) to roughly pixel scale.
            const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
            // Trackpad pinch (ctrlKey) zooms faster than a mouse wheel
            const sensitivity = e.ctrlKey || e.metaKey ? PINCH_SENSITIVITY : WHEEL_SENSITIVITY;
            const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * Math.exp(-delta * sensitivity)));
            if (next === zoom) {
                return;
            }
            // Keep the point under the cursor fixed; over the minimap, the middle of the canvas
            const rect = el.getBoundingClientRect();
            const onMinimap = (e.target as Element | null)?.closest('[data-org-minimap]') != null;
            const px = onMinimap ? rect.width / 2 : e.clientX - rect.left;
            const py = onMinimap ? rect.height / 2 : e.clientY - rect.top;
            const fx = (px - x) / zoom;
            const fy = (py - y) / zoom;
            rf.setViewport({ x: px - fx * next, y: py - fy * next, zoom: next });
        };
        el.addEventListener('wheel', onWheel, { passive: false, capture: true });
        return () => el.removeEventListener('wheel', onWheel, { capture: true });
    }, [rf, turn]);

    const withReports = useMemo(() => nodesWithReports(data), [data]);
    const roots = useMemo(() => rootIds(data), [data]);
    const managerOf = useMemo(() => new Map(data.map((n) => [n.id, n.manager_id])), [data]);
    const lone = useMemo(() => loneIds(data), [data]);
    const personById = useMemo(() => new Map(data.map((n) => [n.id, n])), [data]);
    const fullEdges = useMemo(() => visibleGraph(data, new Set()).edges, [data]);

    // Layout of the whole chart (off the main thread), used as is while nothing is folded
    const layout = useOrgLayout(data, dir);
    const layoutDir = layout?.dir ?? dir;
    const pending = !layout || layout.dir !== dir || layout.data !== data;

    // Paint the tab first, then mount the heavy canvas, then fade it in
    const [painted, setPainted] = useState(false);
    const [shown, setShown] = useState(false);
    const mountCanvas = painted && layout != null;
    useEffect(() => afterPaint(() => setPainted(true)), []);
    useEffect(() => {
        if (mountCanvas && !shown) {
            return afterPaint(() => setShown(true));
        }
    }, [mountCanvas, shown]);

    const toggle = useCallback((id: number) => {
        setFolds(({ collapsed: prev }) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return { collapsed: next, focus: { id, opened: prev.has(id) } };
        });
    }, []);

    // A direction change fits the whole chart, so the last fold's focus no longer applies
    const changeDir = useCallback((next: OrgDir) => {
        setDir(next);
        setFolds((prev) => (prev.focus ? { ...prev, focus: null } : prev));
    }, []);

    // Click, Enter and Space select through React Flow
    const onNodesChange = useCallback((changes: NodeChange<OrgFlowNode>[]) => {
        for (const change of changes) {
            if (change.type !== 'select') {
                continue;
            }
            const id = Number(change.id);
            setSelectedId((prev) => (change.selected ? id : prev === id ? null : prev));
        }
    }, []);

    // The latest opener sits in a ref, so the card handlers stay the same while the page re-renders
    const canOpenProfile = onOpenProfile != null;
    const openProfileRef = useRef(onOpenProfile);
    useLayoutEffect(() => {
        openProfileRef.current = onOpenProfile;
    });

    // The profile hands focus back to the card that opened it when it closes
    const openProfileFrom = useCallback((card: HTMLElement | null, id: number) => {
        if (card) {
            rememberMenuTrigger(card);
            markMenuItemPicked();
        }
        openProfileRef.current?.(id);
    }, []);

    // Clicking a card opens its profile; without one, clicking the selected card again clears it
    const onNodeClick = useCallback(
        (e: React.MouseEvent, node: OrgFlowNode) => {
            if (canOpenProfile) {
                openProfileFrom(cardOf(e.target), Number(node.id));
                return;
            }
            if (node.selected) {
                setSelectedId(null);
            }
        },
        [canOpenProfile, openProfileFrom],
    );

    // The profile is read ahead while a card holds the pointer, is pressed or takes focus
    const prefetchEmployee = usePrefetchEmployee();
    const intentTimer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(intentTimer.current), []);
    const onNodeMouseEnter = useCallback(
        (_: unknown, node: OrgFlowNode) => {
            window.clearTimeout(intentTimer.current);
            intentTimer.current = window.setTimeout(() => prefetchEmployee(Number(node.id)), ROW_INTENT_MS);
        },
        [prefetchEmployee],
    );
    const onNodeMouseLeave = useCallback(() => window.clearTimeout(intentTimer.current), []);
    const clearSelection = useCallback(() => setSelectedId(null), []);
    const ariaLabels = useMemo(() => {
        const description = t(canOpenProfile ? 'org_node_a11y_profile' : 'org_node_a11y');
        return { 'node.a11yDescription.default': description, 'node.a11yDescription.keyboardDisabled': description };
    }, [t, canOpenProfile]);
    const onCanvasPointerDownCapture = useCallback(
        (e: React.PointerEvent) => {
            turn.stop();
            if (!canOpenProfile) {
                return;
            }
            const card = cardOf(e.target);
            if (card?.dataset.id && !(e.target as Element).closest('button')) {
                prefetchEmployee(Number(card.dataset.id));
            }
        },
        [prefetchEmployee, canOpenProfile, turn],
    );
    const onCanvasFocusCapture = useCallback(
        (e: React.FocusEvent) => {
            const card = e.target as HTMLElement;
            if (card.classList.contains('react-flow__node') && card.dataset.id) {
                prefetchEmployee(Number(card.dataset.id));
            }
        },
        [prefetchEmployee],
    );

    // Escape always clears (React Flow would select an unselected focused card instead); Enter on a card opens its profile
    const onCanvasKeyDownCapture = useCallback(
        (e: React.KeyboardEvent) => {
            turn.stop();
            if (e.key === 'Escape') {
                e.stopPropagation();
                setSelectedId(null);
                return;
            }
            const card = e.target as HTMLElement;
            if (e.key === 'Enter' && !e.repeat && canOpenProfile && card.classList.contains('react-flow__node') && card.dataset.id) {
                openProfileFrom(card, Number(card.dataset.id));
            }
        },
        [canOpenProfile, openProfileFrom, turn],
    );

    // Search dims non-matching cards, with the same text the suggestions search
    const q = query.trim().toLowerCase();
    const matchSet = useMemo(() => {
        if (!q) {
            return null;
        }
        const s = new Set<number>();
        for (const n of data) {
            if (matchesAllWords(orgSearchText(n), q)) {
                s.add(n.id);
            }
        }
        return s;
    }, [q, data]);

    const { visibleIds, edges, levels } = useMemo(() => visibleGraph(data, collapsed), [data, collapsed]);

    // Laid out again from the cards in view after a fold, so a folded team gives its room to its neighbours
    const target = useMemo(() => {
        if (!layout || !opened) {
            return null;
        }
        const ids = data.filter((n) => visibleIds.has(n.id)).map((n) => n.id);
        const positions = collapsed.size === 0 ? layout.positions : layoutPositions(ids, edges, layoutDir, fullEdges);
        return new Map(ids.filter((id) => positions.has(id)).map((id) => [id, positions.get(id)!]));
    }, [layout, opened, data, visibleIds, collapsed, edges, layoutDir, fullEdges]);

    // Where the last fold sends the camera: onto the folded card, or around the card and the team that opened
    const paneWidth = useStore((s) => s.width);
    const paneHeight = useStore((s) => s.height);
    const cameraTo = useMemo(() => {
        const bounds = folds.focus && target && teamBounds(folds.focus.id, target, edges, folds.focus.opened);
        return bounds && paneWidth > 0 ? getViewportForBounds(bounds, paneWidth, paneHeight, MIN_ZOOM, FOCUS_ZOOM, 0.1) : null;
    }, [folds.focus, target, edges, paneWidth, paneHeight]);

    // The chart the camera passes over on its way there; cards that stay outside it jump instead of gliding
    const seenDuringMove = useCallback(
        () => cameraTo && joinBoxes(viewBox(rf.getViewport(), paneWidth, paneHeight), viewBox(cameraTo, paneWidth, paneHeight)),
        [cameraTo, rf, paneWidth, paneHeight],
    );

    // Cards glide to their new places after a fold; a direction change turns them on a layer of its own (useOrgTurn)
    const motion = useOrgMotion(target, collapsed, managerOf, seenDuringMove);
    const targetRef = useRef(target);
    const cameraRef = useRef(cameraTo);
    const glidingRef = useRef(false);
    const turnDataRef = useRef({ lines: edges, lineOpacity: 1, managerOf });
    useLayoutEffect(() => {
        targetRef.current = target;
        cameraRef.current = cameraTo;
        glidingRef.current = motion?.moves != null;
        turnDataRef.current = { lines: edges, lineOpacity: matchSet ? 0.12 : 1, managerOf };
    });

    // One card per person, open or not, so a closing card can still be drawn while it folds away
    const cards = useMemo(() => {
        const byId = new Map<number, OrgFlowNode>();
        for (const n of data) {
            byId.set(
                n.id,
                keepCard(n, {
                    id: String(n.id),
                    type: 'orgNode',
                    position: { x: 0, y: 0 },
                    // Size up front, so a card that moves is not measured again
                    width: NODE_W,
                    height: NODE_H,
                    measured: { width: NODE_W, height: NODE_H },
                    handles: CARD_HANDLES[layoutDir],
                    selected: selectedId === n.id,
                    ariaLabel: localName(n, lang),
                    className:
                        'rounded-[15px] focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                    data: {
                        ...n,
                        collapsed: collapsed.has(n.id),
                        hasReports: withReports.has(n.id),
                        isRoot: roots.has(n.id),
                        selected: selectedId === n.id,
                        dimmed: matchSet ? !matchSet.has(n.id) : false,
                        searchName:
                            matchSet?.has(n.id) && !matchesAllWords(orgSearchText({ ...n, name: localName(n, lang), name_th: null }), q)
                                ? otherName(n, lang)
                                : null,
                        dir: layoutDir,
                        color: deptColor(n.department_code),
                        onToggle: toggle,
                    } satisfies OrgNodeData,
                }),
            );
        }
        return byId;
    }, [data, collapsed, withReports, roots, selectedId, matchSet, q, layoutDir, toggle, lang]);

    const lines = useMemo(
        () =>
            edges.map((e): Edge => {
                const hot = selectedId != null && (e.source === selectedId || e.target === selectedId);
                const dim = matchSet != null && !(matchSet.has(e.source) && matchSet.has(e.target));
                const line: Edge = {
                    id: `${e.source}-${e.target}`,
                    source: String(e.source),
                    target: String(e.target),
                    type: 'smoothstep',
                    zIndex: hot ? 5 : 0,
                    style: hot
                        ? { stroke: 'var(--brand)', strokeWidth: 2.4 }
                        : { stroke: 'var(--oc-edge)', strokeWidth: 1.6, opacity: dim ? 0.12 : 1 },
                };
                const person = personById.get(e.target);
                return person ? keepLine(person, line) : line;
            }),
        [edges, selectedId, matchSet, personById],
    );

    // Every frame: open cards at their place now, plus closing cards with their lines, all kept in the same order
    const { rfNodes, rfEdges } = useMemo(() => {
        const moves = motion?.moves;
        const shown = easeOut(motion?.t ?? 1);
        const nodes: OrgFlowNode[] = [];
        const closingLines: Edge[] = [];
        for (const n of data) {
            const fade = moves?.get(n.id)?.fade ?? null;
            const card = cards.get(n.id)!;
            const position = motion?.positions.get(n.id);
            if (fade === 'out' && position) {
                nodes.push(placeCard(card, position, 1 - shown, true));
                const head = managerOf.get(n.id);
                if (head != null && motion?.positions.has(head)) {
                    closingLines.push({
                        id: `${head}-${n.id}`,
                        source: String(head),
                        target: String(n.id),
                        type: 'smoothstep',
                        style: { stroke: 'var(--oc-edge)', strokeWidth: 1.6, opacity: 1 - shown },
                    });
                }
            } else if (visibleIds.has(n.id) && position) {
                nodes.push(placeCard(card, position, fade === 'in' ? shown : null, false));
            }
        }
        return { rfNodes: nodes, rfEdges: closingLines.length > 0 ? [...lines, ...closingLines] : lines };
    }, [motion, data, cards, managerOf, visibleIds, lines]);

    // Top-left corner of the group of people with neither a manager nor reports
    const loneCorner = useMemo(() => {
        const places = [...lone].flatMap((id) => motion?.positions.get(id) ?? []);
        return places.length > 0 ? { x: Math.min(...places.map((p) => p.x)), y: Math.min(...places.map((p) => p.y)) } : null;
    }, [lone, motion]);
    const mapColor = useCallback((id: number) => deptColor(personById.get(id)?.department_code ?? null), [personById]);

    // A direction change moves every card's handles, so all cards are measured again in one go
    const remeasure = useUpdateNodeInternals();
    const measuredDir = useRef(layoutDir);
    useEffect(() => {
        if (measuredDir.current === layoutDir) {
            return;
        }
        measuredDir.current = layoutDir;
        remeasure(rf.getNodes().map((n) => n.id));
    }, [layoutDir, remeasure, rf]);

    // Fit the whole tree where the cards end up, lifted slightly above centre by padding the bottom of the bounds
    const fitChart = useCallback(
        (move?: ReturnType<typeof cameraMove>) => {
            const b = layoutBounds(targetRef.current);
            if (!b) {
                return;
            }
            const lifted = { x: b.x, y: b.y, width: b.width, height: b.height + Math.max(40, b.height * 0.05) };
            rf.fitBounds(lifted, { padding: 0.05, ...move });
        },
        [rf],
    );
    const runFit = useCallback(() => {
        turn.stop();
        fitChart(cameraMove(360));
    }, [fitChart, turn]);

    // The last layout the camera was set for, to find who was in the middle before a direction change
    const lastLayout = useRef<{ dir: OrgDir; places: typeof target }>({ dir: layoutDir, places: null });

    // A direction change copies the cards on screen before React Flow moves them
    useLayoutEffect(() => {
        if (lastLayout.current.places && lastLayout.current.dir !== layoutDir && !prefersReducedMotion()) {
            turn.hold();
        }
    }, [layoutDir, turn]);

    // The camera moves with the cards: over the same time when they glide, in the same frame when the chart jumps
    useEffect(() => {
        const { dir: lastDir, places } = lastLayout.current;
        const turning = lastDir !== layoutDir && places != null;
        if (!turning) {
            turn.stop();
        }
        if (skipFit.current) {
            skipFit.current = false;
            return;
        }
        const move = glidingRef.current ? cameraMove(ORG_MOTION_MS) : undefined;
        if (!move && !turning) {
            fadeChartIn(paneRef.current);
        }
        if (cameraRef.current) {
            rf.setViewport(cameraRef.current, move);
            return;
        }
        // A chart too big to fit turns around the person in the middle of the screen
        const pane = { width: paneRef.current?.clientWidth ?? 0, height: paneRef.current?.clientHeight ?? 0 };
        const after = targetRef.current;
        const bounds = layoutBounds(after);
        const tooBig = bounds != null && (bounds.width * MIN_ZOOM > pane.width || bounds.height * MIN_ZOOM > pane.height);
        if (!turning || !after) {
            fitChart(move);
            return;
        }
        const from = rf.getViewport();
        const middle = personInMiddle(from, places, after, pane);
        const kept = tooBig ? viewKeepingMiddle(from, places, after, pane) : null;
        if (kept) {
            rf.setViewport(kept);
        } else {
            fitChart();
        }
        // A chart that fits turns around the head of the tree in the middle, a bigger one around the person there
        const hub = middle != null && !kept ? topHead(middle, turnDataRef.current.managerOf, after) : middle;
        const played =
            hub != null &&
            turn.play({
                before: { places, view: from },
                after: { places: after, view: rf.getViewport() },
                hub,
                dir: layoutDir,
                lines: turnDataRef.current.lines,
                lineOpacity: turnDataRef.current.lineOpacity,
            });
        if (!played) {
            fadeChartIn(paneRef.current);
        }
    }, [layoutDir, collapsed, fitChart, rf, turn]);

    useEffect(() => {
        lastLayout.current = { dir: layoutDir, places: target };
    }, [layoutDir, target]);

    const anyCollapsed = collapsed.size > 0;
    // Collapse all goes back to the view the chart opened with; a chart that fits whole folds down to its heads
    const toggleAll = useCallback(() => {
        const opening = openingFolds();
        const folded = opening.size > 0 ? opening : new Set(withReports);
        setFolds((prev) => ({ collapsed: prev.collapsed.size > 0 ? new Set() : folded, focus: null }));
    }, [openingFolds, withReports]);

    // Jump to + highlight a person picked from the search suggestions.
    const focusPerson = useCallback(
        (id: number) => {
            turn.stop();
            // Expand any collapsed ancestors so the target is actually rendered.
            const byId = new Map(data.map((n) => [n.id, n]));
            const ancestors = new Set<number>();
            let cur = byId.get(id)?.manager_id ?? null;
            while (cur != null && byId.has(cur) && !ancestors.has(cur)) {
                ancestors.add(cur);
                cur = byId.get(cur)?.manager_id ?? null;
            }
            setFolds((prev) => {
                if (![...ancestors].some((a) => prev.collapsed.has(a))) {
                    return prev;
                }
                // Skip the refit so the zoom-to-person below wins
                skipFit.current = true;
                const next = new Set(prev.collapsed);
                ancestors.forEach((a) => next.delete(a));
                return { collapsed: next, focus: null };
            });
            setSelectedId(id);
            setQuery('');
            // Defer until the card is laid out, then zoom in on where it ends up
            setTimeout(() => {
                const spot = targetRef.current?.get(id);
                if (!spot) {
                    return;
                }
                rf.setCenter(spot.x + NODE_W / 2, spot.y + NODE_H / 2, { zoom: FOCUS_ZOOM, ...cameraMove(520) });
            }, 90);
        },
        [data, rf, turn],
    );

    const people = useMemo(
        () =>
            data.map((n) => ({
                id: n.id,
                nameEn: n.name,
                nameTh: n.name_th,
                code: n.code,
                color: deptColor(n.department_code),
                resigned: n.resigned,
                search: orgSearchText(n),
            })),
        [data],
    );

    return (
        <div className="space-y-3">
            <div>
                <h2 className="text-foreground text-base font-semibold">{t('org_heading')}</h2>
                <p className="text-muted-foreground mt-0.5 text-xs">{t(canOpenProfile ? 'org_subtitle_profile' : 'org_subtitle')}</p>
            </div>
            <div className="border-border flex h-[65dvh] flex-col overflow-hidden rounded-lg border">
                <OrgChartToolbar
                    stats={{ total: visibleIds.size, levels, managers: withReports.size }}
                    query={query}
                    onQueryChange={setQuery}
                    people={people}
                    onPick={focusPerson}
                    dir={dir}
                    onDirChange={changeDir}
                    anyCollapsed={anyCollapsed}
                    onToggleAll={toggleAll}
                    onFit={runFit}
                />
                <div
                    ref={paneRef}
                    onKeyDownCapture={onCanvasKeyDownCapture}
                    onPointerDownCapture={onCanvasPointerDownCapture}
                    onFocusCapture={canOpenProfile ? onCanvasFocusCapture : undefined}
                    className="bg-background relative min-h-0 flex-1"
                >
                    {(!shown || pending) && <OrgChartSpinner className={cn('bg-background/70 absolute inset-0 z-10', shown && 'org-late-spinner')} />}
                    {mountCanvas && (
                        <ReactFlow
                            className={cn('transition-opacity duration-300 motion-reduce:transition-none', shown ? 'opacity-100' : 'opacity-0')}
                            nodes={rfNodes}
                            edges={rfEdges}
                            nodeTypes={nodeTypes}
                            onlyRenderVisibleElements
                            fitView
                            fitViewOptions={FIT_VIEW_OPTIONS}
                            minZoom={MIN_ZOOM}
                            maxZoom={MAX_ZOOM}
                            zoomOnScroll={false}
                            zoomOnPinch
                            nodesDraggable={false}
                            nodesConnectable={false}
                            edgesFocusable={false}
                            onNodesChange={onNodesChange}
                            onNodeClick={onNodeClick}
                            onNodeMouseEnter={canOpenProfile ? onNodeMouseEnter : undefined}
                            onNodeMouseLeave={canOpenProfile ? onNodeMouseLeave : undefined}
                            onPaneClick={clearSelection}
                            ariaLabelConfig={ariaLabels}
                            proOptions={PRO_OPTIONS}
                        >
                            <Background gap={22} size={1.4} color="var(--oc-dot)" />
                            <Controls showInteractive={false} position="bottom-right" className={DARK_CONTROLS} />
                            {loneCorner && <OrgLoneHeading corner={loneCorner} count={lone.size} />}
                            {/* Copied cards during a direction change (useOrgTurn), under the buttons and the minimap */}
                            <div ref={turnLayerRef} aria-hidden inert className="pointer-events-none absolute inset-0 z-[4] overflow-hidden" />
                            <OrgMinimap positions={target} colorOf={mapColor} dir={layoutDir} />
                        </ReactFlow>
                    )}
                </div>
            </div>
        </div>
    );
}

/** Spinner for the canvas area; a CSS transform spin keeps turning while the main thread mounts the cards. */
function OrgChartSpinner({ className }: { className?: string }) {
    const t = useT();
    return (
        <div role="status" className={cn('text-muted-foreground flex flex-col items-center justify-center gap-3 text-sm', className)}>
            <Loader2 aria-hidden className="text-brand h-8 w-8 animate-spin" />
            {t('org_loading')}
        </div>
    );
}

/** Loading placeholder shaped like the heading and toolbar, with the spinner in the canvas. */
function OrgChartSkeleton() {
    return (
        <div className="space-y-3" aria-busy="true">
            <div className="space-y-1.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <div className="border-border flex h-[65dvh] flex-col overflow-hidden rounded-lg border">
                <div className="border-border flex items-center gap-3 border-b p-3">
                    <Skeleton className="h-8 w-14" />
                    <Skeleton className="ml-auto h-8 w-52" />
                    <Skeleton className="h-8 w-40" />
                    <Skeleton className="h-8 w-24" />
                </div>
                <OrgChartSpinner className="flex-1" />
            </div>
        </div>
    );
}

/** Org chart tab: fetches the node list and renders the React Flow canvas; `onOpenProfile` (when the viewer may read profiles) opens a clicked card's profile. */
export function OrgChartTab({ onOpenProfile }: { onOpenProfile?: (id: number) => void }) {
    const t = useT();
    const { data = [], isLoading, isError, refetch } = useOrgChart();
    const [retrying, setRetrying] = useState(false);
    const retry = () => {
        setRetrying(true);
        void refetch().finally(() => setRetrying(false));
    };

    if (isLoading || retrying) {
        return <OrgChartSkeleton />;
    }
    if (isError && data.length === 0) {
        return (
            <div className="py-16">
                <LoadFailedPanel onRetry={retry} />
            </div>
        );
    }
    if (data.length === 0) {
        return <EmptyState title={t('emp_empty_org_chart')} hint={t('emp_empty_org_chart_hint')} className="py-16" />;
    }

    return (
        <ReactFlowProvider>
            <OrgChartInner data={data} onOpenProfile={onOpenProfile} />
        </ReactFlowProvider>
    );
}
