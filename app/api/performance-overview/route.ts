import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { isReviewerRole } from '@/lib/roles';
import { getPerformanceOverview } from '@/lib/performance';

export const dynamic = 'force-dynamic';

/** GET /api/performance-overview[?month=YYYY-MM&advisor=<I-help ID>] —
 *  Performance Overview data from Supabase public.performance_daily
 *  (the Raw Data tab mirror). The role is re-derived server-side via
 *  the Apps Script `auth` action on every call. Team Leader /
 *  reviewers see the team summary by default, or one advisor's rows
 *  with ?advisor=<I-help ID>. Advisors see ONLY their own rows
 *  (matched by I-help ID, derived server-side — a request for another
 *  advisor's ID returns 403); when no row matches, the response
 *  carries rows: [] and noRow: true. Viewers get 403 (analytics-only,
 *  same as /kpi). Read-only — no writes. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role === 'viewer') {
    return Response.json(
      { ok: false, error: 'View-only access: viewers cannot view Performance Overview.' },
      { status: 403 },
    );
  }
  const url = new URL(request.url);
  const month = url.searchParams.get('month') || '';
  const advisorParam = (url.searchParams.get('advisor') || '').trim();
  if (user.role === 'advisor') {
    if (advisorParam && advisorParam !== user.iHelpId) {
      return Response.json(
        { ok: false, error: 'Advisors can only view their own performance.' },
        { status: 403 },
      );
    }
  }
  const isTeamViewer = user.role === 'team-leader' || isReviewerRole(user.role);
  // Advisors always resolve to their own I-help ID ('' when none —
  // the lib then returns no rows). TL/reviewers: an ?advisor= param
  // selects one advisor, otherwise the team scope (null).
  const advisorId = user.role === 'advisor' ? user.iHelpId : isTeamViewer ? advisorParam || null : null;
  try {
    const data = await getPerformanceOverview(user, month, advisorId);
    return Response.json({ ok: true, data });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
