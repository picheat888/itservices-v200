// How the drawer's Rule row names a case from a request: the request it came from ("คำขออุปกรณ์มือถือ").
import { REQUEST_TYPE_LABEL_KEY } from '../../../shared/lib/request-title.ts';
import type { ServiceRequestType } from '../../../shared/types';

/** Types whose name already reads as a request ("ขอใช้…", "คำขออื่น ๆ"), so the template would double it. */
const OWN_WORDING: Partial<Record<ServiceRequestType, string>> = {
    social: 'ticket_sla_target_request_social',
    fileshare: 'ticket_sla_target_request_fileshare',
    other: 'ticket_sla_target_request_other',
};

/** The request a target rule belongs to; an unknown type reads as the plain "request type". */
export function requestRuleLabel(type: string, t: (key: string) => string): string {
    const own = OWN_WORDING[type as ServiceRequestType];
    if (own) return t(own);
    const name = REQUEST_TYPE_LABEL_KEY[type as ServiceRequestType];

    return name ? t('ticket_sla_target_request_type').replace('{type}', t(name)) : t('ticket_sla_target_request');
}
