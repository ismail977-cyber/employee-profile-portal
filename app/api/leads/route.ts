import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, listLeadsFromSupabase } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** GET /api/leads?page=&pageSize=&search=&advisor=&status=&channel=&course=&callingStatus=&overdue=1&due=1&sort=newest|oldest&dateFrom=yyyy-MM-dd&dateTo=yyyy-MM-dd
 *  Reads from Supabase (portal switch, 2026-12-02). Requires a signed-in
 *  advisor/Team Leader session. The role is re-derived server-side via
 *  the Apps Script `auth` action on every call and scopes the leads
 *  (advisors see only their own leads). */
export async function GET(request: Request) {
  const requestStarted = performance.now();
  let authDuration = 0;
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  authDuration = performance.now() - requestStarted;
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') return Response.json({ ok: false, error: 'View-only access: viewers cannot view individual leads.' }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const q: Record<string, string> = {};
  for (const key of ['refresh', 'page', 'pageSize', 'search', 'advisor', 'status', 'channel', 'course', 'callingStatus', 'overdue', 'due', 'sort', 'unassigned', 'dateFrom', 'dateTo']) {
    const v = searchParams.get(key);
    if (v) q[key] = v;
  }
  try {
    const dataStarted = performance.now();
    const result = await listLeadsFromSupabase(user, q);
    const dataDuration = performance.now() - dataStarted;
    const totalDuration = performance.now() - requestStarted;
    return Response.json(result, {
      headers: {
        'Server-Timing': `auth;dur=${authDuration.toFixed(1)}, data;dur=${dataDuration.toFixed(1)}, total;dur=${totalDuration.toFixed(1)}`,
      },
    });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
