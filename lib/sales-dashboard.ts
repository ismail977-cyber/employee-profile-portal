/**
 * Transaction-based Sales Performance Dashboard — server-side only.
 * Reads public.sales_transactions (the Raw Sales sheet mirror) via the
 * service_role client in lib/supabase.ts. Never imported by client
 * components; frontend calls only /api/sales-dashboard.
 *
 * BUSINESS LOGIC (from the 2026-12-07 sheet inspection — the sheet is the
 * source of truth, this file reproduces it):
 * - One row = one sale; Units = row count (Transaction IDs are unique).
 * - Target = ROUND(AVG(Top 3 units) * 0.7) — the sheet's formula
 *   (=IFERROR(ROUND(AVERAGE(LARGE(units,1..3))*0.7), 0)); Sheets ROUND
 *   is half-away-from-zero. Computed at READ TIME from the mirrored
 *   data, never stored, so it always matches the data in range.
 * - Safe Zone: units >= target; Red Zone: units < target. Units only,
 *   never amount. Exactly-at-target counts as Safe (>=).
 * - Every sale counts as a unit — Acquisition AND Others/renewals
 *   (user decision 2026-12-07).
 * - Total Advisors = the full roster (31). Advisors with no sales in
 *   range show 0 units / 0 revenue, Red Zone — they are NOT hidden.
 * - Advisor matching by agent_email, NEVER by display name (the sheet
 *   has spelling variants: 'Lebanon Bawn' vs DB 'Lebanon Bawm',
 *   'Md.Al-amin Hossain' vs 'Md.Al-Amin Hossain').
 *
 * ROLE SCOPING (TL decision 2026-12-10): EVERY signed-in role sees the
 * full-team report — the same figures the Team Leader sees. Advisors
 * used to be scoped server-side to their own agent_email; that scoping
 * was removed so advisors see the whole team's Transaction Sales
 * (revenue, units, daily series, breakdowns and the advisor table),
 * exactly like the Team Leader. The Target, the Top 3, and the
 * Safe/Red advisor counts were already team benchmarks for every role.
 */

import { getSupabase } from '@/lib/supabase';
import { canonicalSalesEmail } from '@/lib/sales-email-alias';
import { callAppsScript } from '@/lib/appscript';
import { getRosterMonth } from '@/lib/roster';
import {
  getPortalUser,
  normName_,
  todayDhaka,
  addDaysStr,
  type PortalUser,
} from '@/lib/leads-supabase';
import type {
  SalesAdvisorRow,
  SalesBreakdownRow,
  SalesDailyPoint,
  SalesDashboardResponse,
} from '@/lib/types';

export { getPortalUser };

interface SalesTxRow {
  transaction_id: string;
  sale_date: string;
  category: string | null;
  vertical: string | null;
  renew_type: string | null;
  agent_name: string | null;
  agent_email: string | null;
  price: number | string | null;
  synced_at: string | null;
}

const SALES_COLUMNS =
  'transaction_id,sale_date,category,vertical,renew_type,agent_name,agent_email,price,synced_at';

/** Round half-away-from-zero (Google Sheets ROUND) — for positive unit
 *  counts this is the same as Math.round, but spelled out so the intent
 *  is explicit and negative inputs stay correct. */
export function roundHalfAwayFromZero(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/** Target from an array of per-advisor unit counts. Mirrors the sheet:
 *  LARGE picks the 3 biggest values; fewer than 3 advisors -> 0
 *  (the sheet's IFERROR yields blank). */
export function targetFromUnits(units: number[]): number {
  if (units.length < 3) return 0;
  const sorted = units.slice().sort((a, b) => b - a);
  const top3 = sorted.slice(0, 3);
  const avg = (top3[0] + top3[1] + top3[2]) / 3;
  return roundHalfAwayFromZero(avg * 0.7);
}

/** Fetch ALL rows of a query, paging in 1,000-row pages (same pattern as
 *  lib/leads-supabase.ts). */
async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  let from = 0;
  for (;;) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error('Supabase read failed: ' + error.message);
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
    from += PAGE;
  }
  return out;
}

// Egress fix 2026-12-22 (Supabase quota): cache the month's sales
// rows server-side for 5 minutes (the page auto-refreshes every
// 5 min per viewer; rows only change on the 15-min sheet sync).
const SALES_ROWS_CACHE_TTL_MS = 300_000;
const salesRowsCache = new Map<string, { rows: SalesTxRow[]; expiresAt: number }>();
const salesRowsInFlight = new Map<string, Promise<SalesTxRow[]>>();

async function fetchSalesRows(dateFrom: string, dateTo: string): Promise<SalesTxRow[]> {
  const key = `${dateFrom}|${dateTo}`;
  const cached = salesRowsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  if (cached) salesRowsCache.delete(key);
  const existing = salesRowsInFlight.get(key);
  if (existing) return existing;

  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const pending = fetchAll<SalesTxRow>(async (from, to) => {
    const { data, error } = await sb
      .from('sales_transactions')
      .select(SALES_COLUMNS)
      .gte('sale_date', dateFrom)
      .lte('sale_date', dateTo)
      .range(from, to);
    return { data: data as SalesTxRow[] | null, error: error as { message: string } | null };
  }).then((rows) => {
    if (salesRowsCache.size >= 8) salesRowsCache.delete(salesRowsCache.keys().next().value!);
    salesRowsCache.set(key, { rows, expiresAt: Date.now() + SALES_ROWS_CACHE_TTL_MS });
    return rows;
  }).finally(() => {
    if (salesRowsInFlight.get(key) === pending) salesRowsInFlight.delete(key);
  });

  salesRowsInFlight.set(key, pending);
  return pending;
}

async function fetchLastSyncedAt(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb
    .from('sales_transactions')
    .select('synced_at')
    .order('synced_at', { ascending: false })
    .limit(1);
  if (error) return null;
  const row = (data || [])[0] as { synced_at?: string | null } | undefined;
  return row?.synced_at || null;
}

interface EmployeeRow {
  employeeId?: string;
  employeeName?: string;
  email?: string;
  designation?: string;
  iHelpId?: string;
}

/** All employees from the Employee Database sheet (Apps Script
 *  `employees` action). Used to join roster advisors to their email. */
async function fetchEmployees(): Promise<EmployeeRow[]> {
  const { json } = await callAppsScript({ action: 'employees', pageSize: '200' });
  const data = json as { ok?: boolean; data?: EmployeeRow[]; error?: string };
  if (!data || !data.ok) throw new Error('Employees could not be loaded: ' + (data?.error || 'unexpected response'));
  return (data.data || []) as EmployeeRow[];
}

function emailKey(v: string | null | undefined): string {
  return canonicalSalesEmail(v);
}

export async function salesDashboardFromSupabase(
  user: PortalUser,
  dateFromIn: string,
  dateToIn: string,
): Promise<SalesDashboardResponse> {
  const today = todayDhaka();
  const dateFrom = dateFromIn || today.slice(0, 8) + '01';
  const dateTo = dateToIn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return { ok: false, error: 'Invalid dateFrom/dateTo: use yyyy-MM-dd' } as unknown as SalesDashboardResponse;
  }
  if (dateFrom > dateTo) {
    return { ok: false, error: 'dateFrom is after dateTo' } as unknown as SalesDashboardResponse;
  }
  const rangeDays =
    Math.round((Date.parse(dateTo + 'T00:00:00Z') - Date.parse(dateFrom + 'T00:00:00Z')) / 86400000) + 1;
  if (rangeDays > 31) {
    return { ok: false, error: 'Date range too long: max 31 days' } as unknown as SalesDashboardResponse;
  }

  // These four reads are independent — run them in parallel. They used
  // to run sequentially (tx rows -> last synced -> roster -> employees),
  // which added an Apps Script round trip per step to every dashboard
  // load. Failures keep their old fallbacks: roster/employees failure
  // -> empty lists, last-synced failure -> null; only a tx-rows failure
  // aborts, with the same "not synced yet" message as before.
  // The roster month is the month of the range end (the team as it
  // stands for that month).
  const endYear = +dateTo.slice(0, 4);
  const endMonth = +dateTo.slice(5, 7);
  const [txRes, syncedRes, rosterRes, employeesRes] = await Promise.allSettled([
    fetchSalesRows(dateFrom, dateTo),
    fetchLastSyncedAt(),
    getRosterMonth(endYear, endMonth),
    fetchEmployees(),
  ]);
  if (txRes.status === 'rejected') {
    const msg = String((txRes.reason as Error)?.message || txRes.reason);
    // Table not created / not synced yet — say so plainly instead of a
    // generic 500. The lead view keeps working; only this view is down.
    if (msg.includes('sales_transactions') || msg.includes('PGRST') || msg.includes('relation')) {
      return { ok: false, error: 'Sales data is not synced yet. Ask the Team Leader to run the initial Supabase sync.' } as unknown as SalesDashboardResponse;
    }
    throw txRes.reason;
  }
  const txRows = txRes.value;
  const lastSyncedAt = syncedRes.status === 'fulfilled' ? syncedRes.value : null;

  // ---- Build the advisor universe: the roster month of the range end
  // (the team as it stands for that month), joined to Employee Database
  // emails. Advisors with no sales stay in the list at 0.
  let rosterAdvisors: { iHelpId: string; name: string; designation: string }[] = [];
  if (rosterRes.status === 'fulfilled') {
    const grid = rosterRes.value;
    rosterAdvisors = (grid.advisors || []).map((a) => ({
      iHelpId: a.iHelpId || '',
      name: a.name || '',
      designation: a.designation || '',
    }));
  }

  let employees: EmployeeRow[] = [];
  if (employeesRes.status === 'fulfilled') {
    employees = employeesRes.value;
  }
  const byIHelp = new Map<string, EmployeeRow>();
  const byEmail = new Map<string, EmployeeRow>();
  const byName = new Map<string, EmployeeRow>();
  employees.forEach((e) => {
    if (e.iHelpId) byIHelp.set(String(e.iHelpId).trim(), e);
    if (e.email) byEmail.set(emailKey(e.email), e);
    if (e.employeeName) byName.set(normName_(e.employeeName), e);
  });

  // Aggregate sales by agent_email (lowercased).
  interface Agg { units: number; revenue: number; name: string }
  const aggByEmail = new Map<string, Agg>();
  txRows.forEach((r) => {
    const key = emailKey(r.agent_email);
    if (!key) return;
    const cur = aggByEmail.get(key) || { units: 0, revenue: 0, name: r.agent_name || '' };
    cur.units += 1;
    cur.revenue += Number(r.price) || 0;
    if (!cur.name && r.agent_name) cur.name = r.agent_name;
    aggByEmail.set(key, cur);
  });

  // Advisor rows: roster advisors first (in roster order), then any
  // sales agent not on the roster (flagged, so nothing is silently lost).
  const rows: SalesAdvisorRow[] = [];
  const seenEmails = new Set<string>();
  rosterAdvisors.forEach((ra) => {
    const emp = (ra.iHelpId && byIHelp.get(String(ra.iHelpId).trim())) || byName.get(normName_(ra.name));
    const email = emailKey(emp?.email);
    const name = emp?.employeeName || ra.name;
    const designation = emp?.designation || ra.designation || '';
    if (email) seenEmails.add(email);
    const agg = email ? aggByEmail.get(email) : undefined;
    rows.push({
      iHelpId: ra.iHelpId || emp?.iHelpId || '',
      name,
      email,
      designation,
      units: agg?.units || 0,
      revenue: agg?.revenue || 0,
      target: 0, // filled below, after the team target is computed
      zone: 'red',
      rank: 0,
    });
  });
  // Fallback when the roster file is missing for the month: build the list
  // from whoever actually sold (plus the employees join for names).
  if (rosterAdvisors.length === 0) {
    aggByEmail.forEach((agg, email) => {
      const emp = byEmail.get(email);
      rows.push({
        iHelpId: emp?.iHelpId || '',
        name: emp?.employeeName || agg.name || email,
        email,
        designation: emp?.designation || '',
        units: agg.units,
        revenue: agg.revenue,
        target: 0,
        zone: 'red',
        rank: 0,
        notInRoster: true,
      });
    });
  } else {
    aggByEmail.forEach((agg, email) => {
      if (seenEmails.has(email)) return;
      const emp = byEmail.get(email);
      rows.push({
        iHelpId: emp?.iHelpId || '',
        name: emp?.employeeName || agg.name || email,
        email,
        designation: emp?.designation || '',
        units: agg.units,
        revenue: agg.revenue,
        target: 0,
        zone: 'red',
        rank: 0,
        notInRoster: true,
      });
    });
  }

  // ---- Team target (full-team data, every role — see header note). ----
  const teamTarget = targetFromUnits(rows.map((r) => r.units));
  const teamTop3 = rows
    .slice()
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, 3)
    .map((r) => ({ name: r.name, units: r.units, revenue: r.revenue }));
  const top3Average =
    teamTop3.length === 3 ? (teamTop3[0].units + teamTop3[1].units + teamTop3[2].units) / 3 : 0;

  rows.forEach((r) => {
    r.target = teamTarget;
    r.zone = r.units >= teamTarget ? 'safe' : 'red';
  });
  const ranked = rows.slice().sort((a, b) => b.revenue - a.revenue || b.units - a.units);
  ranked.forEach((r, i) => {
    r.rank = i + 1;
  });

  const safeAdvisors = rows.filter((r) => r.zone === 'safe').length;
  const redAdvisors = rows.length - safeAdvisors;
  const totalAdvisors = rows.length;

  // ---- Team figures: revenue / units / series / breakdowns. ----
  // Every signed-in role sees the full team (TL decision 2026-12-10);
  // advisors are no longer scoped to their own agent_email.
  const scopedRows = txRows;

  let totalRevenue = 0;
  scopedRows.forEach((r) => {
    totalRevenue += Number(r.price) || 0;
  });
  const totalUnits = scopedRows.length;
  const avgSaleValue = totalUnits > 0 ? Math.round((totalRevenue / totalUnits) * 100) / 100 : 0;

  // Daily series (0-filled across the range).
  const days: string[] = [];
  let cur = dateFrom;
  while (cur <= dateTo) {
    days.push(cur);
    cur = addDaysStr(cur, 1);
  }
  const seriesMap = new Map<string, SalesDailyPoint>();
  days.forEach((d) => seriesMap.set(d, { date: d, revenue: 0, units: 0 }));
  scopedRows.forEach((r) => {
    const p = seriesMap.get(r.sale_date);
    if (!p) return;
    p.units += 1;
    p.revenue += Number(r.price) || 0;
  });
  const series = days.map((d) => seriesMap.get(d) as SalesDailyPoint);

  function breakdown(key: 'category' | 'vertical'): SalesBreakdownRow[] {
    const map = new Map<string, { units: number; revenue: number }>();
    scopedRows.forEach((r) => {
      const label = String(r[key] ?? '').trim() || '(blank)';
      const cur2 = map.get(label) || { units: 0, revenue: 0 };
      cur2.units += 1;
      cur2.revenue += Number(r.price) || 0;
      map.set(label, cur2);
    });
    const out: SalesBreakdownRow[] = Array.from(map.entries()).map(([label, v]) => ({
      label,
      units: v.units,
      revenue: v.revenue,
      sharePct: totalRevenue > 0 ? Math.round((v.revenue / totalRevenue) * 1000) / 10 : 0,
    }));
    out.sort((a, b) => b.revenue - a.revenue);
    return out;
  }

  // Advisor table: the full team for every signed-in role (TL decision 2026-12-10).
  const tableRows = ranked;

  return {
    ok: true,
    role: user.role,
    dateFrom,
    dateTo,
    rangeDays,
    totalRevenue,
    totalUnits,
    target: teamTarget,
    top3Average: Math.round(top3Average * 100) / 100,
    totalAdvisors,
    safeAdvisors,
    redAdvisors,
    avgSaleValue,
    top3: teamTop3,
    advisors: tableRows,
    series,
    byCategory: breakdown('category'),
    byVertical: breakdown('vertical'),
    lastSyncedAt,
  };
}
