import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import {
  assertSwapWritable,
  getSwapRequest,
  insertSwapAudit,
  loadSwapGrid,
  requireSwapDb,
  updateSwapRequest,
  validateSwapRequest,
} from '@/lib/swap-db';
import { notifySwapEvent } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/roster/swap/requests/[id]/submit — move a draft to
 *  pending_tl (no partner confirmation step). Requester only; the full validation is re-run
 *  against a freshly loaded month grid, and the stored current shifts
 *  are refreshed from that grid so the later sheet sync compares
 *  against the roster as it stands at submit time. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    const supabase = requireSwapDb();
    const request = await getSwapRequest(supabase, id);
    if (!request) throw new ActivityError(404, 'Swap request not found.');
    if (user.role !== 'advisor' || user.iHelpId !== request.requesterIHelpId) {
      throw new ActivityError(404, 'Swap request not found.');
    }
    if (request.status !== 'draft') {
      throw new ActivityError(400, 'Only a draft swap request can be submitted.');
    }
    const grid = await loadSwapGrid(request.effectiveDate);
    const validated = await validateSwapRequest(
      supabase,
      grid,
      request.requesterIHelpId,
      request.partnerIHelpId,
      request.effectiveDate,
      request.requesterProposedRaw,
      request.partnerProposedRaw,
    );
    const updated = await updateSwapRequest(supabase, request.id, {
      requester_current_raw: validated.requester.raw,
      requester_current_label: validated.requester.label,
      requester_current_status: validated.requester.status,
      partner_current_raw: validated.partner.raw,
      partner_current_label: validated.partner.label,
      partner_current_status: validated.partner.status,
      requester_proposed_raw: validated.requesterProposedRaw,
      partner_proposed_raw: validated.partnerProposedRaw,
      status: 'pending_tl',
    });
    await insertSwapAudit(supabase, request.id, user.email, user.role, 'submitted', {
      request_code: request.requestCode,
    });
    // Notify the partner — best-effort, never fails the submit.
    await notifySwapEvent('swap_submitted', updated);
    return Response.json({ ok: true, data: { request: updated } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
