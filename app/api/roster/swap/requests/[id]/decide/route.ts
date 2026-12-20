import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import {
  assertSwapWritable,
  getSwapRequest,
  insertSwapAudit,
  requireSwapDb,
  runSwapSync,
  updateSwapRequest,
} from '@/lib/swap-db';
import { notifySwapEvent } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/roster/swap/requests/[id]/decide — Team Leader only; status
 *  must be pending_tl. Rejected requires remarks. Approved records the
 *  TL decision and then IMMEDIATELY runs the sheet sync in this same
 *  request (via the shared runSwapSync): a failed sync leaves the
 *  request as sync_failed with a 200 — the UI reads status + syncError. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    assertSwapWritable(user);
    if (!canManageActivity(user)) {
      throw new ActivityError(403, 'Only the Team Leader can decide swap requests.');
    }
    const supabase = requireSwapDb();
    const swap = await getSwapRequest(supabase, id);
    if (!swap) throw new ActivityError(404, 'Swap request not found.');
    if (swap.status !== 'pending_tl') {
      throw new ActivityError(400, 'This swap request is not waiting for Team Leader approval.');
    }
    const body = (await request.json().catch(() => null)) as {
      decision?: unknown;
      remarks?: unknown;
    } | null;
    if (!body) throw new ActivityError(400, 'Invalid request body.');
    const decision = String(body.decision || '').trim();
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new ActivityError(400, 'Decision must be approved or rejected.');
    }
    const remarks = String(body.remarks || '').trim();
    if (remarks.length > 1000) throw new ActivityError(400, 'Remarks must be 1000 characters or fewer.');
    if (decision === 'rejected' && !remarks) {
      throw new ActivityError(400, 'Remarks are required when rejecting a swap request.');
    }
    const nowIso = new Date().toISOString();
    const decided = await updateSwapRequest(supabase, swap.id, {
      tl_decision: decision,
      tl_decided_by: user.email,
      tl_decided_at: nowIso,
      tl_remarks: remarks,
      ...(decision === 'rejected' ? { status: 'rejected' } : {}),
    });
    await insertSwapAudit(
      supabase,
      swap.id,
      user.email,
      user.role,
      decision === 'approved' ? 'tl_approved' : 'tl_rejected',
      { request_code: swap.requestCode, remarks: remarks || null },
    );
    if (decision === 'rejected') {
      // Notify both advisors — best-effort, never fails the decision.
      await notifySwapEvent('swap_tl_rejected', decided);
      return Response.json({ ok: true, data: { request: decided } });
    }
    // Notify both advisors of the approval BEFORE the sync runs, so the
    // approval notification always precedes the completed/failed one
    // (runSwapSync notifies the sync outcome itself).
    await notifySwapEvent('swap_tl_approved', decided);
    const synced = await runSwapSync(supabase, decided, user.email, 'sync_started');
    return Response.json({ ok: true, data: { request: synced } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
