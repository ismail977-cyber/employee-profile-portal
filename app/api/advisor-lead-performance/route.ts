import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, advisorLeadPerformanceFromSupabase } from '@/lib/leads-supabase';
import { serverTimingHeader } from '@/lib/server-timing';

export const dynamic = 'force-dynamic';

/** GET /api/advisor-lead-performance?advisor=<name>&dateFrom&dateTo —
 *  Individual advisor Lead Performance for the Lead Analytics
 *  drill-down (2026-12-19), mirroring Sales / Chat advisor views.
 *  Aggregates only (no student name/phone/email), so Viewer may read
 *  it like the team Lead Analytics table. Advisor role may request
 *  only their own name — enforced server-side in
 *  advisorLeadPerformanceFromSupabase (403 otherwise), so changing
 *  the URL cannot reveal another advisor's performance. */
export async function GET(req: Request) {
  const requestStartedAt = performance.now();
  const timings: Record<string, number> = {};
  const sessionStartedAt = performance.now();
  const session = await getServerSession(authOptions);
  timings.session = performance.now() - sessionStartedAt;
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) {
    return Response.json(
      { ok: false, error: 'Sign-in required.' },
      { status: 401, headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) } },
    );
  }
  if (!isSupabaseConfigured()) {
    return Response.json(
      { ok: false, error: 'Supabase is not configured.' },
      { status: 503, headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) } },
    );
  }
  const identityStartedAt = performance.now();
  const user = await getPortalUser(email);
  timings.identity = performance.now() - identityStartedAt;
  if (!user) {
    return Response.json(
      { ok: false, error: 'Unauthorized: sign-in required.' },
      { status: 401, headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) } },
    );
  }
  const url = new URL(req.url);
  const advisor = url.searchParams.get('advisor') || '';
  const dateFrom = url.searchParams.get('dateFrom') || '';
  const dateTo = url.searchParams.get('dateTo') || '';
  try {
    const dataStartedAt = performance.now();
    const result = await advisorLeadPerformanceFromSupabase(user, advisor, dateFrom, dateTo);
    timings.data = performance.now() - dataStartedAt;
    if (!result.ok) {
      return Response.json(result, {
        status: result.status || 400,
        headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) },
      });
    }
    return Response.json(result, {
      headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: String((err as Error)?.message || err) },
      {
        status: 500,
        headers: { 'Server-Timing': serverTimingHeader(requestStartedAt, timings) },
      },
    );
  }
}
