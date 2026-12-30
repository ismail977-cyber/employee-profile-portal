import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, invalidateLeadRowsCache, listTrashedLeadsFromSupabase } from '@/lib/leads-supabase';
import { deleteAllTrashedLeadsInSupabase } from '@/lib/leads-write';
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
    // Active advisors for the per-row Assign dropdown (same pattern as
    // /api/feedback). TL-only route, so names/emails stay TL-side.
    let advisors: { name: string; email: string }[] = [];
    const sb = getSupabase();
    if (sb) {
      const { data: emps } = await sb.from('employees')
        .select('employee_name,email,employment_status').order('employee_name');
      advisors = (emps || [])
        .filter((e) => String(e.employment_status || '').toLowerCase() !== 'inactive' && e.email)
        .map((e) => ({ name: e.employee_name, email: String(e.email).toLowerCase() }));
    }
    return Response.json({ ...result, advisors });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

/** DELETE /api/leads/trash — Team Leader only. Permanently deletes ALL
 *  trashed leads from Supabase (full Supabase migration Phase 2,
 *  2026-12-13; the sheet is no longer written and lead numbers never
 *  renumber). Returns how many were removed. */
export async function DELETE() {
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const session = await getServerSession(authOptions);
  try {
    const result = await deleteAllTrashedLeadsInSupabase(userOrDenied, session?.user?.name || '');
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result);
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
