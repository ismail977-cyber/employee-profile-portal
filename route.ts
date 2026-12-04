import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { activityErrorResponse, stopSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** POST /api/activity/stop — stop the CALLER's active session. Advisor
 *  only. Any id in the body is ignored; only the caller's own active
 *  session can ever be stopped here. A double-stop is safe (0 rows). */
export async function POST() {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const session = await stopSession(user, employeeId);
    return Response.json({ ok: true, data: session });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
