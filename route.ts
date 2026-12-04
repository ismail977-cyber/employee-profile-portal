import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, listMySessions, todayDhakaIso } from '@/lib/activity';
import { addDaysIso, isValidDhakaDate } from '@/lib/activity-format';

export const dynamic = 'force-dynamic';

/** GET /api/activity/history?page=&pageSize=&from=&to=&activityId=&search=
 *  — the caller's own sessions, server-side paginated, newest first.
 *  Advisor only. Defaults to the last 30 Dhaka days. */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const { searchParams } = new URL(request.url);
    const today = todayDhakaIso();
    const from = searchParams.get('from') || addDaysIso(today, -29);
    const to = searchParams.get('to') || today;
    if (!isValidDhakaDate(from) || !isValidDhakaDate(to)) {
      throw new ActivityError(400, 'Invalid date format. Use yyyy-MM-dd.');
    }
    if (from > to) throw new ActivityError(400, 'From date is after To date.');
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 10));
    const data = await listMySessions(employeeId, {
      from,
      to,
      activityId: searchParams.get('activityId') || undefined,
      search: searchParams.get('search') || undefined,
      page,
      pageSize,
    });
    return Response.json({ ok: true, data: data.sessions, pagination: data.pagination });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
