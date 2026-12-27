// Opens the transfer, receive, recall, write-off and return-to-lessor forms of one asset over its detail or the list.
// The form is in the URL, so Back closes the form alone and lands on what was under it.
import { usePageDialogs } from '@/shared/hooks/use-page-dialogs';
import type { Asset } from '@/shared/types';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { assetActionParam, canOpenAssetAction, parseAssetAction, type AssetActionKind, type AssetActionPerms } from '../lib/asset-action';
import { useAsset } from './use-assets';

export function useAssetAction(perms: AssetActionPerms) {
    const [params] = useSearchParams();
    const dialogs = usePageDialogs();
    const param = params.get('action');
    // The asset as it was when the form opened: a refresh after the save must not swap or close the form under its own result
    const [held, setHeld] = useState<{ param: string; asset: Asset } | null>(null);
    const current = held !== null && held.param === param ? held : null;
    const wanted = parseAssetAction(param);

    useEffect(() => {
        if (param === null) setHeld(null);
    }, [param]);

    // A link, a reload or Forward: read the asset, then open only what its buttons would offer
    const linked = useAsset(current === null ? wanted?.id : null);
    useEffect(() => {
        if (param === null || current !== null) return;
        if (wanted !== null && linked.isFetching) return;
        if (wanted !== null && linked.data && canOpenAssetAction(wanted.kind, linked.data, perms)) {
            setHeld({ param, asset: linked.data });
            return;
        }
        dialogs.close(['action']);
    }, [param, current, linked.isFetching, linked.data]); // eslint-disable-line react-hooks/exhaustive-deps

    const open = (kind: AssetActionKind, asset: Asset) => {
        const next = assetActionParam(kind, asset.id);
        setHeld({ param: next, asset });
        dialogs.open({ action: next });
    };

    return {
        /** The asset the `kind` form is open for, else null. */
        assetFor: (kind: AssetActionKind) => (current !== null && wanted?.kind === kind ? current.asset : null),
        open,
        close: () => dialogs.close(['action']),
    };
}
