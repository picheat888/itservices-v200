// Stock request detail (board 12): its steps, the item, stock or the Lots to pick, and once issued the ISS with its returns.
import { useT } from '@/lang';
import { useCurrency } from '@/modules/settings';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { EmptyState } from '@/shared/components/empty-state';
import { LoadFailedPanel } from '@/shared/components/load-failed';
import { ModelPhoto } from '@/shared/components/model-photo';
import { ModelPhotoLightbox, type LightboxPhoto } from '@/shared/components/model-photo-lightbox';
import { RecordMissing, recordMissingContentClass } from '@/shared/components/record-missing';
import { ScrollTable } from '@/shared/components/scroll-table';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useLocalPair } from '@/shared/hooks/use-local-name';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useRecordView } from '@/shared/hooks/use-record-view';
import { isRecordMissing } from '@/shared/lib/http-errors';
import { REQUEST_APPROVE_BUTTON } from '@/shared/lib/request-meta';
import { TABLE_HEAD } from '@/shared/lib/surface';
import { cn } from '@/shared/lib/utils';
import type { RequestTrail, StockItem, StockRequest } from '@/shared/types';
import { Button, buttonVariants } from '@/shared/ui/button';
import {
    detailDialogHeightClass,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooterBar,
    DialogTitle,
    focusDialogOnOpen,
    mediumDialogContentClass,
} from '@/shared/ui/dialog';
import { Skeleton } from '@/shared/ui/skeleton';
import { ArrowUpFromLine, Ban, Check, ClipboardList, Printer, RotateCcw, TriangleAlert, X } from 'lucide-react';
import { useId, useState } from 'react';
import { issuePdfUrl } from '../api/stockApi';
import { useRequestTrail, useStockItem, useStockRequest } from '../hooks/use-stock';
import { countHoldFor, countHoldsFor } from '../lib/count-lock';
import { LOT_INK } from '../lib/lot-accent';
import { toPickableLots } from '../lib/lot-pick';
import { previewLotPicks, REQ_TONE, requestOnView, requestSteps, type RequestStep } from '../lib/request-detail';
import { warehouseLabel } from '../lib/warehouse-label';
import { CountHoldNote } from './count-hold-note';
import { LotLink } from './lot-link';

const LABEL = 'text-muted-foreground text-xs';
const H3 = 'mb-2 text-sm font-semibold';
const TH = 'border-border border-b px-3 py-1.5 font-medium';
const TD = 'border-border/60 border-b px-3 py-2 tabular-nums group-last:border-0';
// Detail tables scroll in their own frame; one longer than ROOMY_ROWS keeps about three rows in view before the body scrolls
const ROOMY_ROWS = 3;
const TABLE_FRAME = 'border-border min-h-0 rounded-lg border';
// Short tables keep their full height; longer ones shrink down to `min`
const scrollSection = (rows: number, min: string) => (rows > ROOMY_ROWS ? cn('flex min-h-0 flex-col', min) : 'flex shrink-0 flex-col');

export interface RequestDetailActions {
    onApprove: (r: StockRequest) => void;
    onReject: (r: StockRequest) => void;
    onCancel: (r: StockRequest) => void;
    /** Shown only to fulfillers. */
    onFulfil?: (r: StockRequest) => void;
    /** Shown only to who may record a return. */
    onReturn?: (requestId: number) => void;
}

interface RequestDetailDialogProps extends RequestDetailActions {
    /** The request in the URL (?request=<id>); null once closing. */
    requestId: number | null;
    /** The row the dialog opened from, if any; the fresh request replaces it once read. */
    row: StockRequest | null;
    /** When that row was read (ms). */
    readAt: number;
    onClose: () => void;
    requestNo: (r: StockRequest) => string;
    /** Stock per warehouse and the Lot preview read the item, which needs stock.view. */
    canViewStock: boolean;
    /** Where focus goes once the dialog has closed. */
    onCloseAutoFocus?: (e: Event) => void;
}

export function RequestDetailDialog({
    requestId,
    row,
    readAt,
    onClose,
    requestNo,
    canViewStock,
    onCloseAutoFocus,
    ...actions
}: RequestDetailDialogProps) {
    const t = useT();
    const open = requestId !== null;
    const freshQuery = useStockRequest(requestId, open);
    const live = requestOnView(requestId, row, readAt, freshQuery.data, freshQuery.dataUpdatedAt);
    // The id resolved to nothing: the request is gone, or not this account's to open
    const missing = isRecordMissing(freshQuery.error, live !== null);
    // Last request retained for the exit animation, never rendered under another id
    const { record: r } = useRecordView(requestId, live);
    const readsStock = !!r && canViewStock && (r.status === 'pending' || r.status === 'approved');
    const itemQuery = useStockItem(readsStock && r ? r.stock_item_id : null, open);
    const trailQuery = useRequestTrail(r?.status === 'fulfilled' ? r.id : null, open);

    return (
        <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
            {/* The not-found panel drops the fixed detail height */}
            <DialogContent
                className={cn(mediumDialogContentClass, detailDialogHeightClass, missing && recordMissingContentClass)}
                onOpenAutoFocus={focusDialogOnOpen}
                onCloseAutoFocus={onCloseAutoFocus}
            >
                {missing ? (
                    <RecordMissing onClose={onClose} />
                ) : !r ? (
                    <RequestDetailLoading />
                ) : (
                    <>
                        <FocusDialogHeader
                            icon={ClipboardList}
                            eyebrow={t('stock_requests_tab')}
                            title={requestNo(r)}
                            titleSuffix={<StatusBadge tone={REQ_TONE[r.status]}>{t(`stock_rq_${r.status}` as Parameters<typeof t>[0])}</StatusBadge>}
                            srDescription={t('stock_rq_detail_title')}
                        />
                        <DialogBody className="flex flex-col gap-4 space-y-0 px-6 py-4">
                            <StepBar request={r} />
                            <ItemCard request={r} />
                            <RequestFacts request={r} />
                            {readsStock && r.status === 'pending' && <StockNow query={itemQuery} />}
                            {/* Approved: the Lot preview until the item says it is serial-tracked */}
                            {readsStock &&
                                r.status === 'approved' &&
                                (itemQuery.data?.track_serial ? (
                                    <StockNow query={itemQuery} note={t('stock_rq_serial_lot_note')} />
                                ) : (
                                    <PickPreview query={itemQuery} qty={r.qty} />
                                ))}
                            {r.status === 'fulfilled' &&
                                (trailQuery.isError ? (
                                    <LoadFailedPanel onRetry={() => trailQuery.refetch()} />
                                ) : trailQuery.data ? (
                                    <div className="motion-content-in flex min-h-0 flex-col gap-4">
                                        <IssueTrail trail={trailQuery.data} />
                                    </div>
                                ) : (
                                    <TrailSkeleton />
                                ))}
                        </DialogBody>
                        <DetailFooter request={r} trail={trailQuery.data} onClose={onClose} {...actions} />
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

// Step bar: ขอเบิก → อนุมัติ → จ่ายของ
/** The detail's own shape while a request opened by a link, a reload or a bell loads: header, step bar, item and facts. */
function RequestDetailLoading() {
    const t = useT();
    return (
        <div className="flex min-h-0 flex-col" aria-busy="true">
            <DialogTitle className="sr-only">{t('stock_rq_detail_title')}</DialogTitle>
            <DialogDescription className="sr-only">{t('loading')}</DialogDescription>
            {/* Header: icon, eyebrow and request number, status */}
            <div className="flex items-center gap-3.5 px-6 pt-5 pb-4" aria-hidden>
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-2.5 w-24" />
                    <Skeleton className="h-4 w-40" />
                </div>
                <Skeleton className="h-6 w-20 rounded-full" />
            </div>
            <div className="border-border/60 flex flex-col gap-4 border-t px-6 py-4" aria-hidden>
                {/* Step bar */}
                <div className="grid grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="flex items-start gap-2">
                            <Skeleton className="h-5 w-5 shrink-0 rounded-full" />
                            <div className="min-w-0 flex-1 space-y-1.5">
                                <Skeleton className="h-3.5 w-20" />
                                <Skeleton className="h-3 w-28" />
                            </div>
                        </div>
                    ))}
                </div>
                {/* Item and quantity */}
                <Skeleton className="h-16 w-full rounded-lg" />
                {/* Requester, date and reason */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                    {[0, 1].map((i) => (
                        <div key={i} className="space-y-1.5">
                            <Skeleton className="h-3 w-16" />
                            <Skeleton className="h-4 w-32" />
                        </div>
                    ))}
                    <div className="col-span-2 space-y-1.5">
                        <Skeleton className="h-3 w-16" />
                        <Skeleton className="h-4 w-3/4" />
                    </div>
                </div>
            </div>
        </div>
    );
}

function StepBar({ request }: { request: StockRequest }) {
    const t = useT();
    const fmt = useDateFormat();
    const pairOf = useLocalPair();
    const steps = requestSteps(request, (name, nameTh) => pairOf(name, nameTh) ?? name);
    const TITLE: Record<RequestStep['key'], string> = { asked: t('stock_rq_asked'), approve: t('stock_approve'), fulfil: t('stock_fulfill') };
    const WAITING: Record<RequestStep['key'], string | null> = { asked: null, approve: t('stock_rq_pending'), fulfil: t('stock_rq_awaiting_fulfil') };
    // The dot's state in words; a closed step already says rejected / cancelled in its title
    const STATE: Record<RequestStep['state'], string | null> = {
        done: t('stock_rq_step_done'),
        now: t('stock_rq_step_now'),
        wait: t('stock_rq_step_wait'),
        closed: null,
    };

    return (
        <ol className="grid grid-cols-3 gap-3">
            {steps.map((s) => {
                const title = s.closedAs ? t(`stock_rq_${s.closedAs}`) : s.doc ? `${TITLE[s.key]} ${s.doc}` : TITLE[s.key];
                const who = s.who ?? (s.state === 'now' ? WAITING[s.key] : null);
                return (
                    <li key={s.key} className="flex min-w-0 items-start gap-2" aria-current={s.state === 'now' ? 'step' : undefined}>
                        <StepDot step={s} />
                        <div className="min-w-0">
                            <div
                                className={cn('truncate text-sm font-semibold', s.state === 'wait' && 'text-muted-foreground')}
                                translate={s.doc ? 'no' : undefined}
                            >
                                {title}
                                {STATE[s.state] && <span className="sr-only"> ({STATE[s.state]})</span>}
                            </div>
                            {who && <div className={cn(LABEL, 'truncate')}>{who}</div>}
                            {s.when && <div className={cn(LABEL, 'whitespace-nowrap')}>{fmt.dateTime(s.when)}</div>}
                        </div>
                    </li>
                );
            })}
        </ol>
    );
}

function StepDot({ step }: { step: RequestStep }) {
    const base = 'mt-px grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full';
    if (step.state === 'done') {
        return (
            <span className={cn(base, 'bg-emerald-600 text-white')}>
                <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
            </span>
        );
    }
    if (step.state === 'closed') {
        return (
            <span className={cn(base, 'text-white', step.closedAs === 'rejected' ? 'bg-destructive' : 'bg-muted-foreground')}>
                <X className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
            </span>
        );
    }
    if (step.state === 'now') {
        return (
            <span className={cn(base, 'bg-amber-500')}>
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
            </span>
        );
    }
    return <span className={cn(base, 'bg-muted')} />;
}

function ItemCard({ request }: { request: StockRequest }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);
    return (
        <div className="border-border flex items-center gap-4 rounded-lg border px-4 py-3">
            {request.model_photo_url && (
                <ModelPhoto
                    size={40}
                    src={request.model_photo_url}
                    alt={request.model ?? request.item_name ?? ''}
                    onOpen={() =>
                        setLightbox({ src: request.model_photo_url ?? '', model: request.model ?? request.item_name ?? '', brand: request.brand })
                    }
                    fallback={null}
                />
            )}
            <ModelPhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
            <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-semibold">{request.item_name}</div>
                <div className={LABEL} translate="no">
                    {request.sku}
                </div>
            </div>
            <div className="shrink-0 text-right">
                <div className={LABEL}>{t('stock_rq_asked')}</div>
                <div className="text-2xl leading-tight font-extrabold tabular-nums">
                    {fmtN(request.qty)} <span className="text-sm font-medium">{request.unit}</span>
                </div>
            </div>
        </div>
    );
}

function RequestFacts({ request }: { request: StockRequest }) {
    const t = useT();
    const fmt = useDateFormat();
    const pairOf = useLocalPair();
    return (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div className="min-w-0">
                <dt className={LABEL}>{t('stock_requester')}</dt>
                <dd className="truncate">{pairOf(request.requester_name, request.requester_name_th)}</dd>
            </div>
            <div className="min-w-0">
                <dt className={LABEL}>{t('stock_requested_at')}</dt>
                <dd>{request.created_at ? fmt.dateTime(request.created_at) : '—'}</dd>
            </div>
            <div className="col-span-2 min-w-0">
                <dt className={LABEL}>{t('stock_reason')}</dt>
                <dd className="break-words">{request.reason}</dd>
            </div>
        </dl>
    );
}

type ItemQuery = { data?: StockItem; isError: boolean; refetch: () => unknown };

// Pending, and approved serial items: stock per warehouse
function StockNow({ query, note }: { query: ItemQuery; note?: string }) {
    const t = useT();
    const fmtN = useNumberFormat();
    const titleId = useId();
    const balances = (query.data?.balances ?? []).filter((b) => b.qty > 0);

    return (
        <section aria-labelledby={titleId} className={scrollSection(balances.length, 'min-h-52')}>
            <h3 id={titleId} className={H3}>
                {t('stock_rq_stock_now')}
            </h3>
            <ItemState query={query} skeleton={<SkeletonTable heads={[t('stock_warehouse'), t('stock_lots_in_stock')]} right={[1]} rows={3} />}>
                {balances.length === 0 ? (
                    <div className="border-border rounded-lg border">
                        <EmptyState
                            title={t('stock_empty_requests_fulfil_balances')}
                            hint={t('stock_empty_requests_fulfil_balances_hint')}
                            className="min-h-0 py-4"
                        />
                    </div>
                ) : (
                    <ScrollTable
                        className={TABLE_FRAME}
                        tableClassName="w-full table-fixed border-separate border-spacing-0 text-sm"
                        cols={
                            <>
                                <col />
                                <col className="w-28" />
                            </>
                        }
                        heads={[{ label: t('stock_warehouse') }, { label: t('stock_lots_in_stock'), className: 'text-right' }]}
                        thClassName={TH}
                        headRowClassName="text-muted-foreground text-left text-xs"
                    >
                        <tbody>
                            {balances.map((b) => (
                                <tr key={b.warehouse} className="group">
                                    <td className={cn(TD, 'truncate')}>{warehouseName(b.warehouse, t)}</td>
                                    <td className={cn(TD, 'text-right')}>{fmtN(b.qty)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </ScrollTable>
                )}
            </ItemState>
            {note && <p className={cn(LABEL, 'mt-1.5')}>{note}</p>}
        </section>
    );
}

// Approved: the Lots the fulfil dialog will seed, oldest first
function PickPreview({ query, qty }: { query: ItemQuery; qty: number }) {
    const t = useT();
    const fmt = useDateFormat();
    const fmtN = useNumberFormat();
    const titleId = useId();
    const stocked = (query.data?.balances ?? []).filter((b) => b.qty > 0);
    const free = stocked.filter((b) => !countHoldFor(query.data, b.warehouse));
    const picks = previewLotPicks(free, toPickableLots(query.data), qty);
    const available = stocked.reduce((sum, b) => sum + b.qty, 0);
    // Said only when the warehouses not being counted cannot cover the request
    const holds =
        free.reduce((sum, b) => sum + b.qty, 0) < qty
            ? countHoldsFor(
                  query.data,
                  stocked.map((b) => b.warehouse),
              )
            : [];

    return (
        <section aria-labelledby={titleId} className={scrollSection(picks.length, 'min-h-56')}>
            <h3 id={titleId} className={H3}>
                {t('stock_rq_lots_to_pick')}
            </h3>
            <ItemState
                query={query}
                skeleton={
                    <SkeletonTable
                        heads={[
                            t('stock_warehouse'),
                            t('stock_lot_word'),
                            t('stock_lots_col_received'),
                            t('stock_fulfil_col_left_in_lot'),
                            t('stock_fulfil_col_pick'),
                        ]}
                        right={[3, 4]}
                        rows={2}
                    />
                }
            >
                {available < qty && (
                    <p className="mb-2 flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-400">
                        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                        {`${t('stock_insufficient')} (${fmtN(available)})`}
                    </p>
                )}
                {holds.map((hold) => (
                    <CountHoldNote key={hold.warehouse} hold={hold} text="stock_hold_issue" className="mb-2" />
                ))}
                {picks.length > 0 && (
                    <ScrollTable
                        className={TABLE_FRAME}
                        tableClassName="w-full table-fixed border-separate border-spacing-0 text-sm"
                        cols={
                            <>
                                <col />
                                <col className="w-[34%]" />
                                <col className="w-28" />
                                <col className="w-24" />
                                <col className="w-16" />
                            </>
                        }
                        heads={[
                            { label: t('stock_warehouse') },
                            { label: t('stock_lot_word') },
                            { label: t('stock_lots_col_received') },
                            { label: t('stock_fulfil_col_left_in_lot'), className: 'text-right' },
                            { label: t('stock_fulfil_col_pick'), className: 'text-right' },
                        ]}
                        thClassName={TH}
                        headRowClassName="text-muted-foreground text-left text-xs"
                    >
                        <tbody>
                            {picks.map((p) => (
                                <tr key={`${p.warehouse}-${p.lot_id}`} className="group">
                                    <td className={cn(TD, 'truncate')}>{warehouseName(p.warehouse, t)}</td>
                                    <td className={cn(TD, 'truncate font-semibold')} translate="no">
                                        {p.lot_no ?? t('stock_lot_before_tracking')}
                                    </td>
                                    <td className={cn(TD, 'whitespace-nowrap')}>{p.received_at ? fmt.date(p.received_at) : '—'}</td>
                                    <td className={cn(TD, 'text-right')}>{fmtN(p.remaining)}</td>
                                    <td className={cn(TD, 'text-right font-bold', LOT_INK)}>{fmtN(p.take)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </ScrollTable>
                )}
            </ItemState>
            <p className={cn(LABEL, 'mt-1.5')}>{t('stock_rq_pick_note')}</p>
        </section>
    );
}

// The item read behind the stock and preview sections: a skeleton shaped like the content, retry, then the content
function ItemState({ query, skeleton, children }: { query: ItemQuery; skeleton: React.ReactNode; children: React.ReactNode }) {
    const t = useT();
    if (query.isError) return <LoadFailedPanel onRetry={() => query.refetch()} />;
    if (!query.data) {
        return (
            <div role="status">
                <div className="border-border overflow-hidden rounded-lg border">{skeleton}</div>
                <span className="sr-only">{t('loading')}</span>
            </div>
        );
    }
    return <div className="motion-content-in flex min-h-0 flex-col">{children}</div>;
}

// A detail table before its read arrives: the real header row, bars in place of the cells
function SkeletonTable({ heads, right, rows }: { heads: string[]; right: number[]; rows: number }) {
    return (
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm" aria-hidden>
            <thead className={TABLE_HEAD}>
                <tr className="text-muted-foreground text-left text-xs">
                    {heads.map((h, i) => (
                        <th key={h} scope="col" className={cn(TH, right.includes(i) && 'text-right')}>
                            {h}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {Array.from({ length: rows }, (_, row) => (
                    <tr key={row} className="group">
                        {heads.map((h, i) => (
                            <td key={h} className={TD}>
                                <Skeleton className={cn('my-0.5 h-4', right.includes(i) ? 'ml-auto w-8' : 'w-3/4')} />
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

// Fulfilled, before the trail arrives: the issue sheet card with bars where its facts and Lots go
function TrailSkeleton() {
    const t = useT();
    return (
        <section role="status">
            <h3 className={H3}>{t('stock_rq_issue_sheet')}</h3>
            <div className="border-border overflow-hidden rounded-lg border">
                <div className="border-border grid grid-cols-3 gap-4 border-b px-3.5 py-3" aria-hidden>
                    {[0, 1, 2].map((i) => (
                        <div key={i}>
                            <Skeleton className="my-0.5 h-3 w-16" />
                            <Skeleton className="mt-1.5 h-4 w-24" />
                        </div>
                    ))}
                </div>
                <SkeletonTable
                    heads={[
                        t('stock_warehouse'),
                        t('stock_lot_word'),
                        t('stock_unit_cost_short'),
                        t('stock_issue_col_issued'),
                        t('stock_issue_col_returned'),
                    ]}
                    right={[2, 3, 4]}
                    rows={1}
                />
            </div>
            <Skeleton className="mt-2 h-3 w-28" aria-hidden />
            <span className="sr-only">{t('loading')}</span>
        </section>
    );
}

// Fulfilled: the ISS with its Lots, then the returns against it
function IssueTrail({ trail }: { trail: RequestTrail }) {
    const t = useT();
    const pairOf = useLocalPair();
    const fmt = useDateFormat();
    const fmtN = useNumberFormat();
    const { format } = useCurrency();
    const issueTitleId = useId();
    const returnsTitleId = useId();
    const issue = trail.issue;
    const returnRows = trail.returns.reduce((sum, ret) => sum + ret.lines.length, 0);

    return (
        <>
            {issue && (
                <section aria-labelledby={issueTitleId} className={scrollSection(issue.lines.length, 'min-h-64')}>
                    <h3 id={issueTitleId} className={H3}>
                        {t('stock_rq_issue_sheet')}
                    </h3>
                    <div className="border-border flex min-h-0 flex-col overflow-hidden rounded-lg border">
                        <dl className="border-border grid grid-cols-3 gap-4 border-b px-3.5 py-3 text-sm">
                            <div className="min-w-0">
                                <dt className={LABEL}>{t('stock_issue_doc_no')}</dt>
                                <dd className="truncate text-[15px] font-bold" translate="no">
                                    {issue.doc_no ?? '—'}
                                </dd>
                            </div>
                            <div className="min-w-0">
                                <dt className={LABEL}>{t('stock_rq_issued_at')}</dt>
                                <dd>{issue.moved_at ? fmt.dateTime(issue.moved_at) : '—'}</dd>
                            </div>
                            <div className="min-w-0">
                                <dt className={LABEL}>{t('stock_rq_issued_by')}</dt>
                                <dd className="truncate">{pairOf(issue.recorded_by, issue.recorded_by_th) ?? '—'}</dd>
                            </div>
                        </dl>
                        <ScrollTable
                            className="min-h-0"
                            tableClassName="w-full table-fixed border-separate border-spacing-0 text-sm"
                            cols={
                                <>
                                    <col />
                                    <col className="w-[34%]" />
                                    <col className="w-28" />
                                    <col className="w-16" />
                                    <col className="w-20" />
                                </>
                            }
                            heads={[
                                { label: t('stock_warehouse') },
                                { label: t('stock_lot_word') },
                                { label: t('stock_unit_cost_short'), className: 'text-right' },
                                { label: t('stock_issue_col_issued'), className: 'text-right' },
                                { label: t('stock_issue_col_returned'), className: 'text-right' },
                            ]}
                            thClassName={TH}
                            headRowClassName="text-muted-foreground text-left text-xs"
                        >
                            <tbody>
                                {issue.lines.map((l) => (
                                    <tr key={`${l.warehouse}-${l.lot_id}`} className="group">
                                        <td className={cn(TD, 'truncate')}>{warehouseName(l.warehouse, t)}</td>
                                        <td className={cn(TD, 'truncate')}>
                                            {l.lot_no ? <LotLink lotNo={l.lot_no} newTab /> : t('stock_lot_before_tracking')}
                                        </td>
                                        <td className={cn(TD, 'text-right whitespace-nowrap')}>{format(l.unit_cost)}</td>
                                        <td className={cn(TD, 'text-right')}>{fmtN(l.qty)}</td>
                                        <td
                                            className={cn(
                                                TD,
                                                'text-right',
                                                l.returned > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground',
                                            )}
                                        >
                                            {fmtN(l.returned)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </ScrollTable>
                    </div>
                    {trail.returns.length === 0 && trail.returnable > 0 && (
                        <p className={cn(LABEL, 'mt-1.5')}>{t('stock_rq_can_return_n').replace('{n}', fmtN(trail.returnable))}</p>
                    )}
                </section>
            )}

            {trail.returns.length > 0 && (
                <section aria-labelledby={returnsTitleId} className={scrollSection(returnRows, 'min-h-52')}>
                    <h3 id={returnsTitleId} className={H3}>
                        {t('stock_rq_returns_title')}
                    </h3>
                    <ScrollTable
                        className={TABLE_FRAME}
                        tableClassName="w-full table-fixed border-separate border-spacing-0 text-sm"
                        cols={
                            <>
                                <col className="w-[22%]" />
                                <col className="w-[22%]" />
                                <col />
                                <col className="w-16" />
                                <col className="w-[20%]" />
                            </>
                        }
                        heads={[
                            { label: t('stock_rq_return_doc_no') },
                            { label: t('stock_rq_returned_at') },
                            { label: t('stock_hist_return_into') },
                            { label: t('stock_qty'), className: 'text-right' },
                            { label: t('stock_rq_returned_by') },
                        ]}
                        thClassName={TH}
                        headRowClassName="text-muted-foreground text-left text-xs"
                    >
                        <tbody>
                            {trail.returns.flatMap((ret, i) =>
                                ret.lines.map((l, j) => (
                                    <tr key={`${ret.doc_no ?? i}-${j}`} className="group">
                                        <td className={cn(TD, 'truncate font-semibold')} translate="no">
                                            {j === 0 ? (ret.doc_no ?? '—') : ''}
                                        </td>
                                        <td className={cn(TD, 'whitespace-nowrap')}>{j === 0 && ret.moved_at ? fmt.dateTime(ret.moved_at) : ''}</td>
                                        <td className={cn(TD, 'truncate')}>
                                            {l.lot_no ? <LotLink lotNo={l.lot_no} newTab /> : t('stock_lot_before_tracking')}
                                        </td>
                                        <td className={cn(TD, 'text-right')}>{fmtN(l.qty)}</td>
                                        <td className={cn(TD, 'truncate')}>{j === 0 ? (pairOf(ret.recorded_by, ret.recorded_by_th) ?? '—') : ''}</td>
                                    </tr>
                                )),
                            )}
                        </tbody>
                    </ScrollTable>
                    {trail.returnable > 0 && (
                        <p className={cn(LABEL, 'mt-1.5')}>{t('stock_rq_can_return_n').replace('{n}', fmtN(trail.returnable))}</p>
                    )}
                </section>
            )}
        </>
    );
}

// Footer: print on the left; the actions this reader may take on the right
function DetailFooter({
    request: r,
    trail,
    onClose,
    onApprove,
    onReject,
    onCancel,
    onFulfil,
    onReturn,
}: RequestDetailActions & { request: StockRequest; trail?: RequestTrail; onClose: () => void }) {
    const t = useT();
    const canReturn = !!onReturn && r.status === 'fulfilled' && (trail?.returnable ?? 0) > 0;
    const decide = r.status === 'pending' && r.can_decide;
    // The requester's own pending request: cancel stands where the decision buttons would
    const cancelPending = r.status === 'pending' && !r.can_decide && r.can_cancel;
    const cancelApproved = r.status === 'approved' && r.can_cancel;
    const fulfil = r.status === 'approved' && !!onFulfil;
    const hasAction = decide || cancelPending || cancelApproved || fulfil || canReturn;

    return (
        <DialogFooterBar className="flex-wrap">
            {r.status === 'fulfilled' && r.issue_doc_no && (
                <a href={issuePdfUrl(r.id)} target="_blank" rel="noopener" className={cn(buttonVariants({ variant: 'outline' }), 'mr-auto')}>
                    <Printer className="h-4 w-4" aria-hidden />
                    {t('stock_issue_print')}
                    <span className="sr-only">{t('stock_opens_new_tab')}</span>
                </a>
            )}
            {decide && (
                <>
                    <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => onReject(r)}>
                        <X className="h-4 w-4" aria-hidden />
                        {t('stock_reject')}
                    </Button>
                    <Button className={REQUEST_APPROVE_BUTTON} onClick={() => onApprove(r)}>
                        <Check className="h-4 w-4" aria-hidden />
                        {t('stock_approve')}
                    </Button>
                </>
            )}
            {(cancelPending || cancelApproved) && (
                <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => onCancel(r)}>
                    <Ban className="h-4 w-4" aria-hidden />
                    {t('stock_cancel_request')}
                </Button>
            )}
            {fulfil && (
                <Button onClick={() => onFulfil?.(r)}>
                    <ArrowUpFromLine className="h-4 w-4" aria-hidden />
                    {t('stock_fulfill')}
                </Button>
            )}
            {canReturn && (
                <Button variant="outline" onClick={() => onReturn?.(r.id)}>
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    {t('stock_rq_return_from_this')}
                </Button>
            )}
            {(r.status === 'fulfilled' || !hasAction) && (
                <Button variant="outline" onClick={onClose}>
                    {t('close')}
                </Button>
            )}
        </DialogFooterBar>
    );
}

const warehouseName = (name: string, t: ReturnType<typeof useT>) => warehouseLabel(name, t('stock_lot_unassigned'));
