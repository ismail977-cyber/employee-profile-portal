import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  canViewTeamActivity,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import {
  ActivityError,
  activityErrorResponse,
  listMyReconciliationRequests,
  listTeamReconciliationRequests,
  submitReconciliation,
} from '@/lib/activity';
import { notifyReconciliationEvent } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** GET /api/activity/reconciliation — advisor: own requests; TL/reviewers: all
 *  requests (?status=&search=&page=&pageSize=). Viewer 403. */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 10));
    const status = searchParams.get('status') || undefined;
    if (user.role === 'advisor') {
      const { employeeId } = requireAdvisorIdentity(user);
      const data = await listMyReconciliationRequests(employeeId, { page, pageSize, status });
      return Response.json({ ok: true, data: data.requests, pagination: data.pagination });
    }
    if (!canViewTeamActivity(user)) {
      throw new ActivityError(403, 'Only the Team Leader and reviewers can view all correction requests.');
    }
    const search = searchParams.get('search') || undefined;
    const data = await listTeamReconciliationRequests({ page, pageSize, status, advisorSearch: search });
    return Response.json({
      ok: true,
      data: data.requests,
      pagination: data.pagination,
      pendingCount: data.pendingCount,
    });
  } catch (e) {
    return activityErrorResponse(e);
  }
}

/** POST /api/activity/reconciliation — advisor submits a correction
 *  request (existing session or missed activity). The server validates
 *  the range, the reason, ownership and duplicate pending requests. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId, advisorName } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as {
      sessionId?: unknown;
      activityId?: unknown;
      requestedStart?: unknown;
      requestedEnd?: unknown;
      reason?: unknown;
      remarks?: unknown;
    } | null;
    if (
      !body ||
      typeof body.activityId !== 'string' ||
      !body.activityId ||
      typeof body.requestedStart !== 'string' ||
      !body.requestedStart ||
      typeof body.requestedEnd !== 'string' ||
      !body.requestedEnd ||
      typeof body.reason !== 'string' ||
      !body.reason
    ) {
      throw new ActivityError(400, 'Activity, requested start/end times and a reason are all required.');
    }
    if (body.sessionId !== undefined && body.sessionId !== null && typeof body.sessionId !== 'string') {
      throw new ActivityError(400, 'Invalid session.');
    }
    const data = await submitReconciliation(user, employeeId, advisorName, {
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : null,
      activityId: body.activityId,
      requestedStart: body.requestedStart,
      requestedEnd: body.requestedEnd,
      reason: body.reason,
      remarks: typeof body.remarks === 'string' ? body.remarks : undefined,
    });
    // Notify the Team Leader — best-effort, never fails the submit.
    await notifyReconciliationEvent('reconciliation_submitted', data);
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
