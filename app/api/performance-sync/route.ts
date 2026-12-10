import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { getPortalUser } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** POST /api/performance-sync — Team Leader only. Triggers a manual
 *  Raw Data -> Supabase sync via the Apps Script `perfsync` action
 *  (see performance-sync.gs — the doGet case is live since V41).
 *  The scheduled 15-minute trigger covers normal freshness; this is
 *  the "Sync Now" escape hatch. */
export async function POST() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Only the Team Leader can trigger a performance sync.' }, { status: 403 });
  }
  const { status, json } = await callAppsScript({ action: 'perfSync' });
  return Response.json(json, { status });
}
