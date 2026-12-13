import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import {
  createEmployee,
  listEmployees,
  validateEmployeeInput,
  type EmployeeInput,
} from '@/lib/employees-db';

export const dynamic = 'force-dynamic';

/** GET /api/employees?page=&pageSize=&search=&designation=&status=&team=&sort=
 *  Login-only. Reads Supabase public.employees — Employee Profile moved
 *  into the portal 2026-12-13 (the sheet is now only a backup). */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const page = Number(searchParams.get('page')) || 1;
  const pageSize = Number(searchParams.get('pageSize')) || 50;
  try {
    const { data, total, lastUpdatedAt } = await listEmployees({
      page,
      pageSize,
      sort: searchParams.get('sort') || undefined,
      search: searchParams.get('search') || undefined,
      designation: searchParams.get('designation') || undefined,
      status: searchParams.get('status') || undefined,
      team: searchParams.get('team') || undefined,
    });
    return Response.json({
      ok: true,
      data,
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      lastSyncedAt: lastUpdatedAt,
    });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : 'Could not load employees.' },
      { status: 500 },
    );
  }
}

/** POST /api/employees — create an employee profile. Team Leader only,
 *  re-derived server-side on every call (never trust the client role). */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false, error: 'Unauthorized: sign-in required.' }, { status: 401 });
  if (user.role !== 'team-leader') {
    return Response.json(
      { ok: false, error: 'Only the Team Leader can create employee profiles.' },
      { status: 403 },
    );
  }

  let body: Partial<EmployeeInput>;
  try {
    body = (await request.json()) as Partial<EmployeeInput>;
  } catch {
    return Response.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }
  const validated = validateEmployeeInput(body, true);
  if ('error' in validated) {
    return Response.json({ ok: false, error: validated.error }, { status: 400 });
  }
  const result = await createEmployee(validated.input);
  if ('error' in result) {
    return Response.json({ ok: false, error: result.error }, { status: 400 });
  }
  return Response.json({ ok: true, data: result.employee }, { status: 201 });
}
