// Which Requests list scope (?tab=) a request bell opens over: the one the request waits in for the reader.
// Pure (no React, no aliases), so node tests load it as is.

export type RequestBellTab = 'all' | 'approvals' | 'queue';

/**
 * A step waiting on the reader opens under "Waiting for me", or under "Waiting for IT" once the request is approved
 * (only IT's completion step is left then); the request status rides on the bell because a stalled reminder goes to
 * both. A stalled bell sent before it carried a status opens under "Waiting for me". News for the requester, a
 * cancellation and a stuck request open the whole list.
 */
export function requestBellTab(subtype: string | undefined, status: string | null | undefined): RequestBellTab {
    if (subtype === 'ready_to_complete') return 'queue';
    if (subtype === 'waiting' || subtype === 'stalled') return status === 'approved' ? 'queue' : 'approvals';
    return 'all';
}
