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
  /** True when the save permanently removed the lead (both statuses Not
   *  Interested). No `data` is returned in that case. */
  deleted?: boolean;
  leadId?: string;
  data?: Lead;
  lastSyncedAt?: string;
  error?: string;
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
