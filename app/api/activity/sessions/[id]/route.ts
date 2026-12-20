import { isSupabaseConfigured } from '@/lib/supabase';
import {
  ActivityAuthError,
  assertActivityAccess,
  canManageActivity,
  requireActivityUser,
} from '@/lib/activity-auth';
import { ActivityError, activityErrorResponse, deleteActivitySession } from '@/lib/activity';

export const dynamic = 'force-dynamic';

/** DELETE /api/activity/sessions/[id] {reason} — the Team Leader deletes
 *  one activity session (e.g. an activity an advisor started by mistake).
 *  QA and advisors get 403. The session disappears from every report,
 *  summary and export; pending correction requests for it are auto-rejected
 *  and the deletion is written to the audit log. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    assertActivityAccess(user);
    if (!canManageActivity(user)) {
      throw new ActivityAuthError(403, 'Only the Team Leader can delete an activity.');
    }
    if (!isSupabaseConfigured()) {
      return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
    }
    const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
    if (!body || typeof body.reason !== 'string') {
      throw new ActivityError(400, 'A reason is required to delete an activity.');
    }
    const deleted = await deleteActivitySession(user, id, body.reason);
    return Response.json({ ok: true, data: deleted });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
