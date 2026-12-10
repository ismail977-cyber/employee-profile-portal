import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, salesDashboardFromSupabase } from '@/lib/sales-dashboard';

export const dynamic = 'force-dynamic';

/** GET /api/sales-dashboard — transaction-based Sales Performance data
 *  (Raw Sales sheet mirrored to Supabase public.sales_transactions).
 *  Requires a signed-in session. Target / Top 3 / Safe-Red counts are
 *  computed from full-team data for every role (the target is a team
 *  benchmark); revenue, units, series, breakdowns and the advisor table
 *  show the full team for every signed-in role (TL decision 2026-12-10:
 *  advisors see the same report as the Team Leader). dateFrom/dateTo
 *  (yyyy-MM-dd) select the
 *  window (max 31 days); the target recomputes per range, exactly like
 *  the sheet's filtered target. All figures are real data. */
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
    const result = await salesDashboardFromSupabase(user, dateFrom, dateTo);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
