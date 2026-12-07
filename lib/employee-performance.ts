// Employee profile Performance Overview — SERVER ONLY.
// Shared logic for the profile page and the
// /api/employees/[id]/performance route: visibility gating + parallel
// KPI/sales fetch for ONE employee.
//
// WHY THIS EXISTS: the profile page used to fetch the employee, then
// fetch performance client-side after mount, and the route ran
// employee -> auth -> KPI -> sales (Supabase + rosterMonth + employees)
// SEQUENTIALLY — six Apps Script round trips, each ~0.5-2s even on
// cache hits. Moving the fetch to the server render and parallelising
// cuts it to two parallel stages, so the section renders with the page.
//
// CACHING NOTE: no new cache system is added here. The Apps Script
// side already caches the slow reads for 60s (kpi_v1, employees_v1,
// roster grid v3 — see employee-profile-api.gs), and the bottleneck
// was the sequential waterfall, not cache misses. KPI/sales data is
// per-viewer gated, so it is never cached across users on this side.

import { getPortalUser, type PortalUser } from '@/lib/leads-supabase';
import { getKpi } from '@/lib/kpi';
import { salesDashboardFromSupabase } from '@/lib/sales-dashboard';
import { callAppsScript } from '@/lib/appscript';
import { isReviewerRole } from '@/lib/roles';
import type {
  Employee,
  EmployeePerformanceResponse,
  KpiAdvisor,
  SalesAdvisorRow,
} from '@/lib/types';

function emailKey(v: string | null | undefined): string {
  return String(v || '').trim().toLowerCase();
}

/** Load one employee record (Apps Script `employee` action) + the
 *  "Last synced" timestamp the action returns. Returns null employee
 *  when the employee does not exist; throws only when Apps Script
 *  cannot be reached at all. */
export async function fetchEmployeeById(
  id: string,
): Promise<{ employee: Employee | null; lastSyncedAt: string }> {
  const { json } = await callAppsScript({ action: 'employee', id });
  const data = json as { ok?: boolean; data?: Employee; lastSyncedAt?: string };
  return {
    employee: data?.ok && data.data ? data.data : null,
    lastSyncedAt: typeof data?.lastSyncedAt === 'string' ? data.lastSyncedAt : '',
  };
}

/** Visibility gate (server-side — hiding in the UI is not security).
 *  TL/reviewers (QA, trainers, Assistant Manager) see every profile;
 *  an advisor sees only their own profile (session email / employee ID
 *  / I-help ID match); everyone else (anonymous, viewers, other
 *  advisors) sees nothing. */
export function performanceVisibleFor(employee: Employee, portalUser: PortalUser | null): boolean {
  if (!portalUser) return false;
  if (portalUser.role === 'team-leader' || isReviewerRole(portalUser.role)) return true;
  if (portalUser.role === 'advisor') {
    return (
      (!!portalUser.employeeId && portalUser.employeeId === employee.employeeId) ||
      emailKey(portalUser.email) === emailKey(employee.email) ||
      (!!portalUser.iHelpId && !!employee.iHelpId && portalUser.iHelpId === employee.iHelpId)
    );
  }
  return false;
}

/** KPI + sales for one employee, in the shape of
 *  EmployeePerformanceResponse. KPI and sales are fetched IN PARALLEL
 *  (Promise.allSettled) — they are independent. Each source failing
 *  leaves a per-block error instead of killing the other block.
 *  When the viewer may not see performance, returns
 *  `{ visible: false }` WITHOUT calling the KPI or sales sources, so
 *  anonymous profile views cost no extra Apps Script/Supabase calls.
 *  Sales window: the current month (salesDashboardFromSupabase
 *  defaults dateFrom to the 1st, dateTo to today). KPI period comes
 *  from the sheet's B1 date. */
export async function getEmployeePerformance(
  employee: Employee,
  portalUser: PortalUser | null,
): Promise<EmployeePerformanceResponse> {
  const user = portalUser;
  if (!user || !performanceVisibleFor(employee, user)) {
    return { ok: true, visible: false, role: user?.role ?? null };
  }

  const [kpiRes, salesRes] = await Promise.allSettled([
    getKpi(),
    salesDashboardFromSupabase(user, '', ''),
  ]);

  let kpi: KpiAdvisor | null = null;
  let kpiPeriod: string | null = null;
  let kpiError: string | null = null;
  if (kpiRes.status === 'fulfilled') {
    kpiPeriod = kpiRes.value.period;
    kpi = employee.iHelpId ? kpiRes.value.advisors.find((a) => a.id === employee.iHelpId) || null : null;
  } else {
    kpiError = String((kpiRes.reason as Error)?.message || kpiRes.reason);
  }

  let sales: SalesAdvisorRow | null = null;
  let salesDateFrom = '';
  let salesDateTo = '';
  let salesTarget = 0;
  let salesTotalAdvisors = 0;
  let salesLastSyncedAt: string | null = null;
  let salesError: string | null = null;
  if (salesRes.status === 'fulfilled') {
    const data = salesRes.value;
    if (!data.ok) {
      salesError = data.error || 'Sales data could not be loaded.';
    } else {
      salesDateFrom = data.dateFrom;
      salesDateTo = data.dateTo;
      salesTarget = data.target;
      salesTotalAdvisors = data.totalAdvisors;
      salesLastSyncedAt = data.lastSyncedAt ?? null;
      sales =
        data.advisors.find((r) => emailKey(r.email) === emailKey(employee.email)) ||
        (employee.iHelpId ? data.advisors.find((r) => r.iHelpId === employee.iHelpId) || null : null);
    }
  } else {
    salesError = String((salesRes.reason as Error)?.message || salesRes.reason);
  }

  return {
    ok: true,
    visible: true,
    role: user.role,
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
  };
}
