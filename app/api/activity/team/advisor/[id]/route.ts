import { isSupabaseConfigured } from '@/lib/supabase';
import { assertActivityAccess, requireActivityUser, requireAdvisorIdentity } from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, getAdvisorDetail, todayDhakaIso } from '@/lib/activity';
import { isValidDhakaDate } from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

const MAX_RANGE_DAYS = 31;

/** GET /api/activity/team/advisor/[id]?from=&to= — one advisor's
 *  sessions and summary for a Dhaka date range (max 31 days). Team
 *  Leader and QA may view any advisor; advisors may view ONLY their
 *  own id (an advisor reading another advisor's history is forbidden).
 *  Defaults to today. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    // Advisors may only read their own history — never a colleague's.
    if (user.role === 'advisor') {
      const { employeeId } = requireAdvisorIdentity(user);
      if (employeeId !== decodeURIComponent(id)) {
        throw new ActivityError(403, 'You can only view your own activity history.');
      }
    }
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const today = todayDhakaIso();
    const from = searchParams.get('from') || today;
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
    const data = await getAdvisorDetail(decodeURIComponent(id), from, to);
    return Response.json({ ok: true, data });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
