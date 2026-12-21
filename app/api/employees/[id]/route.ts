import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import {
  deleteEmployee,
  getEmployeeById,
  updateEmployee,
  validateEmployeeInput,
  type EmployeeInput,
} from '@/lib/employees-db';

export const dynamic = 'force-dynamic';

/** GET /api/employees/TE225 — login-only, reads Supabase. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  try {
    const employee = await getEmployeeById(id);
    if (!employee) {
      return Response.json({ ok: false, error: `Employee not found: ${id}` }, { status: 404 });
    }
    return Response.json({ ok: true, data: employee });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not load employee.' },
      { status: 500 },
    );
  }
}

/** PUT /api/employees/TE225 — update a profile. Team Leader only,
 *  re-derived server-side. The Employee ID itself cannot change. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json(
      { ok: false, error: 'Only the Team Leader can edit employee profiles.' },
      { status: 403 },
    );
  }

  let body: Partial<EmployeeInput>;
  try {
    body = (await request.json()) as Partial<EmployeeInput>;
  } catch {
    return Response.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }
  const validated = validateEmployeeInput({ ...body, employeeId: id }, false);
  if ('error' in validated) {
    return Response.json({ ok: false, error: validated.error }, { status: 400 });
  }
  const result = await updateEmployee(id, validated.input);
  if ('error' in result) {
    return Response.json({ ok: false, error: result.error }, { status: 400 });
  }
  return Response.json({ ok: true, data: result.employee });
}

/** DELETE /api/employees/TE225 — remove profile (resigned advisor).
 *  Team Leader only, re-derived server-side. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user || user.role !== 'team-leader') {
    return Response.json(
      { ok: false, error: 'Only the Team Leader can remove employee profiles.' },
      { status: 403 },
    );
  }
  const employee = await getEmployeeById(id);
  if (!employee) {
    return Response.json({ ok: false, error: `Employee not found: ${id}` }, { status: 404 });
  }
  if (employee.email && employee.email.trim().toLowerCase() === email) {
    return Response.json({ ok: false, error: 'You cannot remove your own profile.' }, { status: 400 });
  }
  const result = await deleteEmployee(id);
  if ('error' in result) {
    return Response.json({ ok: false, error: result.error }, { status: 400 });
  }
  return Response.json({ ok: true });
}
