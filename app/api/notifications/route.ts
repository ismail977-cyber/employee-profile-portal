import { activityErrorResponse } from '@/lib/activity';
import { requireActivityUser } from '@/lib/activity-auth';
import { requireNotificationsDb } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  request_code: string | null;
  is_read: boolean | null;
  created_at: string;
}

/** GET /api/notifications?limit&unreadOnly — the signed-in user's own
 *  notifications, newest first, with unreadCount. Viewers get an empty
 *  list (they never receive notifications). */
export async function GET(request: Request) {
  try {
    const user = await requireActivityUser();
    if (user.role === 'viewer') {
      return Response.json({ ok: true, data: { notifications: [], unreadCount: 0 } });
    }
    const url = new URL(request.url);
    const limitRaw = parseInt(url.searchParams.get('limit') || '20', 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 20;
    const unreadOnly = url.searchParams.get('unreadOnly') === '1';
    const supabase = requireNotificationsDb();
    const email = user.email.trim().toLowerCase();

    let query = supabase
      .from('portal_notifications')
      .select('id, type, title, message, link, request_code, is_read, created_at')
      .eq('recipient_email', email);
    if (unreadOnly) query = query.eq('is_read', false);
    const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);
    if (error) throw new Error(error.message);

    const { count: unreadCount, error: countError } = await supabase
      .from('portal_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_email', email)
      .eq('is_read', false);
    if (countError) throw new Error(countError.message);

    const notifications = ((data ?? []) as NotificationRow[]).map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      message: row.message,
      link: row.link || '',
      requestCode: row.request_code || '',
      isRead: Boolean(row.is_read),
      createdAt: row.created_at,
    }));
    return Response.json({ ok: true, data: { notifications, unreadCount: unreadCount ?? 0 } });
  } catch (e) {
    return activityErrorResponse(e);
  }
}
