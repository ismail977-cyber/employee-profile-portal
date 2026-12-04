import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, startSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** POST /api/activity/start {activityId} — start an activity for the
 *  CALLER. Advisor only. The start time is the server clock; a second
 *  active session is rejected with 409 by the database constraint. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId, advisorName } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as { activityId?: unknown } | null;
    if (!body || typeof body.activityId !== 'string' || !body.activityId) {
      throw new ActivityError(400, 'Please choose an activity first.');
    }
    const session = await startSession(user, employeeId, advisorName, body.activityId);
    return Response.json({ ok: true, data: session });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
