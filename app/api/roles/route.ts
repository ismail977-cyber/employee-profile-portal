import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isSupabaseConfigured } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import type { PortalUser } from '@/lib/leads-supabase';
import { assignRole, listRolePeople, removeRoleAssignment } from '@/lib/portal-roles';

export const dynamic = 'force-dynamic';

/** Role management is Admin-only (internal role 'team-leader' = full
 *  access). The role is re-derived server-side on every request. */
async function requireAdmin(): Promise<PortalUser | Response> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Only an Admin can manage roles.' }, { status: 403 });
  }
  return user;
}

/** GET /api/roles — employees + assigned roles, for the Role
 *  Management page. Admin only. */
export async function GET() {
  const userOrDenied = await requireAdmin();
  if (userOrDenied instanceof Response) return userOrDenied;
  try {
    const people = await listRolePeople();
    return Response.json({ ok: true, data: people, actorEmail: userOrDenied.email });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

/** POST /api/roles — assign or change a role { email, role, name? }. */
export async function POST(request: Request) {
  const userOrDenied = await requireAdmin();
  if (userOrDenied instanceof Response) return userOrDenied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email : '';
  const role = typeof body.role === 'string' ? body.role : '';
  const name = typeof body.name === 'string' ? body.name : '';
  try {
    const error = await assignRole(userOrDenied.email, email, role, name);
    if (error) return Response.json({ ok: false, error }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}

/** DELETE /api/roles — remove an assignment { email } (back to the
 *  default rules). */
export async function DELETE(request: Request) {
  const userOrDenied = await requireAdmin();
  if (userOrDenied instanceof Response) return userOrDenied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const email = typeof body.email === 'string' ? body.email : '';
  try {
    const error = await removeRoleAssignment(userOrDenied.email, email);
    if (error) return Response.json({ ok: false, error }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ ok: false, error: String((err as Error)?.message || err) }, { status: 500 });
  }
}
