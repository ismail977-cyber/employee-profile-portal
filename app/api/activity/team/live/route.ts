import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, getTeamLive, todayDhakaIso } from '@/lib/activity';
import { isValidDhakaDate } from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

/** GET /api/activity/team/live?date= — the live team board for one Dhaka
 *  day (default today). Team Leader, QA and advisors. Viewers are
 *  blocked by assertActivityAccess. */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') || todayDhakaIso();
    if (!isValidDhakaDate(date)) {
      throw new ActivityError(400, 'Invalid date format. Use yyyy-MM-dd.');
    }
    const data = await getTeamLive(date);
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
