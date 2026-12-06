import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { assertActivityAccess, requireActivityUser } from '@/lib/activity-auth';
import { getRosterMonth } from '@/lib/roster';

export const dynamic = 'force-dynamic';

/** GET /api/roster/month?year=2026&month=12[&refresh=1] — the whole
 *  roster tab for one month. Every signed-in team member (Team Leader,
 *  QA, advisor) reads the same full grid — the Team Roster page shows
 *  the complete team to everyone, matching the Live board decision
 *  (Ismail, 2026-12-05). Viewers are still blocked by
 *  assertActivityAccess (analytics-only). `refresh=1` forces a fresh
 *  sheet read bypassing the Apps Script cache, but is honored ONLY for
 *  the Team Leader (the Team Roster page's Sync Now button is TL-only);
 *  everyone else's flag is ignored. Defaults to the current month
 *  (Asia/Dhaka). */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const url = new URL(request.url);
    const now = new Date();
    const dhaka = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(now);
    const thisYear = +(dhaka.find((p) => p.type === 'year')?.value || '0');
    const thisMonth = +(dhaka.find((p) => p.type === 'month')?.value || '0');
    const year = +(url.searchParams.get('year') || thisYear);
    const month = +(url.searchParams.get('month') || thisMonth);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new ActivityError(400, 'Invalid year/month.');
    }
    // Sync Now is Team Leader only — any other role's refresh flag is
    // ignored, so a crafted request cannot bypass the cache for others.
    const refresh = url.searchParams.get('refresh') === '1' && user.role === 'team-leader';
    let grid;
    try {
      grid = await getRosterMonth(year, month, refresh);
    } catch (e) {
      throw new ActivityError(503, String((e as Error)?.message || e));
    }
    return Response.json({ ok: true, data: grid });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
