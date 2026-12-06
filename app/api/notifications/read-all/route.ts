import { activityErrorResponse } from '@/lib/activity';
import { requireActivityUser } from '@/lib/activity-auth';
import { requireNotificationsDb } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/notifications/read-all — mark all of the signed-in user's
 *  unread notifications read. Viewers have none, so this is a no-op
 *  for them. */
export async function POST() {
  try {
    const user = await requireActivityUser();
    if (user.role === 'viewer') {
      return Response.json({ ok: true, data: { updated: 0 } });
    }
    const supabase = requireNotificationsDb();
    const email = user.email.trim().toLowerCase();
    const { data, error } = await supabase
      .from('portal_notifications')
      .update({ is_read: true })
      .eq('recipient_email', email)
      .eq('is_read', false)
      .select('id');
    if (error) throw new Error(error.message);
    return Response.json({ ok: true, data: { updated: (data ?? []).length } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
