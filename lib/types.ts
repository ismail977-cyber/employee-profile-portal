export interface Employee {
  employeeId: string;
  employeeName: string;
  photoUrl: string;
  designation: string;
  teamName: string;
  contactNumber: string;
  email: string;
  joiningDate: string;
  employmentStatus: string;
  reportingManager: string;
  bloodGroup: string;
  /** I-help ID (Employee Database column L) — the roster key. '' when none. */
  iHelpId: string;
}

export interface EmployeesResponse {
  ok: boolean;
  data: Employee[];
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  lastSyncedAt?: string;
  error?: string;
}

export interface MetaResponse {
  ok: boolean;
  totalEmployees: number;
  designations: string[];
  employmentStatuses: string[];
  teams: string[];
  lastSyncedAt?: string;
  error?: string;
}

export interface Lead {
  leadId: string;
  rowNumber: number;
  submittedAt: string;
  submittedDate: string;
  advisorName: string;
  courseName: string;
  userName: string;
  phoneNumber: string;
  phoneDigits: string;
  channel: string;
  status: string;
  callingStatus: string;
  remarks: string;
  followUpNote: string;
  deadline: string;
  /** Next follow-up expiry (yyyy-MM-dd, Asia/Dhaka) — same as deadline:
   *  the column K expiry when set, otherwise submission date + 4 days.
   *  Every successful follow-up save resets it to the save date + 4 days. */
  nextFollowUpExpiry: string;
  /** Last mirror update (ISO, Asia/Dhaka +06:00) — the moment this lead
   *  was last saved. The trash bin shows it as "Removed on". Empty when
   *  the row was never mirrored with an update. */
  updatedAt: string;
  daysOverdue: number;
  isOverdue: boolean;
  isDueToday: boolean;
}

export interface LeadsResponse {
  ok: boolean;
  data: Lead[];
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  lastSyncedAt?: string;
  error?: string;
}

export interface LeadHistoryEntry {
  timestamp: string;
  leadId: string;
  rowNumber: number;
  updatedByEmail: string;
  updatedByName: string;
  role: string;
  oldStatus: string;
  newStatus: string;
  oldCallingStatus: string;
  newCallingStatus: string;
  oldRemarks: string;
  newRemarks: string;
  oldFollowUpNote: string;
  newFollowUpNote: string;
  /** Next follow-up expiry set by this save (yyyy-MM-dd), or 'Removed'
   *  when the save permanently removed the lead. Empty for saves made
   *  before the validity feature existed. */
  newExpiry?: string;
}

export interface LeadUpdateResponse {
  ok: boolean;
  changed?: boolean;
  /** True when the save moved the lead to the Not Interested trash bin
   *  (both statuses Not Interested — soft delete, the sheet row stays).
   *  No `data` is returned in that case. */
  trashed?: boolean;
  /** Legacy: updateLead used to return deleted:true for a Not Interested
   *  removal (hard row delete). It no longer does — see `trashed`. The
   *  Team Leader's permanent-delete actions return deleted:true instead. */
  deleted?: boolean;
  leadId?: string;
  data?: Lead;
  lastSyncedAt?: string;
  error?: string;
  /** Human-readable warning when a trash save's mirror PATCH failed —
   *  the sheet holds the NI statuses but the portal copy may not have
   *  updated. Only set on trashed:true responses. */
  mirrorError?: string;
  /** True when the save healed a drifted lead: the row the portal
   *  opened no longer held this lead, so the server found it at its
   *  correct row and saved it there. `data` then carries the NEW id
   *  (LEAD-<found row>). */
  healed?: boolean;
  /** The id the portal opened, before healing moved the save to the
   *  correct row. Only set when healed is true. */
  oldLeadId?: string;
}

/** Response of POST /api/submit-lead (Apps Script `submitLead` action). */
export interface SubmitLeadResponse {
  ok: boolean;
  /** The newly created lead, as it now reads from the sheet. */
  data?: Lead;
  /** True when the same mobile + course was already submitted in the
   *  last 24 hours — the lead was NOT created. */
  duplicate?: boolean;
  error?: string;
}

export interface LeadHistoryResponse {
  ok: boolean;
  data: LeadHistoryEntry[];
  lastSyncedAt?: string;
  error?: string;
}

export interface LeadStats {
  ok: boolean;
  total: number;
  purchased: number;
  pending: number;
  interested: number;
  highlyInterested: number;
  notInterested: number;
  paymentPending: number;
  busy: number;
  notCalled: number;
  firstCallDone?: number;
  secondCallDone?: number;
  notReachable?: number;
  overdue: number;
  dueToday: number;
  unassigned: number;
  conversionRate: number;
  byChannel: Record<string, number>;
  byStatus: Record<string, number>;
  advisors: string[];
  courses: string[];
  lastSyncedAt?: string;
  error?: string;
}

export interface AdvisorCounts {
  total: number;
  purchased: number;
  pending: number;
  interested: number;
  highlyInterested: number;
  notInterested: number;
  paymentPending: number;
  busy: number;
  notSet: number;
  notCalled: number;
  contacted: number;
  overdue: number;
  dueToday: number;
  conversionRate: number;
  contactRate: number;
  overdueRate: number;
}

export interface AdvisorStatRow extends AdvisorCounts {
  advisorName: string;
  isUnassigned: boolean;
}

export interface AdvisorStatsResponse {
  ok: boolean;
  role?: string;
  rows: AdvisorStatRow[];
  totals: AdvisorCounts | null;
  unassigned: number;
  lastSyncedAt?: string;
  error?: string;
}

/** Individual advisor Lead Performance (Lead Analytics drill-down,
 *  2026-12-19). Aggregates only — never student name/phone/email, so
 *  Viewer may see it like the team Lead Analytics table. Advisor role
 *  may request only their own name (403 otherwise, server-enforced). */
export interface AdvisorLeadPerformanceResponse {
  ok: boolean;
  role?: string;
  advisorName: string;
  isUnassigned: boolean;
  dateFrom: string;
  dateTo: string;
  rangeDays: number;
  stats: AdvisorCounts;
  byStatus: Record<string, number>;
  byCallingStatus: Record<string, number>;
  range: DashboardPeriod;
  prevRange: DashboardPeriod;
  rangeChange: { newLeads: number | null; purchased: number | null; conversionPts: number | null };
  dueTodayDetail: { dueToday: number; actioned: number; remaining: number; completionPct: number | null };
  overdueDetail: { total: number; pct: number; fromThisWeek: number };
  series: DashboardDayPoint[];
  series7: DashboardDayPoint[];
  lastSyncedAt?: string;
  error?: string;
  status?: number;
}

// ---------- Sales Analytics Dashboard ----------
// Cohort rule: a period's purchases = leads submitted in that period whose
// status is now Purchased; period conversion = those purchases / leads
// submitted in that period. The sheet records no close date and no daily
// snapshots, so an overdue trend over time is unavailable by design.

export interface DashboardPeriod {
  newLeads: number;
  purchased: number;
  pendingNew: number;
  notCalledNew: number;
  conversion: number | null;
}

export interface DashboardDayPoint {
  date: string;
  newLeads: number;
  purchased: number;
  conversion: number | null;
}

export interface DashboardTotals {
  total: number;
  purchased: number;
  pending: number;
  overdue: number;
  dueToday: number;
  notCalled: number;
  conversionRate: number;
  pendingPct: number;
  overduePct: number;
  notCalledPct: number;
}

export interface DashboardResponse {
  ok: boolean;
  role?: string;
  dateFrom: string;
  dateTo: string;
  rangeDays: number;
  totals: DashboardTotals;
  today: DashboardPeriod;
  yesterday: DashboardPeriod;
  thisWeek: DashboardPeriod;
  prevWeek: DashboardPeriod;
  thisMonth: DashboardPeriod;
  prevMonth: DashboardPeriod;
  range: DashboardPeriod;
  prevRange: DashboardPeriod;
  rangeChange: { newLeads: number | null; purchased: number | null; conversionPts: number | null };
  dueTodayDetail: { dueToday: number; actioned: number; remaining: number; completionPct: number | null };
  overdueDetail: { total: number; pct: number; fromThisWeek: number; trendAvailable: boolean };
  series: DashboardDayPoint[];
  series7: DashboardDayPoint[];
  byStatus: Record<string, number>;
  lastSyncedAt?: string;
  error?: string;
}

export const DESIGNATIONS = ['Trainee Advisor', 'Executive Advisor', 'Expert Advisor'] as const;

// ---------- Sales Performance Dashboard (transaction-based) ----------
// Source: Google Sheet "Raw Sales" mirrored to Supabase
// public.sales_transactions (one row = one sale, keyed by transaction_id).
// Target = ROUND(AVG(top 3 units) * 0.7) — the sheet's formula, computed
// at read time, never stored. Safe = units >= target; Red = units <
// target; units only, never amount. Total Advisors = the full roster
// (31); advisors with no sales in range show 0 units, Red Zone.
export interface SalesAdvisorRow {
  iHelpId: string;
  name: string;
  email: string;
  designation: string;
  units: number;
  revenue: number;
  /** Team target (same for every row — a team benchmark). */
  target: number;
  zone: 'safe' | 'red';
  /** Rank by revenue desc across the team (1 = highest revenue). */
  rank: number;
  /** True when this agent has sales but is not in the roster month. */
  notInRoster?: boolean;
}

export interface SalesDailyPoint {
  date: string;
  revenue: number;
  units: number;
}

export interface SalesBreakdownRow {
  label: string;
  units: number;
  revenue: number;
  sharePct: number;
}

export interface SalesDashboardResponse {
  ok: boolean;
  role?: string;
  dateFrom: string;
  dateTo: string;
  rangeDays: number;
  totalRevenue: number;
  totalUnits: number;
  /** Team target, computed from full-team data for every role. */
  target: number;
  /** Average units of the Top 3 (before the 70% + ROUND). */
  top3Average: number;
  totalAdvisors: number;
  safeAdvisors: number;
  redAdvisors: number;
  avgSaleValue: number;
  top3: { name: string; units: number; revenue: number }[];
  advisors: SalesAdvisorRow[];
  series: SalesDailyPoint[];
  byCategory: SalesBreakdownRow[];
  byVertical: SalesBreakdownRow[];
  /** MAX(synced_at) from sales_transactions — null before first sync. */
  lastSyncedAt?: string | null;
  error?: string;
}

export interface SalesSyncResponse {
  ok: boolean;
  synced?: number;
  skipped?: number;
  failed?: number;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
}

export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ---------- KPI Performance (period, structure and rules read from the sheet) ----------
// One row of the "Digital Productivity Report" sheet, tab "KPI ".
// Percent/score fields are null when the sheet cell is blank or holds a
// formula error (e.g. Prottoy Tripura's Login Score is boolean FALSE in
// the sheet) — the page renders null as "—". Scores are displayed
// exactly as in the sheet; the portal never recomputes them.
export interface KpiAdvisor {
  id: string;
  name: string;
  lagPct: number | null;
  lagScore: number | null;
  loginPct: number | null;
  loginScore: number | null;
  logoutPct: number | null;
  logoutScore: number | null;
  qualityPct: number | null;
  qualityScore: number | null;
  /** Exam marks out of 20 (sheet column K). */
  exam: number | null;
  examScore: number | null;
  totalScore: number | null;
  category: string;
}

export interface KpiStructureItem {
  component: string;
  maxScore: number;
}

export interface KpiCategoryBand {
  band: string;
  min: number;
  max: number;
}

export interface KpiDisbursementItem {
  min: number;
  text: string;
}

export interface KpiRule {
  title: string;
  text: string;
}

export interface KpiData {
  period: string;
  title: string | null;
  /** Team Average Quality % from the sheet's row 35 (sheet's own figure). */
  teamAverage: number | null;
  totalAdvisors: number;
  /** Team-wide category counts; null for advisors (they see only
   *  their own row). */
  counts: { A: number; B: number; C: number; D: number } | null;
  structure: KpiStructureItem[];
  categories: KpiCategoryBand[];
  disbursement: KpiDisbursementItem[];
  rules: KpiRule[];
  advisors: KpiAdvisor[];
  fetchedAt: string | null;
  /** Advisors only: true when no KPI row matches their I-help ID. */
  noKpiRow?: boolean;
}

export interface KpiResponse {
  ok: boolean;
  data?: KpiData;
  error?: string;
}

// ---------- Performance Overview (KPI Performance → Performance Overview) ----------
// One day of the "Digital Productivity Report" sheet, tab "Raw Data",
// mirrored to Supabase public.performance_daily. Values are shown
// exactly as in the sheet: durations are seconds, times are minutes
// since midnight (null when the sheet cell is 'Absent' or blank),
// ratios are 0–1 (null when blank). Nothing is recomputed from the
// sheet — the portal only sums/averages these stored values.
export interface PerformanceDayRow {
  uniqueId: string;
  /** yyyy-MM-dd (Dhaka calendar date). */
  workDate: string;
  iHelpId: string;
  advisorName: string;
  rosterRaw: string;
  rosterNorm: string | null;
  shiftStartMin: number | null;
  shiftEndMin: number | null;
  firstLoginRaw: string;
  firstLoginMin: number | null;
  logoutRaw: string;
  logoutMin: number | null;
  loginRatio: number | null;
  logoutRatio: number | null;
  preBreakSeconds: number;
  meetingBreakSeconds: number;
  shortBreakSeconds: number;
  onlineActiveSeconds: number;
  workingSeconds: number;
  targetSeconds: number;
  lagSeconds: number;
  achievement: number | null;
  listFlag: number | null;
  lagCount: number | null;
  /** Derived at sync time: 'present' | 'absent' | 'off'. */
  attendance: string;
  sourceRow: number | null;
}

/** Month summary, computed server-side from Raw Data columns only. */
export interface PerformanceSummary {
  /** Rows with a working roster (attendance present or absent). */
  scheduledDays: number;
  presentDays: number;
  absentDays: number;
  offDays: number;
  totalWorkingSeconds: number;
  totalTargetSeconds: number;
  totalLagSeconds: number;
  /** Sum of Raw Data Lag Count over rows that have one. */
  totalLagCount: number;
  /** Average daily working seconds over present days; null when none. */
  avgDailyWorkingSeconds: number | null;
  /** Averages over rows where the value is present; null when none. */
  avgLoginRatio: number | null;
  avgLogoutRatio: number | null;
  avgAchievement: number | null;
  /** Rows counted in this summary. */
  rowCount: number;
}

export interface PerformanceAdvisorOption {
  iHelpId: string;
  name: string;
}

/** One advisor's month summary (team view). */
export interface PerformanceAdvisorSummary extends PerformanceSummary {
  iHelpId: string;
  name: string;
  employeeId: string;
  team: string;
}

/** One roster's month summary across the whole team (team view).
 *  Grouped by the per-date roster from Raw Data (roster_norm) — never
 *  the current roster. 'OFF' is a group of its own. */
export interface PerformanceRosterTeamSummary {
  /** Normalised roster string, e.g. '14:00-23:00' or 'OFF'. */
  roster: string;
  /** Distinct advisors with at least one row on this roster this month. */
  advisorCount: number;
  scheduledDays: number;
  presentDays: number;
  absentDays: number;
  offDays: number;
  totalWorkingSeconds: number;
  totalTargetSeconds: number;
  totalLagSeconds: number;
  /** Average of Raw Data Login ratio (H) over rows that have one; null when none. */
  avgLoginRatio: number | null;
}

export interface PerformanceOverviewData {
  /** YYYY-MM. */
  month: string;
  /** e.g. 'December 2026'. */
  period: string;
  scope: 'team' | 'advisor';
  /** The selected advisor (null in team scope). */
  advisor: { iHelpId: string; name: string; employeeId: string; team: string } | null;
  summary: PerformanceSummary;
  /** Advisors with rows in this month (TL/reviewers only). */
  advisors: PerformanceAdvisorOption[];
  /** Team scope: one summary row per advisor. */
  teamRows: PerformanceAdvisorSummary[];
  /** Team scope: one summary row per roster in the month (per-date
   *  roster from Raw Data). Empty in advisor scope. */
  rosterTeamRows: PerformanceRosterTeamSummary[];
  /** Team scope: per-date lag totals for the Team Lag Trend chart
   *  (sums of stored Lag Hour + present-advisor count per date).
   *  Empty in advisor scope. */
  teamDailyLag: PerformanceTeamDailyLag[];
  /** Advisor scope: the daily rows, oldest first. */
  rows: PerformanceDayRow[];
  lastSyncedAt: string | null;
  /** Advisors only: true when no row matches their I-help ID this month. */
  noRow?: boolean;
}

/** One date's team lag total (Team Lag Trend chart). */
export interface PerformanceTeamDailyLag {
  /** yyyy-MM-dd (Dhaka calendar date). */
  workDate: string;
  /** Sum of Raw Data Lag Hour (seconds) across advisors that date. */
  lagSeconds: number;
  /** Advisors present that date (for the average lag per advisor). */
  presentDays: number;
}

export interface PerformanceOverviewResponse {
  ok: boolean;
  data?: PerformanceOverviewData;
  error?: string;
}

// ---------- Employee profile Performance Overview ----------
// Response of GET /api/employees/[id]/performance. `visible` is false
// for anonymous visitors, viewers, and advisors viewing someone else's
// profile (enforced server-side in the route — the KPI/sales figures
// are only ever returned to the Team Leader, reviewers, and the employee).
export interface EmployeePerformanceResponse {
  ok: boolean;
  visible: boolean;
  role?: string | null;
  /** This employee's KPI row (matched by I-help ID), null when no row. */
  kpi?: KpiAdvisor | null;
  kpiPeriod?: string | null;
  kpiError?: string | null;
  /** This employee's sales row (matched by agent_email), null when none. */
  sales?: SalesAdvisorRow | null;
  salesDateFrom?: string;
  salesDateTo?: string;
  salesTarget?: number;
  salesTotalAdvisors?: number;
  salesLastSyncedAt?: string | null;
  salesError?: string | null;
  error?: string;
}
