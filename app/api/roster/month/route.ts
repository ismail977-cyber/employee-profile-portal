import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  ActivityAuthError,
  assertActivityAccess,
  canViewTeamActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { getRosterMonth } from '@/lib/roster';

export const dynamic = 'force-dynamic';

/** GET /api/roster/month?year=2026&month=12 — the whole roster tab for
 *  one month. Team Leader + QA get the full grid; advisors get ONLY
 *  their own row (filtered server-side by their I-help ID). An advisor
 *  without an I-help ID gets an empty grid. Defaults to the current
 *  month (Asia/Dhaka). */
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
    let grid;
    try {
      grid = await getRosterMonth(year, month);
    } catch (e) {
      throw new ActivityError(503, String((e as Error)?.message || e));
    }
    if (!canViewTeamActivity(user)) {
      // Advisor: only their own row, matched by I-help ID. No I-help ID
      // (or no matching row) -> an empty grid, never anyone else's data.
      grid = {
        ...grid,
        advisors: user.iHelpId
          ? grid.advisors.filter((a) => String(a.iHelpId) === user.iHelpId)
          : [],
      };
    }
    return Response.json({ ok: true, data: grid });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
