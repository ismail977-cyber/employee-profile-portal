import { isSupabaseConfigured } from '@/lib/supabase';
import {
  ActivityAuthError,
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, forceStopSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** POST /api/activity/team/stop {employeeId, reason} — the Team Leader
 *  stops an advisor's running activity. QA and advisors get 403. No
 *  session id or timestamps are accepted from the body. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!canManageActivity(user)) {
      throw new ActivityAuthError(403, 'Only the Team Leader can stop an activity.');
    }
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as {
      employeeId?: unknown;
      reason?: unknown;
    } | null;
    if (!body || typeof body.employeeId !== 'string' || !body.employeeId) {
      throw new ActivityError(400, 'Choose an advisor first.');
    }
    if (typeof body.reason !== 'string') {
      throw new ActivityError(400, 'A reason is required to stop an activity.');
    }
    const session = await forceStopSession(user, body.employeeId, body.reason);
    return Response.json({ ok: true, data: session });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
