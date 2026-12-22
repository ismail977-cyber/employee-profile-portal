import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getExecutiveDashboard, getExecutiveLive } from '@/lib/executive-dashboard';

export const dynamic = 'force-dynamic';

/** GET /api/executive-dashboard[?month=YYYY-MM&mode=today|monthly]
 *  Executive Command Center payload, role-scoped server-side and
 *  cached 5 minutes in lib/executive-dashboard (egress guard).
 *  ?live=1 returns only the light live-status section (60s cache). */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const url = new URL(request.url);
  try {
    const result = url.searchParams.get('live') === '1'
      ? await getExecutiveLive(email)
      : await getExecutiveDashboard(
          email,
          url.searchParams.get('month') || '',
          url.searchParams.get('mode') || '',
        );
    return Response.json(result.body, { status: result.status });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      { status: 500 },
    );
  }
}
