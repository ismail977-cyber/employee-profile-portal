// In-portal notifications — SERVER ONLY.
// The bell in the header reads these rows; there is NO email/SMS sending
// in this portal and none is added here. Every insert is best-effort: a
// notification failure must NEVER break the swap flow that triggered it
// (createNotification swallows its own errors), and notifySwapEvent
// itself never throws.
//
// Tables (migration 003, public.portal_notifications): RLS enabled with
// no policies — only the service_role key may read/write them.
//
// Recipient emails come from the stored requester_email / partner_email
// columns on the swap request (populated at creation, server-side, from
// the session + the Employee Database lookup — never from the client).
// The requester's created_by_email is the fallback when requester_email
// is missing; the TL address comes from the stored tl_decided_by.

import type { SupabaseClient } from '@supabase/supabase-js';
import { ActivityError } from '@/lib/activity';
import { getTeamRoster } from '@/lib/activity';
import { formatDhakaDate, formatDhakaDateTimeShort, formatDhakaTime } from '@/lib/activity-format';
import { getSupabase } from '@/lib/supabase';
import type { ReconciliationRequestDto } from '@/lib/activity-format';
import type { SwapRequest } from '@/lib/swap';

/** The Team Leader's account (Ismail Hossain) — the SINGLE source of
 *  truth for TL notification recipients in this Next.js app. The Apps
 *  Script `auth` action is the authority for roles; this constant is
 *  only the recipient address for TL notifications. Do not duplicate
 *  this address anywhere else. */
export const TEAM_LEADER_EMAIL = 'ismail@10minuteschool.com';

/** Require a configured Supabase client (notification routes call this
 *  first). */
export function requireNotificationsDb(): SupabaseClient {
  const supabase = getSupabase();
  if (!supabase) throw new ActivityError(503, 'Supabase is not configured.');
  return supabase;
}

export type PortalNotificationType =
  | 'swap_submitted'
  | 'swap_submitted_tl'
  | 'swap_partner_accepted'
  | 'swap_pending_tl'
  | 'swap_partner_rejected'
  | 'swap_tl_approved'
  | 'swap_tl_rejected'
  | 'swap_completed'
  | 'swap_sync_failed'
  | 'swap_cancelled'
  | 'reconciliation_submitted'
  | 'reconciliation_approved'
  | 'reconciliation_rejected';

export interface NotificationInput {
  recipientEmail: string;
  type: PortalNotificationType;
  title: string;
  message: string;
  link?: string;
  relatedRequestId?: string;
  requestCode?: string;
}

/** Insert one notification row. NEVER throws — logs and returns false on
 *  failure so the caller's flow is never broken by a notification. */
export async function createNotification(input: NotificationInput): Promise<boolean> {
  try {
    const supabase = getSupabase();
    if (!supabase) {
      console.error('portal notification skipped (Supabase not configured)', input.type, input.requestCode);
      return false;
    }
    const email = String(input.recipientEmail || '').trim().toLowerCase();
    if (!email) {
      console.error('portal notification skipped (no recipient email)', input.type, input.requestCode);
      return false;
    }
    const { error } = await supabase.from('portal_notifications').insert({
      recipient_email: email,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link || '',
      related_request_id: input.relatedRequestId || null,
      request_code: input.requestCode || '',
      is_read: false,
    });
    if (error) throw new Error(error.message);
    return true;
  } catch (err) {
    console.error('portal notification failed', input.type, input.requestCode, err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Email resolution (creation time, best-effort, never throws)
// ---------------------------------------------------------------------------

export interface SwapEmails {
  requesterEmail: string;
  partnerEmail: string;
}

/** Resolve both parties' emails server-side: the requester from the
 *  verified session email, the partner from the Employee Database
 *  (Active advisors only, via getTeamRoster). A lookup failure returns
 *  the session email + '' — the swap proceeds and the missing recipient
 *  is simply not notified (logged by createNotification). */
export async function resolveSwapEmails(
  requesterIHelpId: string,
  partnerIHelpId: string,
  requesterSessionEmail: string,
): Promise<SwapEmails> {
  const requesterEmail = String(requesterSessionEmail || '').trim().toLowerCase();
  let partnerEmail = '';
  try {
    const roster = await getTeamRoster();
    const partner = roster.find((a) => a.iHelpId === partnerIHelpId);
    partnerEmail = String(partner?.email || '').trim().toLowerCase();
    if (!partnerEmail) {
      console.error('portal notification: no email found for partner I-help ID', partnerIHelpId);
    }
  } catch (err) {
    console.error('portal notification: employee lookup failed', err);
  }
  return { requesterEmail, partnerEmail };
}

// ---------------------------------------------------------------------------
// Swap events -> notifications
// ---------------------------------------------------------------------------

export type SwapNotificationEvent =
  | 'swap_submitted'
  | 'swap_partner_accepted'
  | 'swap_partner_rejected'
  | 'swap_tl_approved'
  | 'swap_tl_rejected'
  | 'swap_completed'
  | 'swap_sync_failed'
  | 'swap_cancelled';

interface PendingNotification extends NotificationInput {
  // One entry per recipient; createNotification is called for each.
}

/** "9 Dec 2026" for the swap's effective date. */
function swapDate(request: SwapRequest): string {
  return formatDhakaDate(request.effectiveDate);
}

/** Map one swap event to its recipient notifications and send them.
 *  NEVER throws — every insert is individually best-effort. Recipients
 *  with a missing email are skipped (and logged by createNotification).
 *  The caller decides WHEN to call this (after the transition has been
 *  persisted); this function only builds + sends. */
export async function notifySwapEvent(
  event: SwapNotificationEvent,
  request: SwapRequest,
): Promise<void> {
  const date = swapDate(request);
  const code = request.requestCode;
  const requesterEmail = String(request.requesterEmail || request.createdByEmail || '').trim().toLowerCase();
  const partnerEmail = String(request.partnerEmail || '').trim().toLowerCase();
  const tlEmail = String(request.tlDecidedBy || '').trim().toLowerCase();
  const requestsLink = '/roster/swap/requests';
  const approvalsLink = '/roster/swap/approvals';
  const myRosterLink = '/roster/my';

  const out: PendingNotification[] = [];
  switch (event) {
    case 'swap_submitted':
      out.push({
        recipientEmail: partnerEmail,
        type: 'swap_submitted',
        title: 'New roster swap request',
        message:
          `${request.requesterName} (I-help ${request.requesterIHelpId}) wants to swap shifts with you ` +
          `on ${date} — your ${request.partnerCurrentLabel} for their ${request.requesterCurrentLabel}. ` +
          'It is waiting for Team Leader approval — no action needed from you.',
        link: requestsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      // The Team Leader is notified too, so a new request never sits
      // unseen while it waits for TL approval.
      out.push({
        recipientEmail: TEAM_LEADER_EMAIL,
        type: 'swap_submitted_tl',
        title: 'New roster swap request',
        message:
          `${request.requesterName} (I-help ${request.requesterIHelpId}) submitted a swap request with ` +
          `${request.partnerName} for ${date} — ${request.requesterCurrentLabel} for ${request.partnerCurrentLabel}. ` +
          'It is waiting for your approval.',
        link: approvalsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      break;
    case 'swap_partner_accepted':
      out.push({
        recipientEmail: requesterEmail,
        type: 'swap_partner_accepted',
        title: 'Swap request accepted',
        message:
          `${request.partnerName} accepted your swap request for ${date}. ` +
          'It is now waiting for Team Leader approval.',
        link: requestsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      // The request is now ready for TL approval — notify the TL.
      out.push({
        recipientEmail: TEAM_LEADER_EMAIL,
        type: 'swap_pending_tl',
        title: 'Swap ready for approval',
        message:
          `${request.partnerName} accepted the swap request from ${request.requesterName} for ${date}. ` +
          'It is now waiting for your approval.',
        link: approvalsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      break;
    case 'swap_partner_rejected':
      out.push({
        recipientEmail: requesterEmail,
        type: 'swap_partner_rejected',
        title: 'Swap request declined',
        message: `${request.partnerName} declined your swap request for ${date}.`,
        link: requestsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      break;
    case 'swap_tl_approved':
      for (const email of [requesterEmail, partnerEmail]) {
        out.push({
          recipientEmail: email,
          type: 'swap_tl_approved',
          title: 'Swap request approved',
          message: `Your swap request for ${date} was approved by the Team Leader. The roster update is in progress.`,
          link: requestsLink,
          relatedRequestId: request.id,
          requestCode: code,
        });
      }
      break;
    case 'swap_tl_rejected': {
      const remarks = String(request.tlRemarks || '').trim();
      for (const email of [requesterEmail, partnerEmail]) {
        out.push({
          recipientEmail: email,
          type: 'swap_tl_rejected',
          title: 'Swap request not approved',
          message:
            `Your swap request for ${date} was not approved by the Team Leader.` +
            (remarks ? ` Team Leader's remarks: ${remarks}` : ''),
          link: requestsLink,
          relatedRequestId: request.id,
          requestCode: code,
        });
      }
      break;
    }
    case 'swap_completed': {
      const pairs: { email: string; newShift: string }[] = [
        { email: requesterEmail, newShift: request.requesterProposedRaw },
        { email: partnerEmail, newShift: request.partnerProposedRaw },
      ];
      for (const { email, newShift } of pairs) {
        out.push({
          recipientEmail: email,
          type: 'swap_completed',
          title: 'Swap completed',
          message: `Swap completed — your shift on ${date} is now ${newShift}.`,
          link: myRosterLink,
          relatedRequestId: request.id,
          requestCode: code,
        });
      }
      break;
    }
    case 'swap_sync_failed':
      for (const email of [requesterEmail, partnerEmail]) {
        out.push({
          recipientEmail: email,
          type: 'swap_sync_failed',
          title: 'Swap sync failed',
          message:
            `The approved swap for ${date} could not be written to the roster sheet. ` +
            'The Team Leader has been notified — no roster change was made.',
          link: requestsLink,
          relatedRequestId: request.id,
          requestCode: code,
        });
      }
      out.push({
        recipientEmail: tlEmail,
        type: 'swap_sync_failed',
        title: 'Swap sync failed',
        message:
          `The approved swap ${code} for ${date} could not be written to the roster sheet. ` +
          'Review it in Swap Approval Management.',
        link: approvalsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      break;
    case 'swap_cancelled':
      out.push({
        recipientEmail: partnerEmail,
        type: 'swap_cancelled',
        title: 'Swap request cancelled',
        message: `${request.requesterName} cancelled the swap request for ${date}.`,
        link: requestsLink,
        relatedRequestId: request.id,
        requestCode: code,
      });
      break;
  }

  // Dedupe identical (email, link) pairs so nobody gets the same
  // notification twice for one event.
  const seen = new Set<string>();
  for (const n of out) {
    const key = `${String(n.recipientEmail || '').trim().toLowerCase()}|${n.link}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await createNotification(n);
  }
}

// ---------------------------------------------------------------------------
// Time reconciliation events -> notifications
// ---------------------------------------------------------------------------

export type ReconciliationNotificationEvent =
  | 'reconciliation_submitted'
  | 'reconciliation_approved'
  | 'reconciliation_rejected';

/** Map one reconciliation event to its notification and send it.
 *  NEVER throws — the insert is best-effort via createNotification.
 *  NOTE: related_request_id is NOT set here — that column is a foreign
 *  key to roster_swap_requests, so a reconciliation request id would
 *  violate it. The bell shows title + message + link only.
 *  `advisorEmail` is the requesting advisor's stored submit-time email
 *  (row.employee_email); it is only needed for the decision events. */
export async function notifyReconciliationEvent(
  event: ReconciliationNotificationEvent,
  request: ReconciliationRequestDto,
  advisorEmail?: string,
): Promise<void> {
  const range =
    `${formatDhakaDateTimeShort(request.requestedStart)} – ${formatDhakaTime(request.requestedEnd)}`;
  const reconciliationLink = '/activity/reconciliation';
  const myActivityLink = '/activity';

  const out: PendingNotification[] = [];
  switch (event) {
    case 'reconciliation_submitted':
      out.push({
        recipientEmail: TEAM_LEADER_EMAIL,
        type: 'reconciliation_submitted',
        title: 'New time correction request',
        message:
          `${request.advisorName} requested a time correction for ${request.activityName} — ${range}. ` +
          'Review it in Time Reconciliation.',
        link: reconciliationLink,
      });
      break;
    case 'reconciliation_approved':
      out.push({
        recipientEmail: String(advisorEmail || '').trim().toLowerCase(),
        type: 'reconciliation_approved',
        title: 'Time correction approved',
        message:
          `Your time correction request for ${request.activityName} (${range}) was approved by the Team Leader.` +
          (request.reviewRemarks
            ? ` Team Leader's remarks: ${String(request.reviewRemarks).trim()}`
            : ''),
        link: myActivityLink,
      });
      break;
    case 'reconciliation_rejected': {
      const remarks = String(request.reviewRemarks || '').trim();
      out.push({
        recipientEmail: String(advisorEmail || '').trim().toLowerCase(),
        type: 'reconciliation_rejected',
        title: 'Time correction not approved',
        message:
          `Your time correction request for ${request.activityName} (${range}) was not approved by the Team Leader.` +
          (remarks ? ` Team Leader's remarks: ${remarks}` : ''),
        link: myActivityLink,
      });
      break;
    }
  }

  for (const n of out) {
    await createNotification(n);
  }
}
