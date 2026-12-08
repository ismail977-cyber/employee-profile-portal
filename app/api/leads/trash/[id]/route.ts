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
    return Response.json({ ok: false, error: 'Only the Team Leader can delete trashed leads.' }, { status: 403 });
  }
  return user;
}

/** DELETE /api/leads/trash/[id] — Team Leader only. Permanently deletes
 *  one trashed lead (id is LEAD-<row>) via the Apps Script
 *  `deleteTrashedLead` action: the sheet row is deleted and the portal
 *  mirror renumbered. The lead's fingerprint rides along so the action
 *  can prove the row still holds that lead. An id that is not trashed
 *  returns 404 — a live lead can never be deleted through this route. */
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const user = userOrDenied;
  const id = String(params.id || '').trim();
  if (!/^LEAD-\d+$/.test(id)) {
    return Response.json({ ok: false, error: 'Invalid lead id: ' + id }, { status: 400 });
  }
  let lead;
  try {
    const trashed = await listTrashedLeadsFromSupabase(user);
    lead = (trashed.data || []).find((l) => l.leadId === id);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
  if (!lead) {
    return Response.json(
      { ok: false, error: 'This lead is not in the Not Interested trash bin — it may already be permanently deleted.' },
      { status: 404 },
    );
  }
  const session = await getServerSession(authOptions);
  const appsParams: Record<string, string> = {
    action: 'deleteTrashedLead',
    id,
    userEmail: user.email,
    expectedPhoneDigits: lead.phoneDigits || '',
    expectedUserName: lead.userName || '',
    expectedSubmittedDate: lead.submittedDate || '',
  };
  const userName = session?.user?.name;
  if (userName) appsParams.userName = userName;
  const { status, json } = await callAppsScript(appsParams);
  return Response.json(json, { status });
}
