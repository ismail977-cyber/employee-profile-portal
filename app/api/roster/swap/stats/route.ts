import { ActivityError, activityErrorResponse } from '@/lib/activity';
import {
  assertActivityAccess,
  canViewTeamActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { getSwapStats, requireSwapDb } from '@/lib/swap-db';

export const dynamic = 'force-dynamic';

/** GET /api/roster/swap/stats — Team Leader / reviewers only. Advisors get a
 *  403 here; their counts come from the list endpoint. */
export async function GET() {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!canViewTeamActivity(user)) {
      throw new ActivityError(403, 'Only the Team Leader and reviewers can view swap statistics.');
    }
    const supabase = requireSwapDb();
    const stats = await getSwapStats(supabase);
    return Response.json({ ok: true, data: stats });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
