import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import type { PortalUser } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** Require a signed-in Team Leader session. Returns the PortalUser, or
 *  an error Response when the caller may not run a lead reconcile. */
async function requireTeamLeader(): Promise<PortalUser | Response> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Only the Team Leader can run a lead reconcile.' }, { status: 403 });
  }
  return user;
}

/** POST /api/leads/reconcile — Team Leader only. Runs the lead
 *  reconcile (Apps Script `reconcileLeads` action): re-pairs every
 *  Supabase lead with its sheet row by fingerprint and repairs the
 *  Supabase copy (sheet_row + fields, missing inserts, orphan deletes).
 *  The sheet is never written. Returns the reconcile summary. */
export async function POST() {
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const user = userOrDenied;
  const session = await getServerSession(authOptions);
  const appsParams: Record<string, string> = { action: 'reconcileLeads', userEmail: user.email };
  const userName = session?.user?.name;
  if (userName) appsParams.userName = userName;
  const { status, json } = await callAppsScript(appsParams);
  return Response.json(json, { status });
}

/** GET is not supported — the reconcile is a POST-only action. */
export async function GET() {
  return Response.json({ ok: false, error: 'Method not allowed. Use POST.' }, { status: 405 });
}
