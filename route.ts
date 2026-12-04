import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { activityErrorResponse, getTodaySummary, todayDhakaIso } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** GET /api/activity/today — today's summary for the CALLER (Asia/Dhaka
 *  day, server-computed). Advisor only. */
export async function GET() {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const data = await getTodaySummary(employeeId, todayDhakaIso());
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
