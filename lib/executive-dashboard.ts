// Executive Command Center — SERVER ONLY aggregation layer.
// Ismail approved 2026-12-22. Reuses existing module libs (sales,
// performance overview, lead stats, quality/chat RPCs, KPI sheet) and
// adds only light, column-pruned count queries. EGRESS: the whole
// payload is cached in-memory for 5 minutes per scope+month+mode
// (live status 60s). After that the saved copy is still served while
// one background rebuild runs, so nobody waits for it, and dashboard loads never re-pull source tables
// per request — the lesson from the 2026-12-22 Performance Alert
// removal. Role scoping is enforced here, server-side: advisors only
// ever receive their own numbers, viewers aggregates only.

import { getSupabase } from '@/lib/supabase';
import { isReviewerRole } from '@/lib/roles';
import {
  getPortalUser,
  leadStatsFromSupabase,
  todayDhaka,
  type PortalUser,
} from '@/lib/leads-supabase';
import { salesDashboardFromSupabase } from '@/lib/sales-dashboard';
import { canonicalSalesEmail } from '@/lib/sales-email-alias';
import { currentMonthDhaka, getPerformanceOverview, periodLabel } from '@/lib/performance';
import { getKpi, type KpiData } from '@/lib/kpi';
import { TtlCache } from '@/lib/ttl-cache';
import { getQualityReport } from '@/lib/quality-analytics';
import { getChatOverview } from '@/lib/chat-analytics';

export type DashboardScope = 'team' | 'advisor' | 'viewer';
export type DashboardMode = 'monthly' | 'today';

export interface AttentionItem {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  href: string;
}
export interface RankingRow {
  name: string; employeeId: string; average: number; components: number;
  quality: number | null; kpi: number | null;
  sales: number | null; salesUncapped: number | null; chat: number | null;
}
export interface LiveStatus {
  working: number;
  onBreak: number;
  inMeeting: number;
  notActive: number;
  totalAdvisors: number;
  /** Team scope only: who is on what right now. Empty for viewer/advisor. */
  active: { name: string; activity: string; startedAt: string; status: 'working' | 'break' | 'meeting' }[];
  /** Advisor scope: own running activity, if any. */
  myActivity: { activity: string; startedAt: string } | null;
  updatedAt: string;
}
export interface ExecutiveDashboard {
  scope: DashboardScope;
  role: string;
  month: string;
  period: string;
  mode: DashboardMode;
  generatedAt: string;
  workforce: {
    totalEmployees: number; activeAdvisors: number;
    teamLeaders: number; qa: number; trainers: number;
  } | null;
  attendanceToday: { present: number; absent: number; off: number; rate: number | null } | null;
  attendanceMonth: { present: number; absent: number; off: number } | null;
  performance: {
    achievement: number | null; workingSeconds: number; targetSeconds: number;
    lagSeconds: number; lagPerPresentDaySeconds: number | null;
    avgDailyWorkingSeconds: number | null;
    loginPct: number | null; logoutPct: number | null;
  } | null;
  sales: {
    units: number; revenue: number; target: number;
    achievementPct: number | null; remaining: number | null;
    safeAdvisors: number | null; redAdvisors: number | null;
    ranking: { name: string; email: string; units: number; revenue: number; zone: string }[];
    daily: { date: string; units: number; revenue: number }[];
    latestDataDate: string | null;
  } | null;
  leads: {
    total: number; purchased: number; pending: number; conversionRate: number;
    overdue: number; dueToday: number; notCalled: number; highlyInterested: number;
    status: { label: string; value: number }[];
  } | null;
  chat: { sessions: number; visitors: number; activeAdvisors: number;
    daily: { date: string; sessions: number }[] } | null;
  quality: { avgScore: number | null; evaluations: number; advisorsEvaluated: number; below: number } | null;
  kpi: {
    period: string; teamAverage: number | null;
    counts: { A: number; B: number; C: number; D: number } | null;
    myScore: number | null; myCategory: string | null;
  } | null;
  performanceTrend: { label: string; achievement: number | null }[];
  advisorRanking: { name: string; employeeId: string; iHelpId: string; achievement: number | null; lagSeconds: number }[];
  /** Ismail 2026-12-22: ranking by average of Quality %, KPI score,
   *  Sales % (units/target, capped 100 for averaging) and Chat %
   *  (sessions vs team average, capped 100). Team: top/bottom 10.
   *  Advisor: own entry + position only. Viewer: null. */
  performanceRanking: {
    top: RankingRow[]; bottom: RankingRow[];
    my: (RankingRow & { position: number }) | null;
    totalRanked: number; excluded: number; formula: string;
  } | null;
  lagByAdvisor: { name: string; iHelpId: string; lagSeconds: number; lagPerDaySeconds: number | null; loginPct: number | null }[];
  attention: AttentionItem[];
  pending: { swaps: number | null; reconciliation: number | null };
  live: LiveStatus | null;
}

const TTL_MS = 300_000; // 5 minutes — egress guard
const LIVE_TTL_MS = 60_000;
const cache = new Map<string, { data: ExecutiveDashboard; expiresAt: number }>();
const buildsInFlight = new Map<string, Promise<ExecutiveDashboard>>();
// The KPI sheet read takes 1-4s through Apps Script. The KPI page still
// reads it directly.
const kpiCache = new TtlCache<KpiData>(TTL_MS, 1);
const liveCache = new Map<string, { data: LiveStatus; expiresAt: number }>();

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
type RosterRow = { employee_id: string; employee_name: string; email: string;
  i_help_id: string; designation: string; employment_status: string };
/** Name matching across modules (quality/chat use display names). */
function normName(n: string | null | undefined): string {
  return (n || '').toLowerCase().replace(/\b(md|mst|mr|mrs|miss)\.?\b/g, ' ')
    .replace(/[^a-z ]/g, ' ').replace(/muntaha/g, 'munthana')
    .replace(/\s+/g, ' ').trim();
}
function settled<T>(r: PromiseSettledResult<T>): T | null {
  return r.status === 'fulfilled' ? r.value : null;
}
const BREAK_WORDS = ['break', 'lunch', 'prayer', 'washroom'];
const MEETING_WORDS = ['meeting', 'briefing', 'training', 'session', 'huddle'];

/** Live activity counts from ONE light query (active sessions only,
 *  4 columns). Cached 60s. Viewer gets counts only, advisor own only. */
export async function getLiveStatus(user: PortalUser, scope: DashboardScope): Promise<LiveStatus | null> {
  const key = scope === 'advisor' ? `advisor:${user.employeeId}` : scope;
  const hit = liveCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.data;
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const [activeRes, empRes] = await Promise.all([
      sb.from('activity_sessions')
        .select('employee_id,advisor_name,start_time,activity_categories(name)')
        .is('end_time', null)
        .limit(200),
      sb.from('employees').select('employee_id', { count: 'exact', head: true })
        .ilike('employment_status', 'active'),
    ]);
    if (activeRes.error) return null;
    type Row = { employee_id: string; advisor_name: string; start_time: string;
      activity_categories: { name: string } | { name: string }[] | null };
    const rows = (activeRes.data || []) as unknown as Row[];
    const nameOf = (r: Row) => {
      const c = r.activity_categories;
      return (Array.isArray(c) ? c[0]?.name : c?.name) || 'Activity';
    };
    let working = 0, onBreak = 0, inMeeting = 0;
    const statusOf = (r: Row): 'working' | 'break' | 'meeting' => {
      const n = nameOf(r).toLowerCase();
      if (BREAK_WORDS.some((w) => n.includes(w))) return 'break';
      if (MEETING_WORDS.some((w) => n.includes(w))) return 'meeting';
      return 'working';
    };
    rows.forEach((r) => {
      const st = statusOf(r);
      if (st === 'break') onBreak += 1;
      else if (st === 'meeting') inMeeting += 1;
      else working += 1;
    });
    const totalAdvisors = empRes.count ?? 0;
    const mine = scope === 'advisor'
      ? rows.find((r) => r.employee_id === user.employeeId) : undefined;
    const data: LiveStatus = {
      working, onBreak, inMeeting,
      notActive: Math.max(0, totalAdvisors - rows.length),
      totalAdvisors,
      active: scope === 'team'
        ? rows.map((r) => ({ name: r.advisor_name || '', activity: nameOf(r), startedAt: r.start_time, status: statusOf(r) }))
            .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40)
        : [],
      myActivity: mine ? { activity: nameOf(mine), startedAt: mine.start_time } : null,
      updatedAt: new Date().toISOString(),
    };
    liveCache.set(key, { data, expiresAt: Date.now() + LIVE_TTL_MS });
    return data;
  } catch {
    return null;
  }
}

async function buildDashboard(
  user: PortalUser, scope: DashboardScope, month: string, mode: DashboardMode,
): Promise<ExecutiveDashboard> {
  const today = todayDhaka();
  const range = monthRange(month);
  const from = mode === 'today' ? today : range.from;
  const to = mode === 'today' ? today : (range.to > today && month === currentMonthDhaka() ? today : range.to);
  const sb = getSupabase();
  const isTeam = scope === 'team';
  const isAdvisor = scope === 'advisor';

  const [empRes, roleRes, perfRes, todayPerfRes, salesRes, leadsRes, chatRes, qualityRes, kpiRes, swapRes, reconRes, trendRes, live, salesRowsRes] =
    await Promise.allSettled([
      sb!.from('employees')
        .select('employee_id,employee_name,email,i_help_id,designation,employment_status')
        .limit(500),
      isTeam
        ? sb!.from('portal_roles').select('role').limit(200)
        : Promise.resolve(null),
      scope === 'viewer'
        ? Promise.resolve(null)
        : getPerformanceOverview(user, month, isAdvisor ? user.iHelpId : null),
      // Today's attendance: ~31 light rows only.
      scope === 'viewer'
        ? Promise.resolve(null)
        : sb!.from('performance_daily')
            .select('attendance,i_help_id,advisor_name,achievement,working_seconds,target_seconds,lag_seconds,login_ratio,logout_ratio')
            .eq('work_date', today)
            .limit(200),
      salesDashboardFromSupabase(user, from, to),
      leadStatsFromSupabase(user, {}, false), // overall pipeline, matches /leads (not period submissions)
      scope === 'viewer'
        ? Promise.resolve(null) // chat blocked for viewer
        : getChatOverview({ from, to }),
      scope === 'viewer'
        ? Promise.resolve(null)
        : getQualityReport({ from, to }), // team aggregates; advisor card filtered server-side below
      scope === 'viewer' || mode === 'today' || month !== currentMonthDhaka()
        ? Promise.resolve(null) // KPI sheet holds the current period only
        : kpiCache.get('current', () => getKpi()),
      isTeam
        ? sb!.from('roster_swap_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending_tl')
        : Promise.resolve(null),
      scope === 'viewer'
        ? Promise.resolve(null)
        : isAdvisor
          ? sb!.from('reconciliation_requests').select('id', { count: 'exact', head: true })
              .eq('status', 'pending').eq('employee_id', user.employeeId)
          : sb!.from('reconciliation_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      // Weekly achievement trend: light columns, month rows only,
      // inside the 5-min payload cache.
      scope === 'viewer' || mode === 'today'
        ? Promise.resolve(null)
        : sb!.from('performance_daily')
            .select('work_date,achievement')
            .gte('work_date', range.from).lte('work_date', range.to)
            .limit(2000),
      getLiveStatus(user, scope),
      sb!.from('sales_transactions')
        .select('agent_email,agent_name,price,sale_date')
        .gte('sale_date', from).lte('sale_date', to)
        .limit(5000),
    ]);

  // Workforce
  let workforce: ExecutiveDashboard['workforce'] = null;
  const empData = settled(empRes) as { data: RosterRow[] | null } | null;
  if (empData?.data && scope !== 'advisor') {
    const active = empData.data.filter((e) => (e.employment_status || '').toLowerCase() === 'active');
    const roles = (settled(roleRes) as { data: { role: string }[] | null } | null)?.data || [];
    workforce = {
      totalEmployees: empData.data.length,
      activeAdvisors: active.length,
      teamLeaders: roles.filter((r) => r.role === 'team-leader').length,
      qa: roles.filter((r) => r.role === 'qa').length,
      trainers: roles.filter((r) => r.role === 'trainer').length,
    };
  }

  // Performance + attendance
  const perf = settled(perfRes);
  let performance: ExecutiveDashboard['performance'] = null;
  let attendanceMonth: ExecutiveDashboard['attendanceMonth'] = null;
  let lagByAdvisor: ExecutiveDashboard['lagByAdvisor'] = [];
  let advisorRanking: ExecutiveDashboard['advisorRanking'] = [];
  if (perf) {
    const s = perf.summary;
    performance = {
      achievement: s.avgAchievement === null ? null : Math.round(s.avgAchievement * 1000) / 10,
      workingSeconds: s.totalWorkingSeconds,
      targetSeconds: s.totalTargetSeconds,
      lagSeconds: s.totalLagSeconds,
      lagPerPresentDaySeconds: s.presentDays > 0 ? s.totalLagSeconds / s.presentDays : null,
      avgDailyWorkingSeconds: s.avgDailyWorkingSeconds,
      loginPct: s.avgLoginRatio === null ? null : Math.round(s.avgLoginRatio * 1000) / 10,
      logoutPct: s.avgLogoutRatio === null ? null : Math.round(s.avgLogoutRatio * 1000) / 10,
    };
    attendanceMonth = { present: s.presentDays, absent: s.absentDays, off: s.offDays };
    if (isTeam) {
      advisorRanking = perf.teamRows
        .map((r) => ({ name: r.name, employeeId: r.employeeId, iHelpId: r.iHelpId,
          achievement: r.avgAchievement === null ? null : Math.round(r.avgAchievement * 1000) / 10, lagSeconds: r.totalLagSeconds }))
        .sort((a, b) => (b.achievement ?? -1) - (a.achievement ?? -1))
        .slice(0, 5);
      lagByAdvisor = perf.teamRows
        .map((r) => ({
          name: r.name, iHelpId: r.iHelpId, lagSeconds: r.totalLagSeconds,
          lagPerDaySeconds: r.presentDays > 0 ? r.totalLagSeconds / r.presentDays : null,
          loginPct: r.avgLoginRatio === null ? null : Math.round(r.avgLoginRatio * 1000) / 10,
        }))
        .sort((a, b) => b.lagSeconds - a.lagSeconds)
        .slice(0, 10);
    }
  }
  let attendanceToday: ExecutiveDashboard['attendanceToday'] = null;
  type TodayRow = { attendance: string; i_help_id: string; advisor_name: string | null;
    achievement: number | string | null; working_seconds: number | null;
    target_seconds: number | null; lag_seconds: number | null;
    login_ratio: number | string | null; logout_ratio: number | string | null };
  const todayAll = (settled(todayPerfRes) as { data: TodayRow[] | null } | null)?.data;
  if (todayAll) {
    const rows = isAdvisor ? todayAll.filter((r) => r.i_help_id === user.iHelpId) : todayAll;
    const present = rows.filter((r) => r.attendance === 'present').length;
    const absent = rows.filter((r) => r.attendance === 'absent').length;
    const off = rows.filter((r) => r.attendance === 'off').length;
    // No rows for today yet (Raw Data sync lags) -> null, client shows
    // Data Not Available instead of misleading 0/0/0.
    attendanceToday = rows.length === 0 ? null : {
      present, absent, off,
      rate: present + absent > 0 ? Math.round((present / (present + absent)) * 1000) / 10 : null,
    };
    if (mode === 'today') {
      // Today values only — never monthly totals under a Today label.
      if (rows.length === 0) {
        performance = null; attendanceMonth = null; advisorRanking = []; lagByAdvisor = [];
      } else {
        const num = (v: number | string | null) => (v === null ? null : Number(v));
        const avg = (vals: (number | null)[]) => {
          const ok = vals.filter((v): v is number => v !== null && Number.isFinite(v));
          return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
        };
        const working = rows.reduce((a, r) => a + (r.working_seconds || 0), 0);
        const lag = rows.reduce((a, r) => a + (r.lag_seconds || 0), 0);
        const ach = avg(rows.map((r) => num(r.achievement)));
        const login = avg(rows.map((r) => num(r.login_ratio)));
        const logout = avg(rows.map((r) => num(r.logout_ratio)));
        performance = {
          achievement: ach === null ? null : Math.round(ach * 1000) / 10,
          workingSeconds: working,
          targetSeconds: rows.reduce((a, r) => a + (r.target_seconds || 0), 0),
          lagSeconds: lag,
          lagPerPresentDaySeconds: present > 0 ? lag / present : null,
          avgDailyWorkingSeconds: present > 0 ? working / present : null,
          loginPct: login === null ? null : Math.round(login * 1000) / 10,
          logoutPct: logout === null ? null : Math.round(logout * 1000) / 10,
        };
        attendanceMonth = { present, absent, off };
        if (isTeam) {
          advisorRanking = rows
            .map((r) => ({ name: r.advisor_name || r.i_help_id, employeeId: '', iHelpId: r.i_help_id,
              achievement: num(r.achievement) === null ? null : Math.round((num(r.achievement) as number) * 1000) / 10,
              lagSeconds: r.lag_seconds || 0 }))
            .sort((a, b) => (b.achievement ?? -1) - (a.achievement ?? -1)).slice(0, 5);
          lagByAdvisor = rows
            .map((r) => ({ name: r.advisor_name || r.i_help_id, iHelpId: r.i_help_id,
              lagSeconds: r.lag_seconds || 0,
              lagPerDaySeconds: r.attendance === 'present' ? (r.lag_seconds || 0) : null,
              loginPct: num(r.login_ratio) === null ? null : Math.round((num(r.login_ratio) as number) * 1000) / 10 }))
            .sort((a, b) => b.lagSeconds - a.lagSeconds).slice(0, 10);
        }
      }
    }
  }

  // Sales — ranking and totals from ONE direct period-scoped query so
  // they always match each other and the Sales card (2026-12-22 fix:
  // live ranking showed all-time units vs a December card total).
  const salesRaw = settled(salesRes);
  type SalesRow = { agent_email: string | null; agent_name: string | null; price: number | string | null; sale_date: string };
  const scopedSalesRows = (settled(salesRowsRes) as { data: SalesRow[] | null } | null)?.data;
  let sales: ExecutiveDashboard['sales'] = null;
  if (salesRaw && salesRaw.ok && scopedSalesRows) {
    const latest = [...salesRaw.series].reverse().find((d) => d.units > 0)?.date || null;
    const nameByEmail = new Map(salesRaw.advisors.map((a) => [canonicalSalesEmail(a.email), a.name]));
    const agg = new Map<string, { name: string; email: string; units: number; revenue: number }>();
    scopedSalesRows.forEach((r) => {
      const email = canonicalSalesEmail(r.agent_email);
      if (!email) return;
      const cur = agg.get(email) || { name: nameByEmail.get(email) || r.agent_name || email, email, units: 0, revenue: 0 };
      cur.units += 1;
      cur.revenue += Number(r.price) || 0;
      agg.set(email, cur);
    });
    const target = salesRaw.target;
    const zoneOf = (units: number) => (target > 0 && units >= target ? 'safe' : 'red');
    if (mode === 'today' && scopedSalesRows.length === 0) {
      sales = null; // no sales today yet: Data Not Available, no 0-unit SAFE
    } else if (isAdvisor) {
      const mine = agg.get(canonicalSalesEmail(user.email));
      sales = {
        units: mine?.units ?? 0, revenue: mine?.revenue ?? 0, target,
        achievementPct: mode === 'today' ? null
          : target > 0 ? Math.round(((mine?.units ?? 0) / target) * 1000) / 10 : null,
        remaining: mode === 'today' ? null : Math.max(0, target - (mine?.units ?? 0)),
        safeAdvisors: null, redAdvisors: null,
        ranking: mine ? [{ ...mine, zone: zoneOf(mine.units) }] : [],
        daily: [], latestDataDate: latest,
      };
    } else {
      // Ranking = current roster only (departed advisors' rows stay in
      // team totals, matching Sales page 'Not in roster', but never rank).
      const rosterEmails = new Set((empData?.data || [])
        .map((e) => canonicalSalesEmail(e.email)).filter(Boolean));
      const rankingAll = [...agg.values()]
        .filter((a) => rosterEmails.size === 0 || rosterEmails.has(a.email))
        .sort((a, b) => b.units - a.units || b.revenue - a.revenue);
      const units = scopedSalesRows.length;
      const revenue = scopedSalesRows.reduce((a, r) => a + (Number(r.price) || 0), 0);
      sales = {
        units, revenue, target,
        achievementPct: mode === 'today' ? null
          : target > 0 && salesRaw.totalAdvisors > 0
            ? Math.round((units / (target * salesRaw.totalAdvisors)) * 1000) / 10 : null,
        remaining: null,
        safeAdvisors: mode === 'today' ? null : rankingAll.filter((a) => zoneOf(a.units) === 'safe').length,
        redAdvisors: mode === 'today' ? null : Math.max(0, salesRaw.totalAdvisors - rankingAll.filter((a) => zoneOf(a.units) === 'safe').length),
        ranking: rankingAll.slice(0, 10).map((a) => ({ ...a, zone: zoneOf(a.units) })),
        daily: mode === 'today' ? [] : salesRaw.series.map((d) => ({ date: d.date, units: d.units, revenue: d.revenue })),
        latestDataDate: latest,
      };
    }
  }

  // Leads
  const leadsRaw = settled(leadsRes);
  const leads: ExecutiveDashboard['leads'] = leadsRaw && leadsRaw.ok ? {
    total: leadsRaw.total, purchased: leadsRaw.purchased, pending: leadsRaw.pending,
    conversionRate: leadsRaw.conversionRate, overdue: leadsRaw.overdue,
    dueToday: leadsRaw.dueToday, notCalled: leadsRaw.notCalled,
    highlyInterested: leadsRaw.highlyInterested,
    status: [
      { label: 'Pending', value: leadsRaw.pending },
      { label: 'Purchased', value: leadsRaw.purchased },
      { label: 'Interested', value: leadsRaw.interested },
      { label: 'Highly Interested', value: leadsRaw.highlyInterested },
      { label: 'Payment Pending', value: leadsRaw.paymentPending },
      { label: 'Not Interested', value: leadsRaw.notInterested },
    ].filter((s) => s.value > 0),
  } : null;

  const chatRaw = settled(chatRes);
  const chat: ExecutiveDashboard['chat'] = chatRaw && !isAdvisor ? {
    sessions: chatRaw.kpis.total_sessions, visitors: chatRaw.kpis.unique_visitors,
    activeAdvisors: chatRaw.kpis.active_advisors,
    daily: (chatRaw.daily || []).map((d) => ({ date: d.date, sessions: d.sessions })),
  } : null;

  const qualityRaw = settled(qualityRes);
  const myQuality = isAdvisor && qualityRaw
    ? qualityRaw.advisors.find((a) => normName(a.advisor_name) === normName(user.advisorName))
    : undefined;
  const quality: ExecutiveDashboard['quality'] = isAdvisor
    ? (myQuality && myQuality.evals > 0 ? {
        avgScore: myQuality.avg_score, evaluations: myQuality.evals,
        advisorsEvaluated: 1, below: myQuality.criticals,
      } : null)
    : qualityRaw && qualityRaw.kpis.total_evaluations > 0 ? {
        avgScore: qualityRaw.kpis.avg_score, evaluations: qualityRaw.kpis.total_evaluations,
        advisorsEvaluated: qualityRaw.kpis.advisors_evaluated, below: qualityRaw.kpis.below,
      } : null;

  const kpiRaw = settled(kpiRes);
  let kpi: ExecutiveDashboard['kpi'] = null;
  if (kpiRaw) {
    const mine = isAdvisor ? kpiRaw.advisors.find((a) => a.id === user.iHelpId) : undefined;
    kpi = {
      period: kpiRaw.period,
      teamAverage: isAdvisor ? null : kpiRaw.teamAverage,
      counts: isAdvisor ? null : kpiRaw.counts,
      myScore: mine?.totalScore ?? null,
      myCategory: mine?.category ?? null,
    };
  }

  const pending = {
    swaps: (settled(swapRes) as { count: number | null } | null)?.count ?? null,
    reconciliation: (settled(reconRes) as { count: number | null } | null)?.count ?? null,
  };

  // Management Attention — real exceptions only.
  const attention: AttentionItem[] = [];
  if (isTeam && lagByAdvisor[0] && (lagByAdvisor[0].lagPerDaySeconds ?? 0) > 3600) {
    attention.push({ severity: 'critical', title: `Highest lag: ${lagByAdvisor[0].name}`,
      detail: `${Math.floor(lagByAdvisor[0].lagSeconds / 3600)}h ${Math.floor((lagByAdvisor[0].lagSeconds % 3600) / 60)}m total lag this month`,
      href: '/kpi/overview' });
  }
  if (leads && leads.overdue > 0) {
    attention.push({ severity: leads.overdue > 100 ? 'critical' : 'warning',
      title: `${leads.overdue.toLocaleString('en-GB')} overdue lead follow-ups`,
      detail: `${leads.dueToday} due today · ${leads.notCalled} not called yet`,
      href: isAdvisor ? '/leads' : '/analytics' });
  }
  if (pending.swaps !== null && pending.swaps > 0) {
    attention.push({ severity: 'warning', title: `${pending.swaps} swap request(s) pending approval`,
      detail: 'Waiting for Team Leader decision', href: '/roster/swap/approvals' });
  }
  if (pending.reconciliation !== null && pending.reconciliation > 0) {
    attention.push({ severity: 'warning',
      title: `${pending.reconciliation} time reconciliation request(s) pending`,
      detail: isAdvisor ? 'Your request is waiting for review' : 'Waiting for Team Leader review',
      href: '/activity/reconciliation' });
  }
  if (isTeam && kpi?.counts && kpi.counts.C + kpi.counts.D > 0) {
    attention.push({ severity: kpi.counts.D > 0 ? 'critical' : 'warning',
      title: `${kpi.counts.C + kpi.counts.D} advisors in KPI Category C/D`,
      detail: `Category A ${kpi.counts.A} · B ${kpi.counts.B} · C ${kpi.counts.C} · D ${kpi.counts.D}`,
      href: '/kpi' });
  }
  if (isTeam && sales && (sales.redAdvisors ?? 0) > 0) {
    attention.push({ severity: 'warning',
      title: `${sales.redAdvisors} advisors below sales target (Red Zone)`,
      detail: `${sales.safeAdvisors ?? 0} in Safe Zone · target ${sales.target} units/advisor`,
      href: '/sales' });
  }
  if (isAdvisor && sales && (sales.remaining ?? 0) > 0) {
    attention.push({ severity: 'warning', title: `${sales.remaining} units remaining to reach Safe Zone`,
      detail: `${sales.units} of ${sales.target} units achieved`, href: '/sales/my' });
  }
  if (sales?.latestDataDate && sales.latestDataDate < today) {
    const gapDays = Math.round((Date.parse(today) - Date.parse(sales.latestDataDate)) / 86400000);
    if (gapDays >= 2) {
      attention.push({ severity: 'info', title: 'Sales data may be stale',
        detail: `Latest sales data date: ${sales.latestDataDate}`, href: '/sales' });
    }
  }
  if (isTeam && quality && quality.below > 0) {
    attention.push({ severity: 'info', title: `${quality.below} quality evaluations below standard`,
      detail: `Team average ${quality.avgScore ?? '—'}% across ${quality.evaluations} evaluations`,
      href: '/quality' });
  }

  const trendRows = (settled(trendRes) as { data: { work_date: string; achievement: number | string | null }[] | null } | null)?.data || [];
  const weekBuckets = new Map<number, number[]>();
  trendRows.forEach((r) => {
    const v = r.achievement === null ? NaN : Number(r.achievement);
    if (!Number.isFinite(v)) return;
    const day = Number(r.work_date.slice(8, 10));
    const week = Math.min(3, Math.floor((day - 1) / 7));
    const list = weekBuckets.get(week) || [];
    list.push(v);
    weekBuckets.set(week, list);
  });
  const performanceTrend = [0, 1, 2, 3].map((w) => {
    const list = weekBuckets.get(w) || [];
    return {
      label: w === 3 ? 'Week 4+' : `Week ${w + 1}`,
      achievement: list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 1000) / 10 : null,
    };
  });

  // ---- Advisor Performance Ranking (Quality/KPI/Sales/Chat average) ----
  let performanceRanking: ExecutiveDashboard['performanceRanking'] = null;
  if (scope !== 'viewer' && mode === 'monthly') {
    const roster = (empData?.data || []).filter(
      (e) => (e.employment_status || '').toLowerCase() === 'active');
    const qualityByName = new Map((qualityRaw?.advisors || [])
      .map((a) => [normName(a.advisor_name), a.avg_score]));
    // KPI sheet period must match the selected month, else its scores
    // are NOT this month's and must not enter the ranking.
    const kpiPeriodOk = !!kpiRaw && normName(kpiRaw.period) === normName(periodLabel(month));
    const kpiById = new Map(kpiPeriodOk ? kpiRaw!.advisors.map((a) => [String(a.id), a.totalScore]) : []);
    const kpiByName = new Map(kpiPeriodOk ? kpiRaw!.advisors.map((a) => [normName(a.name), a.totalScore]) : []);
    const salesByEmail = new Map<string, number>();
    scopedSalesRows?.forEach((r) => {
      const email = canonicalSalesEmail(r.agent_email);
      if (email) salesByEmail.set(email, (salesByEmail.get(email) || 0) + 1);
    });
    const salesTarget = salesRaw?.target ?? 0;
    // Chat %: sessions vs average of mapped agents, capped 100.
    const chatByName = new Map<string, number>();
    const rosterNames = new Set(roster.map((e) => normName(e.employee_name)));
    const mappedAgents = (chatRaw?.agents || [])
      .filter((a) => rosterNames.has(normName(a.agent)));
    const avgSessions = mappedAgents.length
      ? mappedAgents.reduce((a, x) => a + x.sessions, 0) / mappedAgents.length : 0;
    mappedAgents.forEach((a) => {
      if (avgSessions > 0) {
        chatByName.set(normName(a.agent),
          Math.round(Math.min(100, (a.sessions / avgSessions) * 100) * 10) / 10);
      }
    });
    const rows: RankingRow[] = [];
    let excluded = 0;
    roster.forEach((e) => {
      const key = normName(e.employee_name);
      const qualityScore = qualityByName.get(key) ?? null;
      const kpiScore = kpiById.get(String(e.i_help_id)) ?? kpiByName.get(key) ?? null;
      const units = salesByEmail.get(canonicalSalesEmail(e.email));
      const salesUncapped = units !== undefined && salesTarget > 0
        ? Math.round((units / salesTarget) * 1000) / 10 : null;
      const salesScore = salesUncapped === null ? null : Math.min(100, salesUncapped);
      const chatScore = chatByName.get(key) ?? null;
      const parts = [qualityScore, kpiScore, salesScore, chatScore]
        .filter((v): v is number => v !== null && Number.isFinite(v));
      if (parts.length < 2) { excluded += 1; return; }
      rows.push({
        name: e.employee_name, employeeId: e.employee_id,
        average: Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 10) / 10,
        components: parts.length,
        quality: qualityScore, kpi: kpiScore,
        sales: salesScore, salesUncapped, chat: chatScore,
      });
    });
    rows.sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
    const myIdx = isAdvisor ? rows.findIndex((r) => r.employeeId === user.employeeId) : -1;
    performanceRanking = {
      top: isTeam ? rows.slice(0, 10) : [],
      bottom: isTeam ? rows.slice(-10).reverse() : [],
      my: myIdx >= 0 ? { ...rows[myIdx], position: myIdx + 1 } : null,
      totalRanked: rows.length, excluded,
      formula: 'Average of Quality %, KPI score, Sales % (units/target, capped 100) and Chat % (sessions vs team average, capped 100). Missing = —, averaged over available (min 2).',
    };
  }

  return {
    scope, role: user.role, month, period: mode === 'today' ? `Today · ${today}` : periodLabel(month), mode,
    generatedAt: new Date().toISOString(),
    workforce, attendanceToday, attendanceMonth, performance, sales, leads,
    chat, quality, kpi, lagByAdvisor, performanceTrend, advisorRanking, performanceRanking, attention, pending,
    live: settled(live),
  };
}

export async function getExecutiveDashboard(
  email: string, monthIn: string, modeIn: string,
): Promise<{ status: number; body: unknown }> {
  const user = await getPortalUser(email);
  if (!user) return { status: 401, body: { ok: false, error: 'Unauthorized: sign-in required.' } };
  // Ismail 2026-12-25: advisors see ALL dashboard reports (team scope).
  const scope: DashboardScope = user.role === 'viewer' ? 'viewer' : 'team';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthIn) ? monthIn : currentMonthDhaka();
  const mode: DashboardMode = modeIn === 'today' ? 'today' : 'monthly';
  // The date is part of the key so yesterday's "today" numbers are never
  // served as a saved copy the next morning.
  const key = `${scope}|${month}|${mode}|${todayDhaka()}`;
  const hit = cache.get(key);
  if (hit) {
    const refreshing = hit.expiresAt <= Date.now();
    if (refreshing) {
      refreshDashboard(key, user, scope, month, mode).catch((err) => {
        console.error('[dashboard] background refresh failed:', err);
      });
    }
    // Refresh only the light live section (60s cache inside).
    const live = await getLiveStatus(user, scope);
    return { status: 200, body: { ok: true, refreshing, data: { ...hit.data, role: user.role, live } } };
  }
  const data = await refreshDashboard(key, user, scope, month, mode);
  return { status: 200, body: { ok: true, refreshing: false, data: { ...data, role: user.role } } };
}

/** Build and save one dashboard. Concurrent callers share one build. */
function refreshDashboard(
  key: string, user: PortalUser, scope: DashboardScope, month: string, mode: DashboardMode,
): Promise<ExecutiveDashboard> {
  const existing = buildsInFlight.get(key);
  if (existing) return existing;
  // The saved copy is shared by everyone in the scope, so it must not
  // depend on who opened the page: lead stats are filtered by role, and an
  // advisor's own leads would otherwise be saved as the team's numbers.
  const builder: PortalUser = scope === 'team' ? { ...user, role: 'team-leader' } : user;
  const pending = buildDashboard(builder, scope, month, mode)
    .then((data) => {
      cache.delete(key);
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, { data, expiresAt: Date.now() + TTL_MS });
      return data;
    })
    .finally(() => { buildsInFlight.delete(key); });
  buildsInFlight.set(key, pending);
  return pending;
}

export async function getExecutiveLive(email: string): Promise<{ status: number; body: unknown }> {
  const user = await getPortalUser(email);
  if (!user) return { status: 401, body: { ok: false, error: 'Unauthorized: sign-in required.' } };
  // Ismail 2026-12-25: advisors see ALL dashboard reports (team scope).
  const scope: DashboardScope = user.role === 'viewer' ? 'viewer' : 'team';
  const live = await getLiveStatus(user, scope);
  return { status: 200, body: { ok: true, data: live } };
}

export { isReviewerRole };
