import { isSupabaseConfigured } from '@/lib/supabase';
import {
  ActivityAuthError,
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, reviewReconciliation } from '@/lib/activity';
import { notifyReconciliationEvent } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/activity/reconciliation/[id]/review {decision, reviewRemarks?}
 *  — Team Leader only. Approve applies the correction (updates the
 *  session in place, or creates it for a missed activity); reject leaves
 *  the session untouched. Remarks are required for a rejection. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!canManageActivity(user)) {
      throw new ActivityAuthError(403, 'Only the Team Leader can review correction requests.');
    }
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as {
      decision?: unknown;
      reviewRemarks?: unknown;
    } | null;
    if (!body || (body.decision !== 'approved' && body.decision !== 'rejected')) {
      throw new ActivityError(400, 'Decision must be approved or rejected.');
    }
    const data = await reviewReconciliation(user, {
      requestId: id,
      decision: body.decision,
      reviewRemarks: typeof body.reviewRemarks === 'string' ? body.reviewRemarks : undefined,
    });
    // Notify the requesting advisor — best-effort, never fails the review.
    // A missing advisor email is skipped + logged inside the notifier.
    await notifyReconciliationEvent(
      data.status === 'approved' ? 'reconciliation_approved' : 'reconciliation_rejected',
      data,
      data.employeeEmail,
    );
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
