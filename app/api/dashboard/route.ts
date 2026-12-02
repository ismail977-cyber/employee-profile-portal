import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, dashboardFromSupabase } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** GET /api/dashboard — Sales Analytics Dashboard data for Potential Lead
 *  Management. Reads from Supabase (portal switch, 2026-12-02). Requires
 *  a signed-in session; figures are scoped server-side to the signed-in
 *  advisor (Team Leader sees the whole team). dateFrom/dateTo (yyyy-MM-dd)
 *  select the chart window; the response compares it with the previous
 *  equal-length window. All figures are real data — no trend is ever
 *  fabricated. */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  const url = new URL(req.url);
  const dateFrom = url.searchParams.get('dateFrom') || '';
  const dateTo = url.searchParams.get('dateTo') || '';
  try {
    const result = await dashboardFromSupabase(user, dateFrom, dateTo);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
