import { isSupabaseConfigured } from '@/lib/supabase';
import {
  assertActivityAccess,
  requireActivityUser,
  requireAdvisorIdentity,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, createManualSession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** POST /api/activity/manual {activityId, startTime, endTime} — record a
 *  completed activity the advisor forgot to time. Advisor only. Times
 *  are ISO instants; the server validates the range, the 12h cap and
 *  overlaps, and computes the duration — no client duration is trusted. */
export async function POST(request: Request) {
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    const { employeeId, advisorName } = requireAdvisorIdentity(user);
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as {
      activityId?: unknown;
      startTime?: unknown;
      endTime?: unknown;
    } | null;
    if (
      !body ||
      typeof body.activityId !== 'string' ||
      !body.activityId ||
      typeof body.startTime !== 'string' ||
      !body.startTime ||
      typeof body.endTime !== 'string' ||
      !body.endTime
    ) {
      throw new ActivityError(400, 'Activity, start time and end time are all required.');
    }
    const session = await createManualSession(user, employeeId, advisorName, {
      activityId: body.activityId,
      startTime: body.startTime,
      endTime: body.endTime,
    });
    return Response.json({ ok: true, data: session });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
