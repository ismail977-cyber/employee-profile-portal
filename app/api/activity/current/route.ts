import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { activityErrorResponse, getActiveSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** GET /api/activity/current — the caller's active session (or null) plus
 *  the server clock. Advisor only. The timer is computed from the
 *  server start_time, so it survives refresh/logout/disconnect. */
export async function GET() {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const session = await getActiveSession(employeeId);
    return Response.json({ ok: true, data: { session, serverNow: new Date().toISOString() } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
