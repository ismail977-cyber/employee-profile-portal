import { ActivityError, activityErrorResponse } from '@/lib/activity';
import { requireActivityUser } from '@/lib/activity-auth';
import { requireNotificationsDb } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/** POST /api/notifications/[id]/read — mark one notification read.
 *  Only the recipient may do this (403 otherwise). */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const user = await requireActivityUser();
    const supabase = requireNotificationsDb();
    const email = user.email.trim().toLowerCase();
    const { data, error } = await supabase
      .from('portal_notifications')
      .select('id, recipient_email')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new ActivityError(404, 'Notification not found.');
    if (String(data.recipient_email || '').trim().toLowerCase() !== email) {
      throw new ActivityError(403, 'This notification is not yours.');
    }
    const { error: updateError } = await supabase
      .from('portal_notifications')
      .update({ is_read: true })
      .eq('id', id);
    if (updateError) throw new Error(updateError.message);
    return Response.json({ ok: true, data: { id, isRead: true } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
