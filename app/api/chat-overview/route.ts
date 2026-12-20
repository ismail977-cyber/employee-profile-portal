import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { maybeSyncChat } from '@/lib/chat-source-sync';
import {
  getChatOverview,
  getChatFilterOptions,
  previousPeriod,
} from '@/lib/chat-analytics';

export const dynamic = 'force-dynamic';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/chat-overview?from=YYYY-MM-DD&to=YYYY-MM-DD
 *    [&agent=&department=&channel=&subChannel=]
 *  Chat Performance Analytics (raw_data mirror in Supabase).
 *  Role re-derived server-side. Team Leader / reviewers / advisors
 *  may view (team overview, spec section 13); viewers blocked.
 *  Returns current period + previous equivalent period KPIs for
 *  comparison + filter options + last sync state. Read-only. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  void maybeSyncChat();
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json(
      { ok: false, error: 'View-only access: viewers cannot view Chat Performance.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const from = url.searchParams.get('from') || '';
  const to = url.searchParams.get('to') || '';
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return Response.json({ ok: false, error: 'Valid from/to dates are required.' }, { status: 400 });
  }
  const filters = {
    from,
    to,
    agent: url.searchParams.get('agent') || null,
    department: url.searchParams.get('department') || null,
    channel: url.searchParams.get('channel') || null,
    subChannel: url.searchParams.get('subChannel') || null,
  };
  try {
    const prev = previousPeriod(from, to);
    const [current, previous, options] = await Promise.all([
      getChatOverview(filters),
      getChatOverview({ ...filters, from: prev.from, to: prev.to }),
      getChatFilterOptions(),
    ]);
    return Response.json({
      ok: true,
      data: { current, previousKpis: previous.kpis, previousPeriod: prev, options },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
