import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { fetchEmployeeById, getEmployeePerformance } from '@/lib/employee-performance';

export const dynamic = 'force-dynamic';

/** GET /api/employees/[id]/performance — real KPI + sales performance for
 *  one employee, for the public employee profile page.
 *
 *  VISIBILITY (enforced server-side in lib/employee-performance.ts —
 *  hiding in the UI is not security): the profile page itself is
 *  public, but KPI and sales figures are only returned to the Team
 *  Leader, reviewers, and the employee themselves. Anonymous visitors,
 *  viewers, and other advisors get `{ ok: true, visible: false }`.
 *  No new data is exposed: KPI comes from the existing getKpi()
 *  (sheet values as-is, filtered server-side to this employee's
 *  I-help ID row) and sales from the existing
 *  salesDashboardFromSupabase() (scoped server-side to the signed-in
 *  advisor's agent_email). This route is deliberately NOT in the
 *  middleware matcher: anonymous requests must get a JSON
 *  { visible: false } answer, not a redirect to /login (a redirect
 *  would break the public page's fetch).
 *
 *  The profile page now fetches this same logic server-side during
 *  its render (lib/employee-performance.ts); this route stays for API
 *  compatibility. Employee + viewer identity are fetched in parallel
 *  (they are independent), and KPI + sales run in parallel inside
 *  getEmployeePerformance. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase() || '';

  // Load the target employee first — the visibility decision needs
  // their email / employee ID / I-help ID. Employee + viewer identity
  // are independent, so fetch them in parallel.
  const [employeeRes, portalUser] = await Promise.all([
    fetchEmployeeById(id).catch(() => ({ employee: null, lastSyncedAt: '' })),
    email ? getPortalUser(email).catch(() => null) : Promise.resolve(null),
  ]);
  if (!employeeRes.employee) {
    return Response.json({ ok: false, error: `Employee not found: ${id}` }, { status: 404 });
  }

  const perf = await getEmployeePerformance(employeeRes.employee, portalUser);
  return Response.json(perf);
}
