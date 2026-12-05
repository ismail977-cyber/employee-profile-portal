import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  ActivityAuthError,
  assertActivityAccess,
  requireActivityUser,
} from '@/lib/activity-auth';
import { todayDhaka } from '@/lib/leads-supabase';
import {
  getRosterDay,
  isValidDateStr,
  type RosterDay,
} from '@/lib/roster';

export const dynamic = 'force-dynamic';

/** GET /api/roster?date=yyyy-MM-dd — the SIGNED-IN user's own roster day.
 *  Advisor-scoped server-side to their own I-help ID (from the Employee
 *  Database via getPortalUser — never from the request). Team Leader, QA
 *  and advisors without an I-help ID have no roster row: they get a
 *  'no-roster' day, never invented data. Defaults to today (Asia/Dhaka). */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const url = new URL(request.url);
    const date = (url.searchParams.get('date') || todayDhaka()).trim();
    if (!isValidDateStr(date)) {
      throw new ActivityError(400, 'Invalid date: use yyyy-MM-dd.');
    }
    let day: RosterDay;
    if (!user.iHelpId) {
      day = { iHelpId: '', date, weekday: '', raw: '', status: 'no-roster', shift: null };
    } else {
      try {
        day = await getRosterDay(user.iHelpId, date);
      } catch (e) {
        throw new ActivityError(503, String((e as Error)?.message || e));
      }
    }
    return Response.json({ ok: true, data: day });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
