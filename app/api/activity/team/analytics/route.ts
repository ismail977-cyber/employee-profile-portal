import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, getTeamAnalytics, todayDhakaIso } from '@/lib/activity';
import { addDaysIso, isValidDhakaDate } from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

const MAX_RANGE_DAYS = 31;

/** GET /api/activity/team/analytics?from=&to= — team analytics for a
 *  Dhaka date range (max 31 days, completed sessions only). Team
 *  Leader, QA and advisors. Defaults to the last 7 days. */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const today = todayDhakaIso();
    const from = searchParams.get('from') || addDaysIso(today, -6);
    const to = searchParams.get('to') || today;
    if (!isValidDhakaDate(from) || !isValidDhakaDate(to)) {
      throw new ActivityError(400, 'Invalid date format. Use yyyy-MM-dd.');
    }
    if (from > to) throw new ActivityError(400, 'From date is after To date.');
    const dayCount =
      Math.round(
        (new Date(to + 'T00:00:00Z').getTime() - new Date(from + 'T00:00:00Z').getTime()) / 86400000,
      ) + 1;
    if (dayCount > MAX_RANGE_DAYS) {
      throw new ActivityError(400, 'Date range cannot exceed 31 days.');
    }
    const data = await getTeamAnalytics(from, to);
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
