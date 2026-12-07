import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { callAppsScript } from '@/lib/appscript';
import { getPortalUser } from '@/lib/leads-supabase';
import { getKpi } from '@/lib/kpi';
import { salesDashboardFromSupabase } from '@/lib/sales-dashboard';
import type { Employee, KpiAdvisor, SalesAdvisorRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

function emailKey(v: string | null | undefined): string {
  return String(v || '').trim().toLowerCase();
}

/** GET /api/employees/[id]/performance — real KPI + sales performance for
 *  one employee, for the public employee profile page.
 *
 *  VISIBILITY (enforced HERE, server-side — hiding in the UI is not
 *  security): the profile page itself is public, but KPI and sales
 *  figures are only returned to the Team Leader, QA, and the employee
 *  themselves (session email / employee ID / I-help ID match the
 *  profile). Anonymous visitors, viewers, and other advisors get
 *  `{ ok: true, visible: false }` and the page keeps its placeholder.
 *  No new data is exposed: KPI comes from the existing getKpi()
 *  (sheet values as-is, filtered server-side to this employee's I-help
 *  ID row) and sales from the existing salesDashboardFromSupabase()
 *  (scoped server-side to the signed-in advisor's agent_email).
 *  This route is deliberately NOT in the middleware matcher: anonymous
 *  requests must get a JSON { visible: false } answer, not a redirect
 *  to /login (a redirect would break the public page's fetch).
 *
 *  Sales window: the current month (salesDashboardFromSupabase
 *  defaults dateFrom to the 1st, dateTo to today). KPI period comes
 *  from the sheet's B1 date (December 2026). */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase() || '';

  // Load the target employee first — the visibility decision needs
  // their email / employee ID / I-help ID.
  let employee: Employee | null = null;
  try {
    const { json } = await callAppsScript({ action: 'employee', id: params.id });
    const data = json as { ok?: boolean; data?: Employee };
    if (data?.ok && data.data) employee = data.data;
  } catch {
    employee = null;
  }
  if (!employee) {
    return Response.json({ ok: false, error: `Employee not found: ${params.id}` }, { status: 404 });
  }

  // ---- Visibility gate (server-side). ----
  let visible = false;
  let userRole: string | null = null;
  let portalUser: Awaited<ReturnType<typeof getPortalUser>> = null;
  if (email) {
    portalUser = await getPortalUser(email);
    const user = portalUser;
    if (user) {
      userRole = user.role;
      if (user.role === 'team-leader' || user.role === 'qa') {
        visible = true;
      } else if (user.role === 'advisor') {
        const selfByEmployeeId = !!user.employeeId && user.employeeId === employee.employeeId;
        const selfByEmail = emailKey(user.email) === emailKey(employee.email);
        const selfByIHelp = !!user.iHelpId && !!employee.iHelpId && user.iHelpId === employee.iHelpId;
        visible = selfByEmployeeId || selfByEmail || selfByIHelp;
      }
      // Viewers (and any other role) never see performance on profiles:
      // the KPI module blocks viewers entirely.
    }
  }
  if (!visible) {
    return Response.json({ ok: true, visible: false, role: userRole });
  }

  // ---- KPI (this employee's row, matched by I-help ID). ----
  let kpi: KpiAdvisor | null = null;
  let kpiPeriod: string | null = null;
  let kpiError: string | null = null;
  try {
    const data = await getKpi();
    kpiPeriod = data.period;
    kpi = employee.iHelpId ? data.advisors.find((a) => a.id === employee.iHelpId) || null : null;
  } catch (e) {
    kpiError = String((e as Error)?.message || e);
  }

  // ---- Sales (this employee's row, matched by agent_email). ----
  let sales: SalesAdvisorRow | null = null;
  let salesDateFrom = '';
  let salesDateTo = '';
  let salesTarget = 0;
  let salesTotalAdvisors = 0;
  let salesLastSyncedAt: string | null = null;
  let salesError: string | null = null;
  try {
    if (!portalUser) throw new Error('Unauthorized: sign-in required.');
    const data = await salesDashboardFromSupabase(portalUser, '', '');
    if (!data.ok) throw new Error(data.error || 'Sales data could not be loaded.');
    salesDateFrom = data.dateFrom;
    salesDateTo = data.dateTo;
    salesTarget = data.target;
    salesTotalAdvisors = data.totalAdvisors;
    salesLastSyncedAt = data.lastSyncedAt ?? null;
    sales =
      data.advisors.find((r) => emailKey(r.email) === emailKey(employee!.email)) ||
      (employee.iHelpId
        ? data.advisors.find((r) => r.iHelpId === employee!.iHelpId) || null
        : null);
  } catch (e) {
    salesError = String((e as Error)?.message || e);
  }

  return Response.json({
    ok: true,
    visible: true,
    role: userRole,
    kpi,
    kpiPeriod,
    kpiError,
    sales,
    salesDateFrom,
    salesDateTo,
    salesTarget,
    salesTotalAdvisors,
    salesLastSyncedAt,
    salesError,
  });
}
