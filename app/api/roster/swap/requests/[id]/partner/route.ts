import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import {
  assertSwapWritable,
  getSwapRequest,
  insertSwapAudit,
  requireSwapDb,
  updateSwapRequest,
} from '@/lib/swap-db';
import { notifySwapEvent } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/roster/swap/requests/[id]/partner — the partner accepts or
 *  rejects. Partner only; status must be pending_partner. Accepted moves
 *  the request to pending_tl; rejected ends it as partner_rejected. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    const supabase = requireSwapDb();
    const swap = await getSwapRequest(supabase, id);
    if (!swap) throw new ActivityError(404, 'Swap request not found.');
    if (user.role !== 'advisor' || user.iHelpId !== swap.partnerIHelpId) {
      throw new ActivityError(404, 'Swap request not found.');
    }
    if (swap.status !== 'pending_partner') {
      throw new ActivityError(400, 'This swap request is not waiting for partner confirmation.');
    }
    const body = (await request.json().catch(() => null)) as {
      decision?: unknown;
      remarks?: unknown;
    } | null;
    if (!body) throw new ActivityError(400, 'Invalid request body.');
    const decision = String(body.decision || '').trim();
    if (decision !== 'accepted' && decision !== 'rejected') {
      throw new ActivityError(400, 'Decision must be accepted or rejected.');
    }
    const remarks = String(body.remarks || '').trim();
    if (remarks.length > 1000) throw new ActivityError(400, 'Remarks must be 1000 characters or fewer.');
    const nowIso = new Date().toISOString();
    const updated = await updateSwapRequest(supabase, swap.id, {
      status: decision === 'accepted' ? 'pending_tl' : 'partner_rejected',
      partner_decision: decision,
      partner_decision_at: nowIso,
      partner_remarks: remarks,
    });
    await insertSwapAudit(
      supabase,
      swap.id,
      user.email,
      user.role,
      decision === 'accepted' ? 'partner_accepted' : 'partner_rejected',
      { request_code: swap.requestCode, remarks: remarks || null },
    );
    // Notify the requester — best-effort, never fails the decision.
    await notifySwapEvent(
      decision === 'accepted' ? 'swap_partner_accepted' : 'swap_partner_rejected',
      updated,
    );
    return Response.json({ ok: true, data: { request: updated } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
