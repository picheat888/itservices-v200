import { useT } from '@/lang';
import { FocusDialogHeader } from '@/shared/components/dialog-header';
import { DialogTabs, type DialogTab } from '@/shared/components/dialog-tabs';
import { RecordStamps } from '@/shared/components/record-stamps';
import { SectionLabel } from '@/shared/components/section-label';
import { StatusBadge } from '@/shared/components/status-badge';
import { useDateFormat } from '@/shared/hooks/use-date-format';
import { useNumberFormat } from '@/shared/hooks/use-number-format';
import { useTabFreshness, type TabQuery } from '@/shared/hooks/use-tab-freshness';
import { perCycle } from '@/shared/lib/currency';
import { localPair } from '@/shared/lib/local-name';
import { cn } from '@/shared/lib/utils';
import { type Contract, type ContractType } from '@/shared/types';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogFooterBar, focusDialogContentClass } from '@/shared/ui/dialog';
import { useUiStore } from '@/stores/ui';
import { Archive, Ban, Clock, Cog, FileText, Laptop, Package, RotateCcw, SquarePen, Trash2, Wifi, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isContractDeletable, useContractActions } from '../hooks/use-contract-actions';
import { ContractAssetsTab } from './contract-assets-tab';
import { ContractAttachmentsTab } from './contract-attachments-tab';

/** Icon per contract type — mirrors the icons used by the Edit wizard's type cards. */
const TYPE_ICON: Record<ContractType, LucideIcon> = {
    software: FileText,
    hardware: Laptop,
    service: Cog,
    connectivity: Wifi,
    other: Package,
};

type TabId = 'overview' | 'notify' | 'assets' | 'attachments';

/** A single label/value pair in the Overview particulars grid. */
function KV({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="space-y-0.5">
            <div className="text-muted-foreground text-xs">{label}</div>
            <div className="text-sm">{value}</div>
        </div>
    );
}

/**
 * Read-only contract detail rendered as a centered 1100px focus dialog with three tabs
 * (Overview / Assets / Attachments). Status + days-remaining badges live in the header.
 */
export function ContractDetailDrawer({
    contract,
    source,
    onClose,
    onEdit,
    canEdit,
    canCancel,
    canExpire,
    canReactivate,
    canDelete,
}: {
    contract: Contract | null;
    /** The query behind `contract`, so the tabs can show it refreshing. */
    source?: TabQuery;
    onClose: () => void;
    onEdit: (c: Contract) => void;
    canEdit: boolean;
    canCancel: boolean;
    canExpire: boolean;
    canReactivate: boolean;
    canDelete: boolean;
}) {
    const t = useT();
    const fmtN = useNumberFormat();
    const fmt = useDateFormat();
    const lang = useUiStore((s) => s.lang);
    const actions = useContractActions(onClose);
    const [tab, setTab] = useState<TabId>('overview');
    const marks = useTabFreshness(tab, { overview: [source], notify: [source], assets: [source], attachments: [source] });

    // The last contract, so the content stays put while the dialog animates closed
    const [shown, setShown] = useState<Contract | null>(contract);
    useEffect(() => {
        if (contract) setShown(contract);
    }, [contract]);

    // Overview for each contract that opens; closing (id → undefined) keeps the tab during the fade
    useEffect(() => {
        if (contract?.id == null) return;
        setTab('overview');
    }, [contract?.id]);

    // `open` follows the live prop; the body renders the retained copy
    const c = contract ?? shown;
    if (!c) return null;

    const days = c.days_remaining;
    const cancelled = c.status === 'cancelled';
    const deletable = isContractDeletable(c);
    const terminal = c.status === 'cancelled' || c.status === 'expired';
    const tone =
        c.status === 'cancelled' ? 'gray' : c.status === 'expired' ? 'gray' : c.status === 'overdue' ? 'red' : c.in_reminder ? 'amber' : 'green';
    const statusLabel =
        c.status === 'cancelled'
            ? t('contract_cancelled')
            : c.status === 'expired'
              ? t('contract_expired')
              : c.status === 'overdue'
                ? t('contract_overdue')
                : days === 0
                  ? t('contract_due_today')
                  : t('contract_active');
    const TypeIcon = TYPE_ICON[c.type] ?? FileText;

    // Days-remaining badge (header titleSuffix): hidden once terminal; colored by state.
    const daysBadge = terminal ? null : (
        <StatusBadge tone={days < 0 ? 'red' : c.in_reminder ? 'amber' : 'blue'} dot={false} className="gap-1 font-semibold">
            <Clock className="h-3 w-3" aria-hidden />
            {days === 0
                ? t('contract_due_today')
                : days < 0
                  ? t('contract_days_overdue').replace('{n}', fmtN(-days))
                  : c.in_reminder
                    ? t('contract_expires_in').replace('{n}', fmtN(days))
                    : t('contract_days_left').replace('{n}', fmtN(days))}
        </StatusBadge>
    );

    const tabs: DialogTab<TabId>[] = [
        { id: 'overview', label: t('contract_tab_overview'), refresh: marks.overview },
        { id: 'notify', label: t('contract_section_notify'), refresh: marks.notify },
        { id: 'assets', label: t('contract_tab_assets'), count: c.linked_assets.length, refresh: marks.assets },
        { id: 'attachments', label: t('contract_attachments'), count: c.attachments.length, refresh: marks.attachments },
    ];

    return (
        <>
            <Dialog open={!!contract} onOpenChange={(o) => !o && onClose()}>
                <DialogContent className={focusDialogContentClass}>
                    <FocusDialogHeader
                        icon={TypeIcon}
                        eyebrow={t('contract_eyebrow')}
                        title={c.name || c.details || ''}
                        code={c.code}
                        badgesBelow
                        srDescription={localPair(c.vendor, c.vendor_th, lang) ?? undefined}
                        titleSuffix={daysBadge}
                        headerRight={
                            <div className="flex flex-col items-end gap-1">
                                <StatusBadge tone={tone}>{statusLabel}</StatusBadge>
                                <RecordStamps
                                    className="text-right"
                                    createdAt={c.created_at}
                                    createdBy={c.created_by_name}
                                    createdByTh={c.created_by_name_th}
                                    updatedAt={c.updated_at}
                                    updatedBy={c.updated_by_name}
                                    updatedByTh={c.updated_by_name_th}
                                />
                            </div>
                        }
                    />

                    {/* Tab bar */}
                    <DialogTabs className="px-6" tabs={tabs} active={tab} onChange={setTab} />

                    {/* Body — the active panel. Assets/Attachments fill & manage their own layout. */}
                    <div
                        className={cn('min-h-0 flex-1', tab === 'overview' || tab === 'notify' ? 'overflow-y-auto px-6 py-6' : 'overflow-hidden p-6')}
                    >
                        {tab === 'overview' && (
                            <div className="space-y-5">
                                {/* ข้อมูลสัญญา */}
                                <div>
                                    <SectionLabel>{t('contract_section_info')}</SectionLabel>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                        <div className="sm:col-span-3">
                                            <KV label={t('contract_type')} value={t(`contract_type_${c.type}`)} />
                                        </div>
                                        <KV label={t('contract_code')} value={c.code} />
                                        <KV label={t('contract_vendor')} value={localPair(c.vendor, c.vendor_th, lang)} />
                                        <KV label={t('contract_name')} value={c.name} />
                                        <div className="sm:col-span-3">
                                            <KV label={t('contract_details')} value={c.details || '—'} />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <KV
                                                label={t('contract_notes')}
                                                value={c.notes ? <span className="whitespace-pre-wrap">{c.notes}</span> : '—'}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* ระยะเวลา & มูลค่า */}
                                <div>
                                    <SectionLabel>{t('contract_section_term')}</SectionLabel>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                        <KV label={t('contract_start')} value={fmt.date(c.start)} />
                                        <KV label={t('contract_end')} value={fmt.date(c.end)} />
                                        <KV
                                            label={t('contract_duration')}
                                            value={(() => {
                                                const monthsText = t(
                                                    c.duration_months === 1 ? 'contract_months_one' : 'contract_months_many',
                                                ).replace('{n}', fmtN(c.duration_months));
                                                const daysText = t(c.duration_days === 1 ? 'contract_days_one' : 'contract_days_many').replace(
                                                    '{n}',
                                                    String(c.duration_days),
                                                );
                                                if (c.duration_months > 0 && c.duration_days > 0) return `${monthsText} ${daysText}`;
                                                if (c.duration_months > 0) return monthsText;
                                                return daysText;
                                            })()}
                                        />
                                        <KV label={t('contract_billing')} value={t(`contract_billing_${c.billing_cycle}`)} />
                                        <KV label={t('contract_value_per_cycle')} value={perCycle(c.value_display, c.billing_cycle, t)} />
                                        <KV label={t('contract_total_value')} value={c.total_value_display || '—'} />
                                    </div>
                                </div>

                                {/* ยกเลิก & สิ้นสุดสัญญา — terminal contracts only */}
                                {terminal && (
                                    <div>
                                        <SectionLabel>{t('contract_section_closure')}</SectionLabel>
                                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                            {cancelled && c.cancelled_at && (
                                                <KV label={t('contract_cancelled_on')} value={fmt.date(c.cancelled_at)} />
                                            )}
                                            {cancelled && c.cancelled_by_name && (
                                                <KV label={t('contract_cancelled_by')} value={c.cancelled_by_name} />
                                            )}
                                            {c.status === 'expired' && c.expired_at && (
                                                <KV label={t('contract_expired_on')} value={fmt.date(c.expired_at)} />
                                            )}
                                            {cancelled && c.cancel_reason && (
                                                <div className="sm:col-span-3">
                                                    <KV label={t('contract_cancel_reason')} value={c.cancel_reason} />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {tab === 'notify' && (
                            <div className="space-y-5">
                                <div>
                                    <SectionLabel>{t('contract_notification_schedule')}</SectionLabel>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[
                                            { d: 150, on: c.notify_150 },
                                            { d: 120, on: c.notify_120 },
                                            { d: 90, on: c.notify_90 },
                                            { d: 60, on: c.notify_60 },
                                            { d: 45, on: c.notify_45 },
                                            { d: 30, on: c.notify_30 },
                                            { d: 7, on: c.notify_7 },
                                        ].map((n) => (
                                            <span
                                                key={n.d}
                                                className={cn(
                                                    'rounded-full border px-2.5 py-0.5 text-xs font-medium',
                                                    n.on
                                                        ? 'border-brand/30 bg-brand/10 text-brand-ink'
                                                        : 'border-border text-muted-foreground line-through',
                                                )}
                                            >
                                                {t('contract_notify_chip').replace('{n}', fmtN(n.d))}
                                                <span className="sr-only"> ({t(n.on ? 'contract_notify_on' : 'contract_notify_off')})</span>
                                            </span>
                                        ))}
                                    </div>
                                </div>
                                <KV
                                    label={t('contract_reminder_threshold')}
                                    value={c.reminder_days ? t('contract_reminder_days_before').replace('{n}', fmtN(c.reminder_days)) : '—'}
                                />
                            </div>
                        )}

                        {tab === 'assets' && <ContractAssetsTab assets={c.linked_assets} />}
                        {tab === 'attachments' && <ContractAttachmentsTab attachments={c.attachments} />}
                    </div>

                    {/* Footer — Cancel / Expired (left) · Edit (right). Hidden entirely once terminal.
                        Cancel = early termination, only while still active; an ended (overdue)
                        contract can only be marked Expired. */}
                    {c.status !== 'cancelled' &&
                        c.status !== 'expired' &&
                        ((canCancel && c.status === 'active') || (canExpire && c.status === 'overdue') || (canDelete && deletable) || canEdit) && (
                            <DialogFooterBar className="justify-start">
                                {canCancel && c.status === 'active' && (
                                    <Button variant="destructive" onClick={() => actions.startCancel(c)}>
                                        <Ban className="h-4 w-4" />
                                        {t('contract_cancel')}
                                    </Button>
                                )}
                                {canExpire && c.status === 'overdue' && (
                                    <Button variant="outline" onClick={() => actions.startExpire(c)} disabled={actions.pending.expire}>
                                        <Archive className="h-4 w-4" />
                                        {t('contract_expire')}
                                    </Button>
                                )}
                                {canDelete && deletable && (
                                    <Button
                                        variant="ghost"
                                        onClick={() => actions.startDelete(c)}
                                        disabled={actions.pending.remove}
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                        {t('contract_delete')}
                                    </Button>
                                )}
                                {canEdit && (
                                    <Button variant="outline" className="ml-auto" onClick={() => onEdit(c)}>
                                        <SquarePen className="h-4 w-4" />
                                        {t('edit')}
                                    </Button>
                                )}
                            </DialogFooterBar>
                        )}

                    {/* Terminal contracts (cancelled or expired) are read-only — a user with the
                        Reactivate permission can reopen them (clears cancelled_at / expired_at). */}
                    {terminal && canReactivate && (
                        <DialogFooterBar className="justify-start">
                            <Button variant="outline" onClick={() => actions.startReactivate(c)} disabled={actions.pending.reactivate}>
                                <RotateCcw className="h-4 w-4" />
                                {t('contract_reactivate')}
                            </Button>
                        </DialogFooterBar>
                    )}
                </DialogContent>
            </Dialog>
            {actions.cancelDialog}
        </>
    );
}
