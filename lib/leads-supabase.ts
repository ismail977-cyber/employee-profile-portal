/**
 * Lead reads from Supabase (portal switch, 2026-12-02).
 * Server-side only — uses the service_role client from lib/supabase.ts.
 * Replaces the Apps Script `leads` / `leadstats` / `dashboard` /
 * `advisorStats` / `lead` / `leadHistory` actions for READS. Writes
 * (updateLead / submitLead) still go through Apps Script, which mirrors
 * them to Supabase — so the Sheet stays the live record for writes.
 *
 * Every function here reproduces the Apps Script logic exactly:
 * - Lead identity stays LEAD-<sheet_row> (sheet_row is stable in
 *   Supabase — deletes never renumber other rows).
 * - submitted_at is stored as Dhaka wall-clock expressed as +00 (the
 *   bulk import convention), so the UTC components of the stored value
 *   ARE the Dhaka local time — never convert from UTC.
 * - Deadline / expiry: next_follow_up_expiry when set, else submission
 *   date + 4 calendar days (submission day is Day 1, Day 5 is the
 *   deadline; Overdue from Day 6). Same rules as rowToLead_ in the
 *   Apps Script.
 * - Status normalisation: blank or the literal word "Status" -> "Not
 *   Set"; blank calling status -> "Not Set".
 * - Role scoping is re-derived per request via the Apps Script `auth`
 *   action (single-row lookup, fast) — the JWT role is never trusted
 *   for scoping, exactly like the Apps Script endpoints.
 * - Unassigned = blank advisor name, or a name matching nobody in the
 *   Supabase `employees` directory. The SQL performance functions use the
 *   normalized-name indexes added by migration 004.
 */

import { getSupabase } from '@/lib/supabase';
import { callAppsScript } from '@/lib/appscript';
import { isReviewerRole } from '@/lib/roles';
import { portalUserCache } from '@/lib/portal-user-cache';
import type { PortalRole } from '@/lib/auth';
import type {
  Lead,
  LeadHistoryEntry,
  LeadStats,
  AdvisorCounts,
  AdvisorStatRow,
  AdvisorStatsResponse,
  AdvisorLeadPerformanceResponse,
  DashboardPeriod,
  DashboardDayPoint,
  DashboardResponse,
} from '@/lib/types';

// ---------- Supabase row shapes ----------

export interface SupabaseLeadRow {
  sheet_row: number;
  submitted_at: string | null;
  advisor_name: string | null;
  course_name: string | null;
  user_name: string | null;
  phone_number: string | null;
  phone_digits: string | null;
  channel: string | null;
  lead_status: string | null;
  calling_status: string | null;
  remarks: string | null;
  follow_up_note: string | null;
  next_follow_up_expiry: string | null;
  /** Last mirror update (true instant, ISO). Set by the mirror PATCH on
   *  every save. Not selected by the list/stats/dashboard queries, so
   *  it is null there — only the trash fetch selects it. */
  updated_at: string | null;
}

export interface SupabaseHistoryRow {
  changed_at: string | null;
  lead_code: string | null;
  sheet_row: number | null;
  updated_by_email: string | null;
  updated_by_name: string | null;
  role: string | null;
  old_lead_status: string | null;
  new_lead_status: string | null;
  old_calling_status: string | null;
  new_calling_status: string | null;
  old_remarks: string | null;
  new_remarks: string | null;
  old_follow_up_note: string | null;
  new_follow_up_note: string | null;
  new_expiry_date: string | null;
}

// ---------- Auth / user ----------

export interface PortalUser {
  email: string;
  role: PortalRole;
  advisorName: string;
  employeeId: string;
  /** I-help ID from the Employee Database (column L) — the roster key.
   *  '' for Team Leader / reviewers / viewers and advisors without one. */
  iHelpId: string;
}

/** Re-derive the signed-in user's role from the Apps Script `auth` action
 *  (the Employee Database sheet is the allowlist). Returns null when the
 *  email is not authorized. */
const PORTAL_ROLE_NAMES = ['team-leader', 'advisor', 'viewer', 'qa', 'trainer', 'assistant-manager'];

export async function getPortalUser(email: string): Promise<PortalUser | null> {
  const key = email.trim().toLowerCase();
  const user = await portalUserCache.get(key, () => lookupPortalUser(email));
  return user && { ...user };
}

async function lookupPortalUser(email: string): Promise<PortalUser | null> {
  const { json } = await callAppsScript({ action: 'auth', email });
  const auth = json as { ok?: boolean; role?: string; advisorName?: string; employeeId?: string; iHelpId?: string };
  if (auth && auth.ok && auth.role && PORTAL_ROLE_NAMES.includes(auth.role)) {
    return { email, role: auth.role as PortalUser['role'], advisorName: auth.advisorName || '', employeeId: auth.employeeId || '', iHelpId: auth.iHelpId || '' };
  }
  // Fallback (2026-12-16): if the Apps Script auth lookup is
  // unreachable, resolve the same role rules directly from Supabase
  // (portal_roles assignment, else active employee -> advisor, else
  // company account -> viewer) so the portal keeps working.
  try {
    const sb = getSupabase();
    if (!sb) return null;
    const lower = email.trim().toLowerCase();
    const [roleRes, empRes] = await Promise.all([
      sb.from('portal_roles').select('role,display_name').eq('email', lower).maybeSingle(),
      sb.from('employees')
        .select('employee_id,employee_name,i_help_id,employment_status')
        .ilike('email', lower)
        .maybeSingle(),
    ]);
    const assigned = String(roleRes.data?.role || '');
    const emp = empRes.data as {
      employee_id?: string; employee_name?: string;
      i_help_id?: string; employment_status?: string;
    } | null;
    const inactive = String(emp?.employment_status || '').trim().toLowerCase() === 'inactive';
    let role = '';
    if (PORTAL_ROLE_NAMES.includes(assigned)) role = assigned;
    else if (emp && !inactive) role = 'advisor';
    else if (lower.endsWith('@10minuteschool.com')) role = 'viewer';
    if (!role) return null;
    return {
      email,
      role: role as PortalUser['role'],
      advisorName: emp?.employee_name || String(roleRes.data?.display_name || ''),
      employeeId: emp?.employee_id || '',
      iHelpId: emp?.i_help_id || '',
    };
  } catch {
    return null;
  }
}

/** Legacy fallback name set for deployments where migration 004 has not
 *  been applied yet. The optimized path joins against Supabase employees. */
let employeeNamesCache: { names: string[]; expiresAt: number } | null = null;
let employeeNamesInFlight: Promise<string[]> | null = null;

export async function getEmployeeNameSet(): Promise<Set<string>> {
  if (employeeNamesCache && employeeNamesCache.expiresAt > Date.now()) {
    return new Set(employeeNamesCache.names);
  }
  if (!employeeNamesInFlight) {
    employeeNamesInFlight = callAppsScript({ action: 'employees', pageSize: '200' }).then(({ json }) => {
      const data = json as { ok?: boolean; data?: { employeeName?: string }[] };
      const names = (data.data || [])
        .map((employee) => normName_(employee.employeeName))
        .filter(Boolean);
      employeeNamesCache = { names, expiresAt: Date.now() + 60_000 };
      return names;
    }).finally(() => {
      employeeNamesInFlight = null;
    });
  }
  return new Set(await employeeNamesInFlight);
}

// ---------- Date / name helpers (Asia/Dhaka) ----------

const LEAD_CLOSED_STATUSES = ['Purchased', 'Not Interested'];

const dhakaDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dhakaDateTimeFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** Today's date (yyyy-MM-dd) in Asia/Dhaka. */
export function todayDhaka(): string {
  return dhakaDateFmt.format(new Date());
}

/** Add N calendar days to a yyyy-MM-dd string, return yyyy-MM-dd. */
export function addDaysStr(dateStr: string, days: number): string {
  const d = new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)));
  d.setUTCDate(d.getUTCDate() + days);
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

export function normName_(s: string | null | undefined): string {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeLeadStatus_(v: string | null | undefined): string {
  const s = String(v == null ? '' : v).trim();
  if (!s || s === 'Status') return 'Not Set';
  return s;
}

export function normalizeCallingStatus_(v: string | null | undefined): string {
  const s = String(v == null ? '' : v).trim();
  if (!s) return 'Not Set';
  return s;
}

/** The stored submitted_at is Dhaka wall-clock expressed as +00, so its
 *  UTC components ARE the Dhaka local time. Render them as an ISO string
 *  with the +06:00 offset, exactly like the Apps Script leadSubmittedIso_. */
function utcWallClockIso(stored: string): string {
  const d = new Date(stored);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 19) + '+06:00';
}

function utcDatePart(stored: string): string {
  const d = new Date(stored);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/** Render a true instant (e.g. a follow_up_history changed_at) as an ISO
 *  string in Asia/Dhaka wall-clock with +06:00 — the same shape the sheet
 *  history timestamps have. */
function dhakaIso(stored: string): string {
  const parts = dhakaDateTimeFmt.formatToParts(new Date(stored));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  let hour = get('hour');
  if (hour === '24') hour = '00'; // ICU midnight quirk with hour12:false
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}+06:00`;
}

// ---------- Row mapping (mirrors rowToLead_ in the Apps Script) ----------

export function toLead(r: SupabaseLeadRow): Lead {
  const submittedAt = r.submitted_at ? utcWallClockIso(r.submitted_at) : '';
  const submittedDate = r.submitted_at ? utcDatePart(r.submitted_at) : '';
  const status = normalizeLeadStatus_(r.lead_status);
  const callingStatus = normalizeCallingStatus_(r.calling_status);
  const storedExpiry = String(r.next_follow_up_expiry || '').trim();
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(storedExpiry)
    ? storedExpiry
    : submittedDate
      ? addDaysStr(submittedDate, 4)
      : '';
  const today = todayDhaka();
  // A closed lead (Purchased / Not Interested, or Purchased calling status)
  // never needs a follow-up again, so it is never Due Today either —
  // exactly like the Overdue rule below. Without this, a purchased lead
  // whose renewed expiry lands on today re-appears in the Due Today list.
  const isDueToday =
    Boolean(deadline) &&
    deadline === today &&
    LEAD_CLOSED_STATUSES.indexOf(status) === -1 &&
    callingStatus !== 'Purchased';
  let daysOverdue = 0;
  let isOverdue = false;
  if (deadline && deadline < today && LEAD_CLOSED_STATUSES.indexOf(status) === -1 && callingStatus !== 'Purchased') {
    isOverdue = true;
    daysOverdue = Math.floor(
      (Date.parse(today + 'T00:00:00Z') - Date.parse(deadline + 'T00:00:00Z')) / 86400000,
    );
  }
  return {
    leadId: 'LEAD-' + (r.sheet_row ?? 0),
    rowNumber: r.sheet_row ?? 0,
    submittedAt,
    submittedDate,
    advisorName: r.advisor_name ?? '',
    courseName: r.course_name ?? '',
    userName: r.user_name ?? '',
    phoneNumber: r.phone_number ?? '',
    phoneDigits: r.phone_digits ?? (r.phone_number ?? '').replace(/\D/g, ''),
    channel: r.channel ?? '',
    status,
    callingStatus,
    remarks: r.remarks ?? '',
    followUpNote: r.follow_up_note ?? '',
    deadline,
    nextFollowUpExpiry: deadline,
    // updated_at is a true instant (mirror PATCH); render it in Dhaka
    // wall-clock like the history timestamps. '' when not selected.
    updatedAt: r.updated_at ? dhakaIso(r.updated_at) : '',
    daysOverdue,
    isOverdue,
    isDueToday,
  };
}

/** A lead is in the Not Interested trash bin when BOTH statuses are Not
 *  Interested. The sheet row stays — the portal only hides it from the
 *  main views (see fetchScopedLeads). */
export function isTrashedLead_(lead: Lead): boolean {
  return lead.status === 'Not Interested' && lead.callingStatus === 'Not Interested';
}

/** Same check on a raw Supabase row (statuses normalized like toLead). */
function isTrashedRow_(r: SupabaseLeadRow): boolean {
  return (
    normalizeLeadStatus_(r.lead_status) === 'Not Interested' &&
    normalizeCallingStatus_(r.calling_status) === 'Not Interested'
  );
}

export function toHistoryEntry(r: SupabaseHistoryRow): LeadHistoryEntry {
  return {
    timestamp: r.changed_at ? dhakaIso(r.changed_at) : '',
    leadId: r.lead_code ?? '',
    rowNumber: r.sheet_row ?? 0,
    updatedByEmail: r.updated_by_email ?? '',
    updatedByName: r.updated_by_name ?? '',
    role: r.role ?? '',
    oldStatus: r.old_lead_status ?? '',
    newStatus: r.new_lead_status ?? '',
    oldCallingStatus: r.old_calling_status ?? '',
    newCallingStatus: r.new_calling_status ?? '',
    oldRemarks: r.old_remarks ?? '',
    newRemarks: r.new_remarks ?? '',
    oldFollowUpNote: r.old_follow_up_note ?? '',
    newFollowUpNote: r.new_follow_up_note ?? '',
    newExpiry: r.new_expiry_date ?? '',
  };
}

// ---------- Fetch helpers ----------

/** Fetch ALL rows of a query, paging in 1,000-row pages (PostgREST
 *  returns at most 1,000 rows per request by default). */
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

export const LEAD_COLUMNS =
  'sheet_row,submitted_at,advisor_name,course_name,user_name,phone_number,phone_digits,channel,lead_status,calling_status,remarks,follow_up_note,next_follow_up_expiry';
const STATS_COLUMNS =
  'submitted_at,advisor_name,course_name,channel,lead_status,calling_status,next_follow_up_expiry';
// Egress fix 2026-12-22: DASH used to be a 5-column subset of STATS,
// cached as its own full-table pull. Sharing the STATS column set
// means dashboard/advisor-stats/drill-down reuse one cached pull
// instead of fetching the whole leads table again.
const DASH_COLUMNS = STATS_COLUMNS;

// Egress fix 2026-12-22 (Supabase quota): 60s -> 5 min. Lead stats /
// dashboard numbers can be up to 5 minutes stale; the lead list
// itself is still invalidated on every portal lead write below.
const LEAD_ROWS_CACHE_TTL_MS = 300_000;
const leadRowsCache = new Map<string, { rows: SupabaseLeadRow[]; expiresAt: number }>();
const leadRowsInFlight = new Map<string, Promise<SupabaseLeadRow[]>>();
let leadRowsCacheGeneration = 0;

/** Invalidate cached reads after a portal lead write. By default only
 *  the full lead-list column sets are dropped (so the list a user is
 *  looking at refreshes right after their save); the stats/dashboard
 *  sets are left to expire on the 5-minute TTL — invalidating every
 *  set on every save was a top Supabase egress driver. Pass
 *  { all: true } for an explicit user refresh. */
export function invalidateLeadRowsCache(opts?: { all?: boolean }) {
  leadRowsCacheGeneration += 1;
  if (opts?.all) {
    leadRowsCache.clear();
    leadRowsInFlight.clear();
    return;
  }
  for (const key of Array.from(leadRowsCache.keys())) {
    if (key.startsWith(LEAD_COLUMNS)) leadRowsCache.delete(key);
  }
  for (const key of Array.from(leadRowsInFlight.keys())) {
    if (key.startsWith(LEAD_COLUMNS)) leadRowsInFlight.delete(key);
  }
}

async function fetchLeadRows(columns: string): Promise<SupabaseLeadRow[]> {
  const cached = leadRowsCache.get(columns);
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  if (cached) leadRowsCache.delete(columns);

  const existing = leadRowsInFlight.get(columns);
  if (existing) return existing;

  const generation = leadRowsCacheGeneration;
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');

  const pending = fetchAll<SupabaseLeadRow>(async (from, to) => {
    const { data, error } = await supabase.from('leads').select(columns).range(from, to);
    return { data: data as SupabaseLeadRow[] | null, error: error as { message: string } | null };
  }).then((rows) => {
    if (generation === leadRowsCacheGeneration) {
      if (leadRowsCache.size >= 8) leadRowsCache.delete(leadRowsCache.keys().next().value!);
      leadRowsCache.set(columns, { rows, expiresAt: Date.now() + LEAD_ROWS_CACHE_TTL_MS });
    }
    return rows;
  }).finally(() => {
    if (leadRowsInFlight.get(columns) === pending) leadRowsInFlight.delete(columns);
  });

  leadRowsInFlight.set(columns, pending);
  return pending;
}

/** All lead rows the user may see (Team Leader: all; advisor: only rows
 *  whose Advisor name matches their Employee Name, normalized).
 *  The Not Interested trash bin is a soft delete: by default both-NI
 *  leads are EXCLUDED (they live in /leads/trash instead); pass
 *  { trashed: true } to fetch ONLY the trashed leads. The exclusion
 *  applies on top of role scoping, for every role including the TL's
 *  main list — the trash bin is the only place that shows them. */
async function fetchScopedLeads(
  user: PortalUser,
  columns: string,
  opts?: { trashed?: boolean },
): Promise<SupabaseLeadRow[]> {
  const rows = await fetchLeadRows(columns);
  let scoped = rows;
  if (!(user.role === 'team-leader' || user.role === 'viewer' || isReviewerRole(user.role))) {
    const name = normName_(user.advisorName);
    scoped = rows.filter((r) => normName_(r.advisor_name) === name);
  }
  return opts?.trashed ? scoped.filter(isTrashedRow_) : scoped.filter((r) => !isTrashedRow_(r));
}

const TRASH_COLUMNS = LEAD_COLUMNS + ',updated_at';

/** Trashed (both-NI) leads, newest removed first. Callers enforce the
 *  role (Team Leader only); this only scopes rows like every other
 *  fetch (advisor: own rows). Sorted by the last save (updated_at) —
 *  the moment the lead was trashed. */
export async function listTrashedLeadsFromSupabase(user: PortalUser) {
  const rows = await fetchScopedLeads(user, TRASH_COLUMNS, { trashed: true });
  const leads = rows.map(toLead);
  leads.sort((a, b) => {
    const ta = a.updatedAt || '';
    const tb = b.updatedAt || '';
    if (ta !== tb) return tb < ta ? -1 : 1;
    return b.rowNumber - a.rowNumber;
  });
  return { ok: true, data: leads, lastSyncedAt: new Date().toISOString() };
}

function isUnassignedLead_(lead: Lead, nameSet: Set<string>): boolean {
  const n = normName_(lead.advisorName);
  return !n || !nameSet.has(n);
}

export function parseLeadId_(id: string): number {
  const m = String(id || '').trim().match(/^LEAD-(\d+)$/);
  if (!m) return 0;
  const row = parseInt(m[1], 10);
  return row >= 2 ? row : 0;
}

// ---------- Leads list (mirrors listLeads_) ----------

export interface LeadListQuery {
  refresh?: string;
  page?: string;
  pageSize?: string;
  search?: string;
  advisor?: string;
  status?: string;
  channel?: string;
  course?: string;
  callingStatus?: string;
  overdue?: string;
  due?: string;
  sort?: string;
  unassigned?: string;
  dateFrom?: string;
  dateTo?: string;
}

// ---------- Shared lead filters ----------

// The table filters, shared by the leads list AND the stats cards: both
// must see exactly the same filtered set, or the cards and the table
// disagree. Returns { ok:false, error } for the unassigned-permission and
// invalid-date cases (same errors listLeadsFromSupabase returned before).
async function applyLeadFilters_(
  user: PortalUser,
  list: Lead[],
  q: LeadListQuery,
): Promise<{ ok: true; list: Lead[] } | { ok: false; error: string }> {
  const search = String(q.search || '').trim().toLowerCase();
  const searchDigits = search.replace(/\D/g, '');
  if (search) {
    list = list.filter((x) => {
      if (x.advisorName.toLowerCase().indexOf(search) !== -1) return true;
      if (x.userName.toLowerCase().indexOf(search) !== -1) return true;
      if (x.courseName.toLowerCase().indexOf(search) !== -1) return true;
      if (x.phoneNumber.toLowerCase().indexOf(search) !== -1) return true;
      if (searchDigits && x.phoneDigits.indexOf(searchDigits) !== -1) return true;
      return false;
    });
  }
  if (q.advisor) list = list.filter((x) => x.advisorName === q.advisor);
  if (q.unassigned === '1') {
    if (user.role !== 'team-leader' && !isReviewerRole(user.role)) return { ok: false, error: 'Unauthorized: Team Leader only' };
    const nameSet = await getEmployeeNameSet();
    list = list.filter((x) => isUnassignedLead_(x, nameSet));
  }
  if (q.status) list = list.filter((x) => x.status === q.status);
  if (q.channel) list = list.filter((x) => x.channel === q.channel);
  if (q.course) list = list.filter((x) => x.courseName === q.course);
  if (q.callingStatus) list = list.filter((x) => x.callingStatus === q.callingStatus);
  if (q.overdue === '1') list = list.filter((x) => x.isOverdue);
  if (q.due === '1') list = list.filter((x) => x.isDueToday);
  const dateFrom = String(q.dateFrom || '').trim();
  const dateTo = String(q.dateTo || '').trim();
  if (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    return { ok: false, error: 'Invalid dateFrom: use yyyy-MM-dd' };
  }
  if (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return { ok: false, error: 'Invalid dateTo: use yyyy-MM-dd' };
  }
  if (dateFrom) list = list.filter((x) => x.submittedDate && x.submittedDate >= dateFrom);
  if (dateTo) list = list.filter((x) => x.submittedDate && x.submittedDate <= dateTo);
  return { ok: true, list };
}

function quotePostgrest(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function escapeIlikeLiteral(value: string): string {
  return value.replace(/[\\%_*]/g, (char) => `\\${char}`);
}

function isMissingLeadPerformanceRpc(error: { code?: string; message?: string }): boolean {
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /could not find the function|function .* does not exist/i.test(error.message || '')
  );
}

let leadPerformanceRpcUnavailableUntil = 0;
const LEAD_PERFORMANCE_RPC_RETRY_MS = 15_000;

async function listLeadsPageFromDatabase(
  user: PortalUser,
  q: LeadListQuery,
): Promise<Awaited<ReturnType<typeof listLeadsFromRows>> | null> {
  const dateFrom = String(q.dateFrom || '').trim();
  const dateTo = String(q.dateTo || '').trim();
  if (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    return { ok: false, error: 'Invalid dateFrom: use yyyy-MM-dd' };
  }
  if (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return { ok: false, error: 'Invalid dateTo: use yyyy-MM-dd' };
  }

  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');

  if (q.unassigned === '1' || q.overdue === '1' || q.due === '1') {
    if (Date.now() < leadPerformanceRpcUnavailableUntil) return null;
    const { data, error } = await supabase.rpc('lead_list_page', {
      p_role: user.role,
      p_advisor_name: user.advisorName,
      p_page: parseInt(q.page || '', 10) || 1,
      p_page_size: parseInt(q.pageSize || '', 10) || 50,
      p_search: q.search?.trim() || null,
      p_advisor: q.advisor || null,
      p_status: q.status || null,
      p_channel: q.channel || null,
      p_course: q.course || null,
      p_calling_status: q.callingStatus || null,
      p_overdue: q.overdue === '1',
      p_due: q.due === '1',
      p_unassigned: q.unassigned === '1',
      p_date_from: dateFrom || null,
      p_date_to: dateTo || null,
      p_sort_oldest: q.sort === 'oldest',
    });
    if (error) {
      if (isMissingLeadPerformanceRpc(error)) {
        leadPerformanceRpcUnavailableUntil = Date.now() + LEAD_PERFORMANCE_RPC_RETRY_MS;
        return null;
      }
      throw new Error(`Could not load leads: ${error.message}`);
    }
    const result = data as {
      ok: boolean;
      data?: SupabaseLeadRow[];
      pagination?: { page: number; pageSize: number; total: number; totalPages: number };
      lastSyncedAt?: string;
      error?: string;
    };
    if (!result.ok) return { ok: false, error: result.error || 'Could not load leads.' };
    return {
      ok: true,
      data: (result.data || []).map(toLead),
      pagination: result.pagination || { page: 1, pageSize: 50, total: 0, totalPages: 1 },
      lastSyncedAt: result.lastSyncedAt || new Date().toISOString(),
    };
  }

  const trashed = `or(lead_status.is.null,calling_status.is.null,not.and(lead_status.eq.${quotePostgrest('Not Interested')},calling_status.eq.${quotePostgrest('Not Interested')}))`;
  const search = String(q.search || '').trim();
  const compoundFilters = [trashed];
  if (q.status === 'Not Set') {
    compoundFilters.push('or(lead_status.is.null,lead_status.eq.,lead_status.eq."Status")');
  }
  if (q.callingStatus === 'Not Set') {
    compoundFilters.push('or(calling_status.is.null,calling_status.eq.)');
  }
  if (search) {
    const escaped = escapeIlikeLiteral(search);
    const terms = [
      `advisor_name.ilike.${quotePostgrest(`*${escaped}*`)}`,
      `user_name.ilike.${quotePostgrest(`*${escaped}*`)}`,
      `course_name.ilike.${quotePostgrest(`*${escaped}*`)}`,
      `phone_number.ilike.${quotePostgrest(`*${escaped}*`)}`,
    ];
    const digits = search.replace(/\D/g, '');
    if (digits) terms.push(`phone_digits.ilike.${quotePostgrest(`*${digits}*`)}`);
    compoundFilters.push(`or(${terms.join(',')})`);
  }

  const buildQuery = () => {
    let query = supabase.from('leads').select(LEAD_COLUMNS, { count: 'exact' });
    if (user.role !== 'team-leader' && user.role !== 'viewer' && !isReviewerRole(user.role)) {
      // The stored advisor name is imported from the same canonical employee
      // record used by sign-in; applying it in SQL keeps advisor reads scoped.
      query = query.eq('advisor_name', user.advisorName);
    }
    if (q.advisor) query = query.eq('advisor_name', q.advisor);
    if (q.status && q.status !== 'Not Set') query = query.eq('lead_status', q.status);
    if (q.callingStatus && q.callingStatus !== 'Not Set') query = query.eq('calling_status', q.callingStatus);
    if (q.channel) query = query.eq('channel', q.channel);
    if (q.course) query = query.eq('course_name', q.course);
    if (dateFrom) query = query.gte('submitted_at', `${dateFrom}T00:00:00`);
    if (dateTo) query = query.lt('submitted_at', `${addDaysStr(dateTo, 1)}T00:00:00`);
    return query.or(`and(${compoundFilters.join(',')})`);
  };

  const pageSize = Math.min(Math.max(parseInt(q.pageSize || '', 10) || 50, 1), 200);
  let page = Math.max(parseInt(q.page || '', 10) || 1, 1);
  const oldest = q.sort === 'oldest';
  let from = (page - 1) * pageSize;
  let { data, error, count } = await buildQuery()
    .order('submitted_at', { ascending: oldest, nullsFirst: oldest })
    .order('sheet_row', { ascending: oldest })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(`Could not load leads: ${error.message}`);

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) {
    page = totalPages;
    from = (page - 1) * pageSize;
    const lastPage = await buildQuery()
      .order('submitted_at', { ascending: oldest, nullsFirst: oldest })
      .order('sheet_row', { ascending: oldest })
      .range(from, from + pageSize - 1);
    if (lastPage.error) throw new Error(`Could not load leads: ${lastPage.error.message}`);
    data = lastPage.data;
  }
  return {
    ok: true,
    data: ((data || []) as SupabaseLeadRow[]).map(toLead),
    pagination: { page, pageSize, total, totalPages },
    lastSyncedAt: new Date().toISOString(),
  };
}

async function listLeadsFromRows(user: PortalUser, all: Lead[], q: LeadListQuery) {
  const filtered = await applyLeadFilters_(user, all, q);
  if (!filtered.ok) return filtered;
  const list = filtered.list;

  const sort = String(q.sort || 'newest');
  list.sort((a, b) => {
    const ta = a.submittedAt || '';
    const tb = b.submittedAt || '';
    if (sort === 'oldest') return ta < tb ? -1 : ta > tb ? 1 : a.rowNumber - b.rowNumber;
    return tb < ta ? -1 : tb > ta ? 1 : b.rowNumber - a.rowNumber;
  });

  const pageSize = Math.min(Math.max(parseInt(q.pageSize || '', 10) || 50, 1), 200);
  let page = Math.max(parseInt(q.page || '', 10) || 1, 1);
  const total = list.length;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  if (page > totalPages) page = totalPages;
  const items = list.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);
  return {
    ok: true,
    data: items,
    pagination: { page, pageSize, total, totalPages },
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function listLeadsFromSupabase(user: PortalUser, q: LeadListQuery) {
  if (q.refresh === '1') invalidateLeadRowsCache({ all: true });
  const databasePage = await listLeadsPageFromDatabase(user, q);
  if (databasePage) return databasePage;
  const rows = await fetchScopedLeads(user, LEAD_COLUMNS);
  return listLeadsFromRows(user, rows.map(toLead), q);
}

// ---------- Lead stats (mirrors leadStats_) ----------

async function leadStatsFromRows(
  user: PortalUser,
  all: Lead[],
  q: LeadListQuery = {},
): Promise<LeadStats | { ok: false; error: string }> {
  // Card numbers follow the active table filters (same logic as the list,
  // via applyLeadFilters_). The filter-control option lists below stay
  // unfiltered so the Advisor dropdown and the Submit form never lose
  // their options when a filter is active.
  const filtered = await applyLeadFilters_(user, all, q);
  if (!filtered.ok) return filtered;
  const leads = filtered.list;
  const total = leads.length;
  const counts = {
    purchased: 0, pending: 0, interested: 0, highlyInterested: 0,
    notInterested: 0, paymentPending: 0, busy: 0, notCalled: 0, firstCallDone: 0, secondCallDone: 0, notReachable: 0, overdue: 0, dueToday: 0,
  };
  leads.forEach((x) => {
    if (x.status === 'Purchased') counts.purchased++;
    else if (x.status === 'Pending') counts.pending++;
    else if (x.status === 'Interested') counts.interested++;
    else if (x.status === 'Highly Interested') counts.highlyInterested++;
    else if (x.status === 'Not Interested') counts.notInterested++;
    else if (x.status === 'Payment Pending') counts.paymentPending++;
    else if (x.status === 'Busy') counts.busy++;
    if (x.callingStatus === 'Not Called') counts.notCalled++;
    else if (x.callingStatus === '1st Call Done') counts.firstCallDone++;
    else if (x.callingStatus === '2nd Call Done') counts.secondCallDone++;
    else if (x.callingStatus === 'Not Reachable') counts.notReachable++;
    if (x.isOverdue) counts.overdue++;
    if (x.isDueToday) counts.dueToday++;
  });
  const conversionRate = total > 0 ? Math.round((counts.purchased / total) * 1000) / 10 : 0;
  const byChannel: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  const advisors: Record<string, boolean> = {};
  const courses: Record<string, boolean> = {};
  all.forEach((x) => {
    if (x.channel) byChannel[x.channel] = (byChannel[x.channel] || 0) + 1;
    byStatus[x.status] = (byStatus[x.status] || 0) + 1;
    if (x.advisorName) advisors[x.advisorName] = true;
    if (x.courseName) courses[x.courseName] = true;
  });
  let unassigned = 0;
  if (user.role === 'team-leader' || user.role === 'viewer' || isReviewerRole(user.role)) {
    const nameSet = await getEmployeeNameSet();
    all.forEach((x) => {
      if (isUnassignedLead_(x, nameSet)) unassigned++;
    });
  }
  return {
    ok: true, total, purchased: counts.purchased, pending: counts.pending,
    interested: counts.interested, highlyInterested: counts.highlyInterested,
    notInterested: counts.notInterested, paymentPending: counts.paymentPending,
    busy: counts.busy, notCalled: counts.notCalled, firstCallDone: counts.firstCallDone,
    secondCallDone: counts.secondCallDone, notReachable: counts.notReachable, overdue: counts.overdue,
    dueToday: counts.dueToday, unassigned, conversionRate,
    byChannel, byStatus,
    advisors: Object.keys(advisors).sort(), courses: Object.keys(courses).sort(),
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function leadStatsFromSupabase(
  user: PortalUser,
  q: LeadListQuery = {},
  /** false skips the 1st/2nd call and not-reachable counts, which need
   *  a read of the whole leads table. */
  includeCallCounts = true,
): Promise<LeadStats | { ok: false; error: string }> {
  if (q.refresh === '1') invalidateLeadRowsCache({ all: true });
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const dateFrom = String(q.dateFrom || '').trim();
  const dateTo = String(q.dateTo || '').trim();
  if (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    return { ok: false, error: 'Invalid dateFrom: use yyyy-MM-dd' };
  }
  if (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return { ok: false, error: 'Invalid dateTo: use yyyy-MM-dd' };
  }
  if (Date.now() >= leadPerformanceRpcUnavailableUntil) {
    const { data, error } = await supabase.rpc('lead_stats_summary', {
      p_role: user.role,
      p_advisor_name: user.advisorName,
      p_search: q.search?.trim() || null,
      p_advisor: q.advisor || null,
      p_status: q.status || null,
      p_channel: q.channel || null,
      p_course: q.course || null,
      p_calling_status: q.callingStatus || null,
      p_overdue: q.overdue === '1',
      p_due: q.due === '1',
      p_unassigned: q.unassigned === '1',
      p_date_from: dateFrom || null,
      p_date_to: dateTo || null,
    });
    if (!error) {
      const stats = data as LeadStats | { ok: false; error: string };
      // lead_stats_summary RPC predates the calling-status KPI cards;
      // fill those three counts from the rows until the RPC is updated.
      if (includeCallCounts && stats.ok && stats.firstCallDone === undefined) {
        const rows = await fetchScopedLeads(user, STATS_COLUMNS);
        const extra = await leadStatsFromRows(user, rows.map(toLead), q);
        if (extra.ok) {
          stats.firstCallDone = extra.firstCallDone;
          stats.secondCallDone = extra.secondCallDone;
          stats.notReachable = extra.notReachable;
        }
      }
      return stats;
    }
    if (!isMissingLeadPerformanceRpc(error)) {
      throw new Error(`Could not load lead stats: ${error.message}`);
    }
    leadPerformanceRpcUnavailableUntil = Date.now() + LEAD_PERFORMANCE_RPC_RETRY_MS;
  }

  // Safe rollout fallback: keep current behavior until migration 004 has
  // been applied and PostgREST has refreshed its schema cache.
  const columns = q.search?.trim() ? LEAD_COLUMNS : STATS_COLUMNS;
  const rows = await fetchScopedLeads(user, columns);
  return leadStatsFromRows(user, rows.map(toLead), q);
}

// ---------- Sales Analytics Dashboard (mirrors dashboard_) ----------

function pctChange_(cur: number, prev: number): number | null {
  if (!prev || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

function convRate_(purchased: number, total: number): number | null {
  if (!total || total === 0) return null;
  return Math.round((purchased / total) * 1000) / 10;
}

function dowDhaka_(dateStr: string): number {
  return new Date(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10))).getUTCDay();
}

function weekStartStr_(dateStr: string): string {
  const offset = (dowDhaka_(dateStr) + 6) % 7; // days since Monday
  return addDaysStr(dateStr, -offset);
}

function monthStartStr_(dateStr: string): string {
  return dateStr.slice(0, 8) + '01';
}

function prevMonthRange_(dateStr: string): { from: string; to: string } {
  const y = parseInt(dateStr.slice(0, 4), 10);
  const m = parseInt(dateStr.slice(5, 7), 10); // 1-12
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  const from = prevY + '-' + p(prevM) + '-01';
  const daysInPrev = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
  return { from, to: prevY + '-' + p(prevM) + '-' + p(daysInPrev) };
}

function periodBucket_(list: Lead[], from: string, to: string): DashboardPeriod {
  const b: DashboardPeriod = { newLeads: 0, purchased: 0, pendingNew: 0, notCalledNew: 0, conversion: null };
  list.forEach((x) => {
    if (!x.submittedDate || x.submittedDate < from || x.submittedDate > to) return;
    b.newLeads++;
    if (x.status === 'Purchased') b.purchased++;
    if (x.status === 'Pending') b.pendingNew++;
    if (x.callingStatus === 'Not Called') b.notCalledNew++;
  });
  b.conversion = convRate_(b.purchased, b.newLeads);
  return b;
}

function dailySeries_(list: Lead[], from: string, to: string): DashboardDayPoint[] {
  const days: string[] = [];
  let cur = from;
  while (cur <= to) {
    days.push(cur);
    cur = addDaysStr(cur, 1);
  }
  const byDate: Record<string, DashboardDayPoint> = {};
  days.forEach((d) => {
    byDate[d] = { date: d, newLeads: 0, purchased: 0, conversion: null };
  });
  list.forEach((x) => {
    if (!x.submittedDate) return;
    const p = byDate[x.submittedDate];
    if (!p) return;
    p.newLeads++;
    if (x.status === 'Purchased') p.purchased++;
  });
  days.forEach((d) => {
    const p = byDate[d];
    p.conversion = convRate_(p.purchased, p.newLeads);
  });
  return days.map((d) => byDate[d]);
}

export async function dashboardFromSupabase(
  user: PortalUser,
  dateFromIn: string,
  dateToIn: string,
): Promise<DashboardResponse> {
  const today = todayDhaka();
  const dateFrom = dateFromIn || addDaysStr(today, -6);
  const dateTo = dateToIn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return { ok: false, error: 'Invalid dateFrom/dateTo: use yyyy-MM-dd' } as unknown as DashboardResponse;
  }
  if (dateFrom > dateTo) {
    return { ok: false, error: 'dateFrom is after dateTo' } as unknown as DashboardResponse;
  }
  const rangeDays =
    Math.round((Date.parse(dateTo + 'T00:00:00Z') - Date.parse(dateFrom + 'T00:00:00Z')) / 86400000) + 1;
  if (rangeDays > 31) {
    return { ok: false, error: 'Date range too long: max 31 days' } as unknown as DashboardResponse;
  }

  const rows = await fetchScopedLeads(user, DASH_COLUMNS);
  const leads = rows.map(toLead);
  const total = leads.length;
  const counts = { purchased: 0, pending: 0, notCalled: 0, overdue: 0, dueToday: 0 };
  const byStatus: Record<string, number> = {};
  leads.forEach((x) => {
    if (x.status === 'Purchased') counts.purchased++;
    if (x.status === 'Pending') counts.pending++;
    if (x.callingStatus === 'Not Called') counts.notCalled++;
    if (x.isOverdue) counts.overdue++;
    if (x.isDueToday) counts.dueToday++;
    byStatus[x.status] = (byStatus[x.status] || 0) + 1;
  });
  const conversionRate = convRate_(counts.purchased, total);
  const yesterday = addDaysStr(today, -1);
  const weekStart = weekStartStr_(today);
  const prevWeekStart = addDaysStr(weekStart, -7);
  const prevWeekEnd = addDaysStr(weekStart, -1);
  const monthStart = monthStartStr_(today);
  const prevMonth = prevMonthRange_(today);
  const prevTo = addDaysStr(dateFrom, -1);
  const prevFrom = addDaysStr(prevTo, -(rangeDays - 1));

  const rangeB = periodBucket_(leads, dateFrom, dateTo);
  const prevRangeB = periodBucket_(leads, prevFrom, prevTo);

  let dueActioned = 0;
  leads.forEach((x) => {
    if (!x.isDueToday) return;
    if (x.callingStatus !== 'Not Called' && x.callingStatus !== 'Not Set') dueActioned++;
  });
  const dueRemaining = counts.dueToday - dueActioned;
  const dueCompletion =
    counts.dueToday > 0 ? Math.round((dueActioned / counts.dueToday) * 1000) / 10 : null;

  let overdueThisWeek = 0;
  leads.forEach((x) => {
    if (x.isOverdue && x.submittedDate && x.submittedDate >= weekStart && x.submittedDate <= today) {
      overdueThisWeek++;
    }
  });

  return {
    ok: true,
    role: user.role,
    dateFrom,
    dateTo,
    rangeDays,
    totals: {
      total, purchased: counts.purchased, pending: counts.pending,
      overdue: counts.overdue, dueToday: counts.dueToday, notCalled: counts.notCalled,
      conversionRate: conversionRate === null ? 0 : conversionRate,
      pendingPct: total > 0 ? Math.round((counts.pending / total) * 1000) / 10 : 0,
      overduePct: total > 0 ? Math.round((counts.overdue / total) * 1000) / 10 : 0,
      notCalledPct: total > 0 ? Math.round((counts.notCalled / total) * 1000) / 10 : 0,
    },
    today: periodBucket_(leads, today, today),
    yesterday: periodBucket_(leads, yesterday, yesterday),
    thisWeek: periodBucket_(leads, weekStart, today),
    prevWeek: periodBucket_(leads, prevWeekStart, prevWeekEnd),
    thisMonth: periodBucket_(leads, monthStart, today),
    prevMonth: periodBucket_(leads, prevMonth.from, prevMonth.to),
    range: rangeB,
    prevRange: prevRangeB,
    rangeChange: {
      newLeads: pctChange_(rangeB.newLeads, prevRangeB.newLeads),
      purchased: pctChange_(rangeB.purchased, prevRangeB.purchased),
      conversionPts:
        rangeB.conversion === null || prevRangeB.conversion === null
          ? null
          : Math.round((rangeB.conversion - prevRangeB.conversion) * 10) / 10,
    },
    dueTodayDetail: {
      dueToday: counts.dueToday,
      actioned: dueActioned,
      remaining: dueRemaining,
      completionPct: dueCompletion,
    },
    overdueDetail: {
      total: counts.overdue,
      pct: total > 0 ? Math.round((counts.overdue / total) * 1000) / 10 : 0,
      fromThisWeek: overdueThisWeek,
      trendAvailable: false,
    },
    series: dailySeries_(leads, dateFrom, dateTo),
    series7: dailySeries_(leads, addDaysStr(today, -6), today),
    byStatus,
    lastSyncedAt: new Date().toISOString(),
  };
}

// ---------- Advisor stats (mirrors advisorStats_ + statsFor_) ----------

function statsFor_(list: Lead[]): AdvisorCounts {
  const c: AdvisorCounts = {
    total: list.length, purchased: 0, pending: 0, interested: 0,
    highlyInterested: 0, notInterested: 0, paymentPending: 0, busy: 0,
    notSet: 0, notCalled: 0, contacted: 0, overdue: 0, dueToday: 0,
    conversionRate: 0, contactRate: 0, overdueRate: 0,
  };
  list.forEach((x) => {
    if (x.status === 'Purchased') c.purchased++;
    else if (x.status === 'Pending') c.pending++;
    else if (x.status === 'Interested') c.interested++;
    else if (x.status === 'Highly Interested') c.highlyInterested++;
    else if (x.status === 'Not Interested') c.notInterested++;
    else if (x.status === 'Payment Pending') c.paymentPending++;
    else if (x.status === 'Busy') c.busy++;
    else c.notSet++;
    if (x.callingStatus === 'Not Called' || x.callingStatus === 'Not Set') c.notCalled++;
    else c.contacted++;
    if (x.isOverdue) c.overdue++;
    if (x.isDueToday) c.dueToday++;
  });
  c.conversionRate = c.total > 0 ? Math.round((c.purchased / c.total) * 1000) / 10 : 0;
  c.contactRate = c.total > 0 ? Math.round((c.contacted / c.total) * 1000) / 10 : 0;
  c.overdueRate = c.total > 0 ? Math.round((c.overdue / c.total) * 1000) / 10 : 0;
  return c;
}

export async function advisorStatsFromSupabase(user: PortalUser): Promise<AdvisorStatsResponse> {
  const rows = await fetchScopedLeads(user, DASH_COLUMNS);
  const leads = rows.map(toLead);
  const nameSet = await getEmployeeNameSet();
  const groups: Record<string, { advisorName: string; rows: Lead[] }> = {};
  leads.forEach((x) => {
    const key = user.role === 'advisor' ? normName_(x.advisorName) : x.advisorName;
    if (!groups[key]) groups[key] = { advisorName: x.advisorName, rows: [] };
    groups[key].rows.push(x);
  });
  const tableRows: AdvisorStatRow[] = Object.keys(groups).map((k) => {
    const g = groups[k];
    const s = statsFor_(g.rows);
    return {
      ...s,
      advisorName: user.role === 'advisor' ? user.advisorName : g.advisorName || 'Unassigned',
      isUnassigned: isUnassignedLead_({ advisorName: g.advisorName } as Lead, nameSet),
    };
  });
  tableRows.sort((a, b) => b.total - a.total);
  let unassigned = 0;
  if (user.role === 'team-leader' || user.role === 'viewer' || isReviewerRole(user.role)) {
    leads.forEach((x) => {
      if (isUnassignedLead_(x, nameSet)) unassigned++;
    });
  }
  return {
    ok: true,
    role: user.role,
    rows: tableRows,
    totals: statsFor_(leads),
    unassigned,
    lastSyncedAt: new Date().toISOString(),
  };
}

// ---------- Individual advisor Lead Performance (2026-12-19) ----------
// Lead Analytics drill-down: clicking an advisor name shows that
// advisor's own lead performance, mirroring Sales / Chat. Aggregates
// only — no student name/phone/email in the response — so Viewer may
// see it, consistent with the team Lead Analytics table (Ismail's
// decision 2026-12-19). Advisor role may request only their own name;
// anything else returns status 403 (enforced here, server-side).
// Numbers reuse statsFor_/periodBucket_/dailySeries_ on the exact
// name grouping of the advisor table, so they reconcile with the row
// that was clicked. "Unassigned" selects leads with no matching
// advisor in the Employee Database (isUnassignedLead_).

export async function advisorLeadPerformanceFromSupabase(
  user: PortalUser,
  advisorNameIn: string,
  dateFromIn: string,
  dateToIn: string,
): Promise<AdvisorLeadPerformanceResponse> {
  const fail = (error: string, status: number) =>
    ({ ok: false, error, status }) as unknown as AdvisorLeadPerformanceResponse;
  const advisorName = String(advisorNameIn || '').trim();
  if (!advisorName) return fail('Missing advisor name.', 400);
  const isUnassignedReq = normName_(advisorName) === 'unassigned';
  if (user.role === 'advisor') {
    if (isUnassignedReq || normName_(advisorName) !== normName_(user.advisorName)) {
      return fail('Not authorized to view another advisor\'s lead performance.', 403);
    }
  }
  const today = todayDhaka();
  const dateFrom = dateFromIn || addDaysStr(today, -6);
  const dateTo = dateToIn || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    return fail('Invalid dateFrom/dateTo: use yyyy-MM-dd', 400);
  }
  if (dateFrom > dateTo) return fail('dateFrom is after dateTo', 400);
  const rangeDays =
    Math.round((Date.parse(dateTo + 'T00:00:00Z') - Date.parse(dateFrom + 'T00:00:00Z')) / 86400000) + 1;
  if (rangeDays > 31) return fail('Date range too long: max 31 days', 400);

  const rows = await fetchScopedLeads(user, DASH_COLUMNS);
  const all = rows.map(toLead);
  let leads: Lead[];
  let displayName = advisorName;
  if (isUnassignedReq) {
    const nameSet = await getEmployeeNameSet();
    leads = all.filter((x) => isUnassignedLead_(x, nameSet));
    displayName = 'Unassigned';
  } else if (user.role === 'advisor') {
    leads = all; // fetchScopedLeads already limited to own-name rows
    displayName = user.advisorName;
  } else {
    leads = all.filter((x) => x.advisorName === advisorName);
  }

  const stats = statsFor_(leads);
  const byStatus: Record<string, number> = {};
  const byCallingStatus: Record<string, number> = {};
  let dueActioned = 0;
  const weekStart = weekStartStr_(today);
  let overdueThisWeek = 0;
  leads.forEach((x) => {
    byStatus[x.status] = (byStatus[x.status] || 0) + 1;
    byCallingStatus[x.callingStatus] = (byCallingStatus[x.callingStatus] || 0) + 1;
    if (x.isDueToday && x.callingStatus !== 'Not Called' && x.callingStatus !== 'Not Set') dueActioned++;
    if (x.isOverdue && x.submittedDate && x.submittedDate >= weekStart && x.submittedDate <= today) {
      overdueThisWeek++;
    }
  });
  const prevTo = addDaysStr(dateFrom, -1);
  const prevFrom = addDaysStr(prevTo, -(rangeDays - 1));
  const rangeB = periodBucket_(leads, dateFrom, dateTo);
  const prevRangeB = periodBucket_(leads, prevFrom, prevTo);

  return {
    ok: true,
    role: user.role,
    advisorName: displayName,
    isUnassigned: isUnassignedReq,
    dateFrom,
    dateTo,
    rangeDays,
    stats,
    byStatus,
    byCallingStatus,
    range: rangeB,
    prevRange: prevRangeB,
    rangeChange: {
      newLeads: pctChange_(rangeB.newLeads, prevRangeB.newLeads),
      purchased: pctChange_(rangeB.purchased, prevRangeB.purchased),
      conversionPts:
        rangeB.conversion === null || prevRangeB.conversion === null
          ? null
          : Math.round((rangeB.conversion - prevRangeB.conversion) * 10) / 10,
    },
    dueTodayDetail: {
      dueToday: stats.dueToday,
      actioned: dueActioned,
      remaining: stats.dueToday - dueActioned,
      completionPct:
        stats.dueToday > 0 ? Math.round((dueActioned / stats.dueToday) * 1000) / 10 : null,
    },
    overdueDetail: {
      total: stats.overdue,
      pct: stats.overdueRate,
      fromThisWeek: overdueThisWeek,
    },
    series: dailySeries_(leads, dateFrom, dateTo),
    series7: dailySeries_(leads, addDaysStr(today, -6), today),
    lastSyncedAt: new Date().toISOString(),
  };
}

// ---------- One lead + its history ----------

export async function getLeadFromSupabase(
  user: PortalUser,
  id: string,
): Promise<{ ok: boolean; data?: Lead; lastSyncedAt?: string; error?: string }> {
  const rowNumber = parseLeadId_(id);
  if (!rowNumber) return { ok: false, error: 'Invalid lead id: ' + id };
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await sb
    .from('leads')
    .select(LEAD_COLUMNS)
    .eq('sheet_row', rowNumber)
    .maybeSingle();
  if (error) return { ok: false, error: 'Supabase read failed: ' + error.message };
  if (!data) return { ok: false, error: 'Lead not found: ' + id };
  const lead = toLead(data as SupabaseLeadRow);
  if (lead.leadId !== id) return { ok: false, error: 'Lead not found: ' + id };
  // Trashed leads live in the trash bin only — the detail drawer and the
  // history API must not serve them from the main views.
  if (isTrashedLead_(lead)) return { ok: false, error: 'Lead not found: ' + id };
  if (user.role === 'advisor' && normName_(lead.advisorName) !== normName_(user.advisorName)) {
    return { ok: false, error: 'Not authorized to view this lead' };
  }
  return { ok: true, data: lead, lastSyncedAt: new Date().toISOString() };
}

export async function getLeadHistoryFromSupabase(
  user: PortalUser,
  id: string,
): Promise<{ ok: boolean; data?: LeadHistoryEntry[]; lastSyncedAt?: string; error?: string }> {
  const leadRes = await getLeadFromSupabase(user, id);
  if (!leadRes.ok || !leadRes.data) {
    return { ok: false, error: leadRes.error || 'Lead not found: ' + id };
  }
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await sb
    .from('follow_up_history')
    .select(
      'changed_at,lead_code,sheet_row,updated_by_email,updated_by_name,role,old_lead_status,new_lead_status,old_calling_status,new_calling_status,old_remarks,new_remarks,old_follow_up_note,new_follow_up_note,new_expiry_date',
    )
    .eq('lead_code', id)
    .order('changed_at', { ascending: false })
    .limit(500);
  if (error) return { ok: false, error: 'Supabase read failed: ' + error.message };
  const entries = ((data || []) as SupabaseHistoryRow[]).map(toHistoryEntry);
  return { ok: true, data: entries, lastSyncedAt: new Date().toISOString() };
}
