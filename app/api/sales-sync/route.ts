import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { getPortalUser } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** POST /api/sales-sync — Team Leader only. Triggers a manual Raw Sales
 *  -> Supabase sync via the Apps Script `salessync` action (see
 *  sales-sync.gs — the doGet case must be added when that file is
 *  deployed). Until then this returns the Apps Script error, which the
 *  dashboard shows honestly. The scheduled 15-minute trigger covers
 *  normal freshness; this is the "Sync Now" escape hatch. */
export async function POST() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Only the Team Leader can trigger a sync.' }, { status: 403 });
  }
  const { status, json } = await callAppsScript({ action: 'salesSync' });
  return Response.json(json, { status });
}
