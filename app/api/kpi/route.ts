import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { getKpi } from '@/lib/kpi';

export const dynamic = 'force-dynamic';

/** GET /api/kpi[?refresh=1] — KPI table for the period named in the
 *  sheet (B1 date), live from the
 *  "Digital Productivity Report" sheet (tab "KPI "). The role is
 *  re-derived server-side via the Apps Script `auth` action on every
 *  call. Team Leader / QA see all rows + team summary. Advisors see
 *  ONLY their own row (matched by I-help ID); when no row matches, the
 *  response carries advisors: [] and noKpiRow: true. Viewers get 403
 *  (analytics-only, same as /leads). `refresh=1` forces a fresh sheet
 *  read but is honored ONLY for the Team Leader. Read-only — no writes. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json(
      { ok: false, error: 'View-only access: viewers cannot view KPI Performance.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1' && user.role === 'team-leader';
  let data;
  try {
    data = await getKpi(refresh);
  } catch (e) {
    return Response.json({ ok: false, error: String((e as Error)?.message || e) }, { status: 503 });
  }
  if (user.role === 'advisor') {
    const mine = user.iHelpId ? data.advisors.filter((a) => a.id === user.iHelpId) : [];
    return Response.json({
      ok: true,
      data: { ...data, advisors: mine, counts: null, noKpiRow: mine.length === 0 },
    });
  }
  return Response.json({ ok: true, data });
}
