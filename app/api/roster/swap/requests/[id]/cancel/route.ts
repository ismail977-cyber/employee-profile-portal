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

/** POST /api/roster/swap/requests/[id]/cancel — the requester withdraws
 *  the request. Requester only; allowed from draft, pending_partner and
 *  pending_tl. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    const supabase = requireSwapDb();
    const swap = await getSwapRequest(supabase, id);
    if (!swap) throw new ActivityError(404, 'Swap request not found.');
    if (user.role !== 'advisor' || user.iHelpId !== swap.requesterIHelpId) {
      throw new ActivityError(404, 'Swap request not found.');
    }
    if (swap.status !== 'draft' && swap.status !== 'pending_partner' && swap.status !== 'pending_tl') {
      throw new ActivityError(400, 'This swap request can no longer be cancelled.');
    }
    const wasStatus = swap.status;
    const updated = await updateSwapRequest(supabase, swap.id, { status: 'cancelled' });
    await insertSwapAudit(supabase, swap.id, user.email, user.role, 'cancelled', {
      request_code: swap.requestCode,
    });
    // Only a request the partner already knew about notifies them — a
    // draft cancelled before submit notifies nobody.
    if (wasStatus === 'pending_partner' || wasStatus === 'pending_tl') {
      await notifySwapEvent('swap_cancelled', updated);
    }
    return Response.json({ ok: true, data: { request: updated } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
