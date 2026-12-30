import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser, invalidateLeadRowsCache } from '@/lib/leads-supabase';
import { deleteTrashedLeadInSupabase, reassignTrashedLead } from '@/lib/leads-write';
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
 *  one trashed lead (id is LEAD-<n>) from Supabase (full Supabase
 *  migration Phase 2, 2026-12-13; the sheet is no longer written and
 *  lead numbers never renumber). An id that is not trashed is refused —
 *  a live lead can never be deleted through this route. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const routeParams = await params;
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const id = String(routeParams.id || '').trim();
  if (!/^LEAD-\d+$/.test(id)) {
    return Response.json({ ok: false, error: 'Invalid lead id: ' + id }, { status: 400 });
  }
  const session = await getServerSession(authOptions);
  try {
    const result = await deleteTrashedLeadInSupabase(userOrDenied, session?.user?.name || '', id);
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

/** PATCH /api/leads/trash/[id] — Team Leader only. Reassigns one
 *  trashed lead back to an advisor: { advisorEmail }. The lead leaves
 *  the trash bin as Pending / Not Called under that advisor with
 *  renewed validity (see reassignTrashedLead). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const routeParams = await params;
  const userOrDenied = await requireTeamLeader();
  if (userOrDenied instanceof Response) return userOrDenied;
  const id = String(routeParams.id || '').trim();
  if (!/^LEAD-\d+$/.test(id)) {
    return Response.json({ ok: false, error: 'Invalid lead id: ' + id }, { status: 400 });
  }
  let body: { advisorEmail?: string } = {};
  try { body = await request.json(); } catch { /* handled below */ }
  const advisorEmail = String(body.advisorEmail || '').trim().toLowerCase();
  if (!advisorEmail) {
    return Response.json({ ok: false, error: 'Select an advisor to assign this lead to.' }, { status: 400 });
  }
  const session = await getServerSession(authOptions);
  try {
    const result = await reassignTrashedLead(userOrDenied, session?.user?.name || '', id, advisorEmail);
    if (result.ok) invalidateLeadRowsCache();
    return Response.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
