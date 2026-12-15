import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/chat-channels?from&to[&agent&department]
 *  Channel Analytics + Daily Reports data (chat_channel_detail RPC).
 *  Viewers blocked; role re-derived server-side. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json({ ok: false, error: 'Viewers cannot view Chat Performance.' }, { status: 403 });
  }
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  const supabase = getSupabase()!;
  const [detail, options] = await Promise.all([
    supabase.rpc('chat_channel_detail', {
      p_from: from, p_to: to,
      p_agent: url.searchParams.get('agent') || null,
      p_department: url.searchParams.get('department') || null,
    }),
    supabase.rpc('chat_filter_options'),
  ]);
  if (detail.error) {
    return Response.json({ ok: false, error: detail.error.message }, { status: 500 });
  }
  return Response.json({
    ok: true,
    data: { ...detail.data, options: options.data ?? null },
  });
}
