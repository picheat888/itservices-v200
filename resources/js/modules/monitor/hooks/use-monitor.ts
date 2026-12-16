// React Query hooks for the monitor TV (board, pairing) and Settings → จอ Monitor, plus the TV's stored device token.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { isUnpaired, monitorApi } from '../api/monitorApi';
import { codeLeftMs } from '../lib/monitor-mode';
import type { MonitorDeviceStatus, MonitorPerson } from '../types';

const BOARD_EVERY_MS = 10_000;
const PAIR_POLL_MS = 3_000;
const TOKEN_KEY = 'itsd.monitor.token';
const DEVICE = ['monitor', 'device'] as const;

export function readMonitorToken(): string | null {
    try {
        return window.localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}

export function writeMonitorToken(token: string | null): void {
    try {
        if (token) window.localStorage.setItem(TOKEN_KEY, token);
        else window.localStorage.removeItem(TOKEN_KEY);
    } catch {
        // Private mode: the TV pairs again after a restart
    }
}

/** The board every 10 s; keeps the last good board through failures and counts them. */
export function useMonitorBoard(token: string | null) {
    const failures = useRef(0);
    const [lastOkAt, setLastOkAt] = useState<number | null>(null);

    const query = useQuery({
        queryKey: ['monitor', 'board', token],
        queryFn: async () => {
            try {
                const board = await monitorApi.board(token as string);
                failures.current = 0;
                setLastOkAt(Date.now());
                return board;
            } catch (error) {
                if (!isUnpaired(error)) failures.current += 1;
                throw error;
            }
        },
        enabled: token !== null,
        // Polls while the browser says it is offline, so failures add up and the "ขาดการเชื่อมต่อ" label shows
        networkMode: 'always',
        refetchInterval: (q) => (isUnpaired(q.state.error) ? false : BOARD_EVERY_MS),
        refetchIntervalInBackground: true,
        refetchOnWindowFocus: false,
        retry: false,
        placeholderData: (previous) => previous,
    });

    return { ...query, failures: failures.current, lastOkAt, unpaired: isUnpaired(query.error) };
}

/**
 * A board person's photo as a local image URL: fetched once per photo fingerprint with the TV's token and kept,
 * so the 10-second board refresh never downloads it again. Null until it loads, and for good when it fails.
 */
export function useMonitorPhoto(person: MonitorPerson): string | null {
    const token = readMonitorToken();
    const { data } = useQuery({
        queryKey: ['monitor', 'photo', person.id, person.photo],
        queryFn: async () => URL.createObjectURL(await monitorApi.photo(person.id, person.photo as string, token as string)),
        enabled: person.photo !== null && token !== null,
        staleTime: Infinity,
        gcTime: Infinity,
        retry: false,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
    });

    return data ?? null;
}

/** A pairing code for this TV, re-requested when it expires. */
export function usePairingCode(enabled: boolean) {
    return useQuery({
        queryKey: ['monitor', 'pairing-code'],
        queryFn: monitorApi.requestCode,
        enabled,
        staleTime: Infinity,
        refetchInterval: (q) => {
            const left = q.state.data ? codeLeftMs(q.state.dataUpdatedAt, q.state.data.expires_in, Date.now()) : 5_000;
            return Math.max(1_000, left);
        },
        refetchIntervalInBackground: true,
        refetchOnWindowFocus: false,
        retry: true,
        retryDelay: 5_000,
    });
}

/** Waits for an admin to type this TV's code. */
export function usePairingPoll(pairingId: string | null) {
    return useQuery({
        queryKey: ['monitor', 'pairing', pairingId],
        queryFn: () => monitorApi.pollPairing(pairingId as string),
        enabled: pairingId !== null,
        refetchInterval: PAIR_POLL_MS,
        refetchIntervalInBackground: true,
        refetchOnWindowFocus: false,
        gcTime: 0,
    });
}

/** Settings: the paired TV's status, refreshed every 10 s while the section is open. */
export const useMonitorDevice = () =>
    useQuery({ queryKey: DEVICE, queryFn: monitorApi.deviceStatus, refetchInterval: BOARD_EVERY_MS, refetchOnWindowFocus: true });

function useDeviceWrite<A>(write: (arg: A) => Promise<MonitorDeviceStatus>) {
    const qc = useQueryClient();
    const onSuccess = useCallback((status: MonitorDeviceStatus) => qc.setQueryData(DEVICE, status), [qc]);
    return useMutation({ mutationFn: write, onSuccess });
}

export const usePairMonitor = () => useDeviceWrite((code: string) => monitorApi.pair(code));

export const useUnpairMonitor = () => useDeviceWrite<void>(() => monitorApi.unpair());
