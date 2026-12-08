import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, listTrashedLeadsFromSupabase } from '@/lib/leads-supabase';
import type { PortalUser } from '@/lib/leads-supabase';

export const dynamic = 'force-dynamic';

/** Require a signed-in Team Leader session. Returns the PortalUser, or
 *  an error Response when the caller may not use the trash bin. */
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
    return Response.json({ ok: false, error: 'Only the Team Leader can see the Not Interested Leads trash bin.' }, { status: 403 });
  }
  return user;
}

/** GET /api/leads/trash — Team Leader only. Lists the trashed (both-NI)
 *  leads from the main public.leads table, newest removed first.
 *  Advisors, reviewers, and viewers never see this data: the route
 *  rejects every non-TL caller. */
export async function GET() {
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  try {
    const result = await listTrashedLeadsFromSupabase(userOrDenied);
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

/** DELETE /api/leads/trash — Team Leader only. Permanently deletes ALL
 *  trashed leads via the Apps Script `deleteAllTrashedLeads` action:
 *  the sheet rows are deleted bottom-up and the portal mirror is
 *  renumbered. Returns how many were removed. */
export async function DELETE() {
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const user = userOrDenied;
  const session = await getServerSession(authOptions);
  const appsParams: Record<string, string> = { action: 'deleteAllTrashedLeads', userEmail: user.email };
  const userName = session?.user?.name;
  if (userName) appsParams.userName = userName;
  const { status, json } = await callAppsScript(appsParams);
  return Response.json(json, { status });
}
