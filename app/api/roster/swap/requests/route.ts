import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  assertActivityAccess,
  requireActivityUser,
} from '@/lib/activity-auth';
import { isValidDateStr } from '@/lib/roster';
import {
  assertSwapWritable,
  createSwapRequest,
  listSwapRequests,
  loadSwapGrid,
  insertSwapAudit,
  requireSwapDb,
  validateSwapRequest,
} from '@/lib/swap-db';
import { notifySwapEvent, resolveSwapEmails } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/roster/swap/requests — create a swap request (advisor only,
 *  draft or submitted). The requester is re-derived from the session and
 *  both current shifts are re-fetched from the roster grid server-side —
 *  client-supplied names/shifts are never trusted.
 *  GET /api/roster/swap/requests?status&from&to&q — role-scoped list. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    if (user.role !== 'advisor' || !user.iHelpId) {
      throw new ActivityError(403, 'Only advisors with a roster I-help ID can submit swap requests.');
    }
    const body = (await request.json().catch(() => null)) as {
      partnerIHelpId?: unknown;
      effectiveDate?: unknown;
      requesterProposedRaw?: unknown;
      partnerProposedRaw?: unknown;
      reason?: unknown;
      remarks?: unknown;
      submit?: unknown;
    } | null;
    if (!body) throw new ActivityError(400, 'Invalid request body.');
    const partnerIHelpId = String(body.partnerIHelpId || '').trim();
    const effectiveDate = String(body.effectiveDate || '').trim();
    const requesterProposedRaw = String(body.requesterProposedRaw || '').trim();
    const partnerProposedRaw = String(body.partnerProposedRaw || '').trim();
    const reason = String(body.reason || '').trim();
    const remarks = String(body.remarks || '').trim();
    const submit = body.submit === true;
    if (!partnerIHelpId) throw new ActivityError(400, 'Choose a swap partner first.');
    if (!isValidDateStr(effectiveDate)) {
      throw new ActivityError(400, 'Invalid effective date: use yyyy-MM-dd.');
    }
    if (reason.length > 500) throw new ActivityError(400, 'The reason must be 500 characters or fewer.');
    if (remarks.length > 1000) throw new ActivityError(400, 'Remarks must be 1000 characters or fewer.');

    const supabase = requireSwapDb();
    const grid = await loadSwapGrid(effectiveDate);
    const validated = await validateSwapRequest(
      supabase,
      grid,
      user.iHelpId,
      partnerIHelpId,
      effectiveDate,
      requesterProposedRaw,
      partnerProposedRaw,
    );

    // Emails are resolved server-side (never from the client) so the
    // partner can be notified on submit. A lookup failure never blocks
    // the request — the missing recipient is simply not notified.
    const emails = await resolveSwapEmails(user.iHelpId, partnerIHelpId, user.email);
    const created = await createSwapRequest(supabase, {
      requester_i_help_id: user.iHelpId,
      requester_name: validated.requester.name,
      requester_designation: validated.requester.designation,
      partner_i_help_id: partnerIHelpId,
      partner_name: validated.partner.name,
      partner_designation: validated.partner.designation,
      effective_date: effectiveDate,
      requester_current_raw: validated.requester.raw,
      requester_current_label: validated.requester.label,
      requester_current_status: validated.requester.status,
      partner_current_raw: validated.partner.raw,
      partner_current_label: validated.partner.label,
      partner_current_status: validated.partner.status,
      requester_proposed_raw: validated.requesterProposedRaw,
      partner_proposed_raw: validated.partnerProposedRaw,
      reason,
      remarks,
      status: submit ? 'pending_partner' : 'draft',
      sync_status: 'pending',
      created_by_email: user.email,
      requester_email: emails.requesterEmail,
      partner_email: emails.partnerEmail,
    });
    await insertSwapAudit(supabase, created.id, user.email, user.role, 'created', {
      request_code: created.requestCode,
      effective_date: effectiveDate,
      partner_i_help_id: partnerIHelpId,
    });
    if (submit) {
      await insertSwapAudit(supabase, created.id, user.email, user.role, 'submitted', {
        request_code: created.requestCode,
      });
      // Notify the partner — best-effort, never fails the request.
      await notifySwapEvent('swap_submitted', created);
    }
    return Response.json({ ok: true, data: { request: created } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}

export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const url = new URL(request.url);
    const status = url.searchParams.get('status') || undefined;
    const from = url.searchParams.get('from') || undefined;
    const to = url.searchParams.get('to') || undefined;
    const q = url.searchParams.get('q') || undefined;
    if (from && !isValidDateStr(from)) {
      throw new ActivityError(400, 'Invalid from date: use yyyy-MM-dd.');
    }
    if (to && !isValidDateStr(to)) {
      throw new ActivityError(400, 'Invalid to date: use yyyy-MM-dd.');
    }
    const supabase = requireSwapDb();
    const requests = await listSwapRequests(supabase, { user, status, from, to, q });
    return Response.json({ ok: true, data: { requests } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
