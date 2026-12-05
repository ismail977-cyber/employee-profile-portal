import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { todayDhaka } from '@/lib/leads-supabase';
import { getRosterDayForAll, isValidDateStr } from '@/lib/roster';

export const dynamic = 'force-dynamic';

/** GET /api/roster/day?date=yyyy-MM-dd — every advisor's roster day for
 *  one date. Any signed-in team member (Team Leader, QA, advisor) —
 *  advisors see the same shift pills on the Live board as the Team
 *  Leader (Ismail, 2026-12-05). Advisors still use /api/roster for
 *  their own day on My Activity. Defaults to today (Asia/Dhaka). */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const url = new URL(request.url);
    const date = (url.searchParams.get('date') || todayDhaka()).trim();
    if (!isValidDateStr(date)) {
      throw new ActivityError(400, 'Invalid date: use yyyy-MM-dd.');
    }
    try {
      const day = await getRosterDayForAll(date);
      return Response.json({ ok: true, data: day });
    } catch (e) {
      throw new ActivityError(503, String((e as Error)?.message || e));
    }
  } catch (e) {
    return activityErrorResponse(e);
  }
}
