import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, advisorStatsFromSupabase } from '@/lib/leads-supabase';
import { serverTimingHeader } from '@/lib/server-timing';

export const dynamic = 'force-dynamic';

/** GET /api/advisor-stats — per-advisor lead totals and rates (Phase 4).
 *  Reads from Supabase (portal switch, 2026-12-02). Requires a signed-in
 *  session; scoping is server-side: the Team Leader sees every advisor,
 *  an advisor sees only their own row. */
export async function GET() {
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
  try {
    const dataStartedAt = performance.now();
    const result = await advisorStatsFromSupabase(user);
    timings.data = performance.now() - dataStartedAt;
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
