import { useT } from '@/lang';
import { AssetDetailDrawer, AssetStatusBadge, assetApi } from '@/modules/asset';
import { type Column, DataTable } from '@/shared/components/data-table';
import { EmptyPane } from '@/shared/components/empty-pane';
import { StatusBadge } from '@/shared/components/status-badge';
import { useRowSort } from '@/shared/hooks/use-row-sort';
import { localPair } from '@/shared/lib/local-name';
import { type Asset, type AssetStatus, type ContractLinkedAsset } from '@/shared/types';
import { useUiStore } from '@/stores/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

const STATUS_ORDER: AssetStatus[] = ['ready', 'pending_acceptance', 'deployed', 'common', 'pending_return', 'writeoff'];

/** An asset's place when sorted by status: its workflow order, then the ones returned to the lessor; none when it has no status. */
function statusPlace(asset: ContractLinkedAsset): number | null {
    if (asset.returned_to_vendor) return STATUS_ORDER.length;
    return asset.status ? STATUS_ORDER.indexOf(asset.status as AssetStatus) : null;
}

/** Assets tab: a fill-height data table of the contract's linked assets; a row opens the asset detail (read-only). */
export function ContractAssetsTab({ assets }: { assets: ContractLinkedAsset[] }) {
    const t = useT();
    const lang = useUiStore((s) => s.lang);
    const [assetId, setAssetId] = useState<number | null>(null);
    const [query, setQuery] = useState('');

    // Linked assets carry only a subset of fields; fetch the full asset on demand for the detail drawer.
    const { data: asset } = useQuery({
        queryKey: ['asset', assetId],
        queryFn: () => assetApi.get(assetId as number),
        enabled: assetId != null,
    });

    const sorted = useRowSort(assets, {
        asset_code: (a) => a.asset_code,
        name: (a) => a.name,
        type: (a) => localPair(a.type, a.type_th, lang),
        serial: (a) => a.serial,
        owner: (a) => localPair(a.owner, a.owner_th, lang),
        status: (a) => statusPlace(a),
    });

    if (assets.length === 0) {
        return <EmptyPane kind="empty" title={t('contract_empty_drawer_assets')} hint={t('contract_empty_drawer_assets_hint')} />;
    }

    const columns: Column<ContractLinkedAsset>[] = [
        {
            key: 'asset_code',
            sortable: 'asc',
            resizeMin: 100,
            width: '140px',
            header: t('contract_asset_col_id'),
            render: (a) => <span className="text-xs">{a.asset_code}</span>,
        },
        {
            key: 'name',
            sortable: 'asc',
            resizeMin: 130,
            minWidth: '11rem',
            header: t('contract_asset_col_name'),
            render: (a) => <span className="font-medium">{a.name}</span>,
        },
        {
            key: 'type',
            sortable: 'asc',
            resizeMin: 96,
            width: '140px',
            header: t('contract_label_type'),
            render: (a) => localPair(a.type, a.type_th, lang) ?? '—',
        },
        {
            key: 'serial',
            sortable: 'asc',
            resizeMin: 100,
            width: '150px',
            header: t('contract_asset_col_serial'),
            render: (a) => <span className="text-xs">{a.serial ?? '—'}</span>,
        },
        {
            key: 'owner',
            sortable: 'asc',
            resizeMin: 110,
            width: '170px',
            header: t('contract_asset_col_owner'),
            render: (a) => localPair(a.owner, a.owner_th, lang) ?? '—',
        },
        {
            key: 'status',
            sortable: 'asc',
            resizeMin: 110,
            width: '160px',
            header: t('contract_label_status'),
            // A return to the lessor is a write-off of its own kind; it says so.
            render: (a) =>
                a.returned_to_vendor ? (
                    <StatusBadge tone="gray">{t('contract_asset_returned_to_vendor')}</StatusBadge>
                ) : a.status ? (
                    <AssetStatusBadge status={a.status as AssetStatus} t={t} />
                ) : (
                    '—'
                ),
        },
    ];

    return (
        <div className="h-full">
            <DataTable
                fillHeight
                columns={columns}
                rows={sorted.rows}
                rowKey={(a) => a.id}
                search={{ value: query, onChange: setQuery }}
                empty={{ kind: 'search', title: t('contract_empty_drawer_assets_search'), hint: t('contract_empty_drawer_assets_search_hint') }}
                searchPlaceholder={t('contract_assets_search')}
                searchable={(a) => `${a.asset_code} ${a.name} ${a.serial ?? ''}`}
                onRowClick={(a) => setAssetId(a.id)}
                sort={sorted.table}
                resizeKey="contract-assets"
            />
            <AssetDetailDrawer
                asset={(asset as Asset) ?? null}
                onClose={() => setAssetId(null)}
                onTransfer={() => {}}
                onReceive={() => {}}
                canTransfer={false}
                canReceive={false}
            />
        </div>
    );
}
