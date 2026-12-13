import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, leadStatsFromSupabase } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** GET /api/leadstats?search=&advisor=&status=&channel=&course=&callingStatus=&overdue=1&due=1&unassigned=1&dateFrom=yyyy-MM-dd&dateTo=yyyy-MM-dd
 *  Dashboard counts for Potential Lead Management. Reads from Supabase
 *  (portal switch, 2026-12-02). Requires a signed-in session; counts are
 *  scoped server-side to the signed-in advisor (Team Leader sees the
 *  whole team). The counts follow the same table filters as /api/leads
 *  (advisor search, status, channel, unassigned, date range, …), so the
 *  KPI cards always show the numbers for the currently filtered set. */
export async function GET(request: Request) {
  const requestStarted = performance.now();
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  const authDuration = performance.now() - requestStarted;
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot view individual leads.' }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const q: Record<string, string> = {};
  for (const key of ['refresh', 'search', 'advisor', 'status', 'channel', 'course', 'callingStatus', 'overdue', 'due', 'unassigned', 'dateFrom', 'dateTo']) {
    const v = searchParams.get(key);
    if (v) q[key] = v;
  }
  try {
    const dataStarted = performance.now();
    const result = await leadStatsFromSupabase(user, q);
    const dataDuration = performance.now() - dataStarted;
    const headers = {
      'Server-Timing': `auth;dur=${authDuration.toFixed(1)}, data;dur=${dataDuration.toFixed(1)}, total;dur=${(performance.now() - requestStarted).toFixed(1)}`,
    };
    if (!result.ok) return Response.json(result, { status: 400, headers });
    return Response.json(result, { headers });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
