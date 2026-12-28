'use client';
// Performance Overview (Command Center) client — layout follows Ismail's
// 2026-12-22 reference design: 6 pastel KPI cards, performance trend +
// attendance donut, ranking / live status / attention columns, quick
// actions + data health. English UI, one page, no horizontal scroll.
// Data from /api/executive-dashboard (role-scoped + 5-min cached
// server-side). Live status refreshes every 60s, hidden-tab guard.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import KpiCard, {
  IconAlert, IconCalendar, IconCheck, IconClock, IconPercent, IconPhone, IconUsers,
} from '@/components/KpiCard';
import { BarChart, DonutChart, HorizontalBarChart, LineChart, Sparkline } from '@/components/charts';
import { Select as UiSdkSelect } from '@/components/ui/select';
import { Button as UiSdkButton } from '@/components/ui/button';
import type { ExecutiveDashboard, LiveStatus } from '@/lib/executive-dashboard';

const DNA = 'Data Not Available';
const num = (n: number) => n.toLocaleString('en-GB');
const taka = (n: number) => `৳${num(Math.round(n))}`;
function hms(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}
function durationSince(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
}
function monthOptions(): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
  for (let i = 0; i < 6; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const mon = d.toLocaleString('en-GB', { month: 'short' });
    out.push({ value, label: `${mon} 1 – ${mon} ${last}, ${d.getFullYear()}` });
  }
  return out;
}
const SEVERITY_PILL: Record<string, string> = {
  critical: 'bg-rose-100 text-rose-700',
  warning: 'bg-amber-100 text-amber-700',
  info: 'bg-sky-100 text-sky-700',
};
const SEVERITY_LABEL: Record<string, string> = {
  critical: 'Critical', warning: 'Warning', info: 'Info',
};

function Section({ title, children, href, className = '' }:
  { title: string; children: React.ReactNode; href?: string; className?: string }) {
  return (
    <section className={`dash-card rounded-2xl border p-4 backdrop-blur ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-100">{title}</h2>
        {href && <Link href={href} className="shrink-0 text-xs font-semibold text-teal-300 hover:underline">View All →</Link>}
      </div>
      {children}
    </section>
  );
}
function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-slate-500">{text}</p>;
}
/** Pastel KPI card matching the reference design. */
function PastelCard({ href, label, value, sub, bg, icon, spark }:
  { href: string; label: string; value: string; sub: string; bg: string;
    icon: React.ReactNode; spark?: (number | null)[] }) {
  return (
    <Link href={href}
      className="dash-card block rounded-2xl border p-3.5 backdrop-blur transition hover:-translate-y-0.5">
      <span className="flex items-center gap-1.5 text-[12px] font-bold text-slate-300">
        <span className="[&>svg]:h-4 [&>svg]:w-4">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      <span className="mt-1.5 block text-[26px] font-extrabold leading-none text-white">{value}</span>
      <span className="mt-1.5 flex items-end justify-between gap-2">
        <span className="min-w-0 flex-1 break-words text-[11px] font-medium leading-tight text-slate-400">{sub}</span>
        {spark && spark.length > 1 && (
          <span className="hidden w-14 shrink-0 opacity-70 2xl:block"><Sparkline values={spark} height={22} /></span>
        )}
      </span>
    </Link>
  );
}

function RankingList({ rows, startRank, advisor, my, total, bottom }:
  { rows: import('@/lib/executive-dashboard').RankingRow[]; startRank: number;
    advisor: boolean; my: (import('@/lib/executive-dashboard').RankingRow & { position: number }) | null;
    total: number; bottom?: boolean }) {
  const cell = (v: number | null) => (v === null ? '—' : `${Math.round(v)}`);
  if (advisor) {
    if (!my) return <Empty text="Your ranking score is not available yet (need at least 2 of Quality / KPI / Sales / Chat)." />;
    return (
      <div className="text-sm text-slate-200">
        <p className="text-3xl font-extrabold text-white">{my.average}<span className="text-sm text-slate-400"> / 100</span></p>
        <p className="mt-1 text-xs text-slate-400">Your position: <b className="text-teal-300">#{my.position}</b> of {total} advisors</p>
        <p className="mt-2 text-[11px] text-slate-500">Quality {cell(my.quality)} · KPI {cell(my.kpi)} · Sales {cell(my.salesUncapped)} · Chat {cell(my.chat)}</p>
      </div>
    );
  }
  if (rows.length === 0) return <Empty text={DNA} />;
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => (
        <li key={r.employeeId || i} className="flex items-center gap-2 text-sm">
          <span className={`w-6 shrink-0 text-right font-extrabold ${bottom ? 'text-rose-300' : 'text-teal-300'}`}>
            {bottom ? total - i : startRank + i}
          </span>
          <span className="min-w-0 flex-1">
            <Link href={`/employee/${r.employeeId}`}
              className="block truncate font-semibold text-slate-100 hover:text-teal-300 hover:underline">{r.name}</Link>
            <span className="block text-[10px] text-slate-500">
              Q {cell(r.quality)} · KPI {cell(r.kpi)} · Sales {cell(r.salesUncapped)} · Chat {cell(r.chat)}
            </span>
          </span>
          <span className="hidden h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-white/10 sm:block">
            <span className={`block h-full rounded-full ${r.average >= 80 ? 'bg-gradient-to-r from-teal-500 to-emerald-400' : r.average >= 60 ? 'bg-amber-400' : 'bg-rose-500'}`}
              style={{ width: `${Math.min(100, Math.max(0, r.average))}%` }} />
          </span>
          <span className="w-12 shrink-0 text-right font-extrabold text-white">{r.average}</span>
        </li>
      ))}
    </ol>
  );
}

export default function DashboardClient() {
  const months = useMemo(monthOptions, []);
  const [month, setMonth] = useState(months[0].value);
  const [mode, setMode] = useState<'monthly' | 'today'>('monthly');
  const [data, setData] = useState<ExecutiveDashboard | null>(null);
  const [live, setLive] = useState<LiveStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const requestId = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The server may answer with its saved copy while it rebuilds
  // (`refreshing`); ask again shortly to pick up the new numbers.
  const load = useCallback(async (retriesLeft = 3) => {
    clearTimeout(refreshTimer.current);
    const id = ++requestId.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/executive-dashboard?month=${month}&mode=${mode}`);
      const json = await res.json();
      if (id !== requestId.current) return; // a newer month/mode was picked
      if (!json.ok) throw new Error(json.error || 'Could not load dashboard.');
      setData(json.data);
      setLive(json.data.live);
      setError('');
      if (json.refreshing && retriesLeft > 0) {
        refreshTimer.current = setTimeout(() => load(retriesLeft - 1), 5_000);
      }
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e instanceof Error ? e.message : 'Could not load dashboard.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [month, mode]);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
      clearTimeout(refreshTimer.current);
    };
  }, [load]);
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden) return; // egress guard
      try {
        const res = await fetch('/api/executive-dashboard?live=1');
        const json = await res.json();
        if (json.ok) setLive(json.data);
      } catch { /* keep last live state */ }
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  const scope = data?.scope;
  const isTeam = scope === 'team';
  const isAdvisor = scope === 'advisor';
  const perf = data?.performance;
  const lagPerDayMin = perf?.lagPerPresentDaySeconds != null ? perf.lagPerPresentDaySeconds / 60 : null;
  const activeNow = live ? live.working + live.onBreak + live.inMeeting : null;
  const salesSpark = data?.sales?.daily.map((d) => d.units);
  const chatSpark = data?.chat?.daily.map((d) => d.sessions);

  return (
    <div className="dash-premium mx-auto w-full max-w-full space-y-4 overflow-x-hidden rounded-3xl border p-4 sm:p-5">
      <style>{`
        /* Theme-aware premium dashboard (Ismail 2026-12-22): colours
           follow the portal theme (data-theme on <html>). Light =
           white glass + navy text, Blue = pale-blue glass + navy,
           Dark = dark glass (previous look), Brand = 10MS red tint. */
        .dash-premium {
          --dash-bg: #f4f7fb; --dash-glow1: rgba(13,148,136,0.14); --dash-glow2: rgba(37,99,235,0.12);
          --dash-card: rgba(255,255,255,0.82); --dash-border: rgba(15,23,42,0.09);
          --dash-text: #0f1e3d; --dash-text2: #334155; --dash-muted: #64748b;
          --dash-accent: #0f766e; --dash-danger: #e11d48; --dash-success: #059669;
          --dash-track: rgba(15,23,42,0.10); --dash-shadow: 0 8px 30px rgba(15,23,42,0.08);
          --dash-input: #ffffff;
          background-color: var(--dash-bg) !important;
          background-image: radial-gradient(600px 300px at 15% 0%, var(--dash-glow1), transparent 60%),
            radial-gradient(600px 300px at 90% 0%, var(--dash-glow2), transparent 55%) !important;
          border-color: var(--dash-border) !important;
          color: var(--dash-text) !important;
        }
        [data-theme='blue'] .dash-premium {
          --dash-bg: #eaf3ff; --dash-glow1: rgba(37,99,235,0.16); --dash-glow2: rgba(14,165,233,0.14);
          --dash-card: rgba(255,255,255,0.78); --dash-border: rgba(37,99,235,0.18);
          --dash-text: #172554; --dash-text2: #1e3a8a; --dash-muted: #4a6b8a;
          --dash-accent: #1d4ed8; --dash-track: rgba(37,99,235,0.14);
          --dash-shadow: 0 8px 30px rgba(37,99,235,0.12); --dash-input: #ffffff;
        }
        [data-theme='brand'] .dash-premium {
          --dash-bg: #fdf3f3; --dash-glow1: rgba(235,32,38,0.10); --dash-glow2: rgba(249,115,22,0.10);
          --dash-card: rgba(255,255,255,0.85); --dash-border: rgba(235,32,38,0.16);
          --dash-text: #221f20; --dash-text2: #453e3f; --dash-muted: #7a6e6f;
          --dash-accent: #c81a20; --dash-track: rgba(34,31,32,0.10);
          --dash-shadow: 0 8px 30px rgba(235,32,38,0.10); --dash-input: #ffffff;
        }
        [data-theme='dark'] .dash-premium {
          --dash-bg: #070d1f; --dash-glow1: rgba(19,78,74,0.55); --dash-glow2: rgba(30,58,138,0.5);
          --dash-card: rgba(255,255,255,0.05); --dash-border: rgba(255,255,255,0.10);
          --dash-text: #ffffff; --dash-text2: #cbd5e1; --dash-muted: #94a3b8;
          --dash-accent: #5eead4; --dash-danger: #fda4af; --dash-success: #34d399;
          --dash-track: rgba(255,255,255,0.10); --dash-shadow: 0 8px 30px rgba(0,0,0,0.35);
          --dash-input: #0d1526;
        }
        .dash-premium .dash-card {
          background-color: var(--dash-card) !important;
          border-color: var(--dash-border) !important;
          box-shadow: var(--dash-shadow);
        }
        .dash-premium .dash-card:hover { border-color: var(--dash-accent) !important; }
        /* Text colours follow the theme */
        .dash-premium .text-white, .dash-premium .text-slate-100, .dash-premium .text-slate-200,
        .dash-premium .text-slate-900, .dash-premium .text-slate-800 { color: var(--dash-text) !important; }
        .dash-premium .text-slate-300, .dash-premium .text-slate-700, .dash-premium .text-slate-600 { color: var(--dash-text2) !important; }
        .dash-premium .text-slate-400, .dash-premium .text-slate-500 { color: var(--dash-muted) !important; }
        .dash-premium .text-teal-300, .dash-premium .hover\:text-teal-300:hover { color: var(--dash-accent) !important; }
        .dash-premium .text-rose-300 { color: var(--dash-danger) !important; }
        .dash-premium .text-emerald-400 { color: var(--dash-success) !important; }
        .dash-premium .text-sky-300 { color: var(--dash-accent) !important; }
        /* Surfaces / borders (incl. shared KpiCard + skeleton + pills) */
        .dash-premium .bg-white, .dash-premium .bg-white\/\[0\.05\], .dash-premium .bg-white\/\[0\.06\] { background-color: var(--dash-card) !important; }
        .dash-premium .bg-slate-50 { background-color: var(--dash-bg) !important; }
        .dash-premium .bg-slate-100 { background-color: var(--dash-track) !important; }
        .dash-premium .bg-slate-200, .dash-premium .bg-white\/10 { background-color: var(--dash-track) !important; }
        .dash-premium .border-slate-200, .dash-premium .border-slate-100,
        .dash-premium .border-white\/10, .dash-premium .border-white\/15 { border-color: var(--dash-border) !important; }
        .dash-premium .border-slate-300 { border-color: var(--dash-border) !important; }
        .dash-premium .border-white\/5 { border-color: var(--dash-border) !important; }
        .dash-premium .hover\:border-teal-400\/40:hover, .dash-premium .hover\:border-teal-400\/50:hover { border-color: var(--dash-accent) !important; }
        .dash-premium .border-teal-400\/60 { border-color: var(--dash-accent) !important; }
        .dash-premium select, .dash-premium input {
          background-color: var(--dash-input) !important; color: var(--dash-text) !important;
          border-color: var(--dash-border) !important;
        }
        /* Dark-theme status pills not covered by globals.css mapping */
        [data-theme='dark'] .dash-premium .bg-rose-100 { background-color: #4c0519 !important; }
        [data-theme='dark'] .dash-premium .text-rose-700 { color: #fda4af !important; }
        [data-theme='dark'] .dash-premium .bg-rose-50 { background-color: #4c0519 !important; }
        [data-theme='dark'] .dash-premium .text-rose-800 { color: #fecdd3 !important; }
        [data-theme='dark'] .dash-premium .border-rose-200 { border-color: #881337 !important; }
        [data-theme='dark'] .dash-premium .bg-sky-100 { background-color: #082f49 !important; }
        [data-theme='dark'] .dash-premium .text-sky-700 { color: #7dd3fc !important; }
        [data-theme='dark'] .dash-premium .bg-cyan-100 { background-color: #164e63 !important; }
        [data-theme='dark'] .dash-premium .text-cyan-700 { color: #67e8f9 !important; }
        [data-theme='dark'] .dash-premium .bg-violet-100 { background-color: #4c1d95 !important; }
        [data-theme='dark'] .dash-premium .text-violet-700 { color: #c4b5fd !important; }
        /* Card subtext/labels wrap instead of truncating */
        .dash-premium .truncate { white-space: normal !important; overflow: visible !important; text-overflow: clip !important; }
      `}</style>
      {/* Header + global filters (reference layout) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[3px] text-teal-300">CX DIGITAL · EXECUTIVE COMMAND CENTER</p>
          <h1 className="text-2xl font-extrabold text-white">Performance Overview</h1>
          <p className="text-sm text-slate-400">
            Your team&apos;s operational performance at a glance
            {data && ` · ${data.period}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-full border border-white/15 bg-white/[0.06] p-0.5 text-xs font-semibold">
            {(['today', 'monthly'] as const).map((m) => (
              <UiSdkButton key={m} variant="unstyled" size="unstyled" type="button"
                aria-label={m === 'monthly' ? 'Monthly view' : 'Today view'}
                onClick={() => setMode(m)}
                className={`rounded-full px-4 py-1.5 ${mode === m ? 'bg-gradient-to-r from-teal-600 to-blue-600 text-white' : 'text-slate-300'}`}>
                {m === 'monthly' ? 'Monthly' : 'Today'}
              </UiSdkButton>
            ))}
          </div>
          <UiSdkSelect value={month} aria-label="Select date range" disabled={mode === 'today'}
            onChange={(e) => setMonth(e.target.value)} className={`h-9 rounded-full text-xs ${mode === 'today' ? 'opacity-40' : ''}`}>
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </UiSdkSelect>
          <UiSdkSelect value="all" aria-label="Select team" onChange={() => {}}
            className="h-9 rounded-full text-xs">
            <option value="all">All Teams</option>
          </UiSdkSelect>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error}{' '}
          <UiSdkButton variant="unstyled" size="unstyled" type="button" onClick={() => load()}
            className="font-bold underline">Retry</UiSdkButton>
        </div>
      )}
      {loading && !data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6" aria-label="Loading dashboard">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-white/10 bg-white/[0.05]" />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* 6 pastel KPI cards (reference row) */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <PastelCard href="/" label={isAdvisor ? 'My Team' : 'Total Employees'} bg="bg-sky-50"
              icon={<IconUsers />}
              value={data.workforce ? num(data.workforce.activeAdvisors) : DNA}
              sub={data.workforce
                ? `${data.workforce.totalEmployees} profiles · ${data.workforce.qa} QA · ${data.workforce.trainers} Trainers`
                : 'Advisor view — own data only'} />
            <PastelCard href={isAdvisor ? '/activity' : '/activity/live'} label="Active Now" bg="bg-emerald-50"
              icon={<IconCheck />}
              value={activeNow === null ? DNA : num(activeNow)}
              sub={live ? `${live.working} working · ${live.onBreak} break · ${live.inMeeting} meeting` : 'Live data unavailable'} />
            <PastelCard href="/kpi/overview" label="Attendance Rate" bg="bg-violet-50"
              icon={<IconCalendar />}
              value={(() => {
                const a = mode === 'today' ? data.attendanceToday : data.attendanceMonth;
                if (!a || a.present + a.absent === 0) return DNA;
                return `${Math.round((a.present / (a.present + a.absent)) * 1000) / 10}%`;
              })()}
              sub={(() => {
                const a = mode === 'today' ? data.attendanceToday : data.attendanceMonth;
                if (!a) return mode === 'today' ? 'Today attendance not synced yet' : 'Attendance data unavailable';
                return `${mode === 'today' ? 'Today' : 'This month'}: ${a.present} present · ${a.absent} absent · ${a.off} OFF`;
              })()} />
            <PastelCard href="/kpi/overview" label={isAdvisor ? 'My Achievement' : 'Team Achievement'} bg="bg-teal-50"
              icon={<IconPercent />}
              value={perf?.achievement == null ? DNA : `${Math.round(perf.achievement)}%`}
              sub={perf ? `Working ${hms(perf.workingSeconds)}h of ${hms(perf.targetSeconds)}h` : 'Performance data unavailable'}
              spark={data.performanceTrend.map((t) => t.achievement)} />
            <PastelCard href={isAdvisor ? '/sales/my' : '/sales'} label="Sales Achievement" bg="bg-amber-50"
              icon={<IconCheck />}
              value={!data.sales ? DNA : taka(data.sales.revenue)}
              sub={data.sales ? `${num(data.sales.units)} units${data.sales.achievementPct != null ? ` · ${data.sales.achievementPct}% of target` : ''}`
                : mode === 'today' ? 'No sales recorded today yet' : 'Sales data unavailable'}
              spark={salesSpark} />
            <PastelCard href="/kpi/overview" label="Total Lag Hours" bg="bg-rose-50"
              icon={<IconClock />}
              value={perf ? `${hms(perf.lagSeconds)}h` : DNA}
              sub={lagPerDayMin === null ? 'Lag data unavailable' : `Avg ${Math.round(lagPerDayMin)} min / present day`} />
          </div>

          {/* Additional KPI cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Link href={isAdvisor ? '/leads' : '/analytics'} className="block">
              <KpiCard compact label={isAdvisor ? 'My Leads (Overall)' : 'Leads (Overall)'} icon={<IconPhone />}
                iconClass="bg-violet-100 text-violet-700"
                value={data.leads ? num(data.leads.total) : DNA}
                tone={!data.leads ? 'neutral' : data.leads.overdue > 100 ? 'bad' : data.leads.overdue > 0 ? 'warn' : 'good'}
                chip={data.leads ? `${data.leads.conversionRate}% CONV.` : 'NO DATA'}
                subtext={data.leads ? `Purchased ${num(data.leads.purchased)} · Overdue ${num(data.leads.overdue)}` : 'Lead data unavailable'}
                bar={{ pct: data.leads?.conversionRate ?? null }}
                info="Overall lead pipeline, same totals as Potential Lead Management." />
            </Link>
            {scope !== 'viewer' && (
              <Link href="/chat" className="block">
                <KpiCard compact label="Chat Sessions" icon={<IconPhone />} iconClass="bg-cyan-100 text-cyan-700"
                  value={data.chat ? num(data.chat.sessions) : DNA} tone="neutral"
                  chip={data.chat ? 'REVE CHAT' : 'NO DATA'}
                  subtext={data.chat ? `${num(data.chat.visitors)} visitors · ${data.chat.activeAdvisors} advisors active`
                    : isAdvisor ? 'Team chat not shown in advisor view' : 'Chat data unavailable'}
                  sparkline={chatSpark} sparklineCaption="Daily sessions"
                  info="REVE Chat sessions for the selected period." />
              </Link>
            )}
            {scope !== 'viewer' && (
              <Link href="/quality" className="block">
                <KpiCard compact label={isAdvisor ? 'My Quality Avg' : 'Quality Avg'} icon={<IconCheck />}
                  iconClass="bg-emerald-100 text-emerald-700"
                  value={data.quality?.avgScore == null ? DNA : `${data.quality.avgScore}%`}
                  tone={data.quality?.avgScore == null ? 'neutral' : data.quality.avgScore >= 95 ? 'good' : data.quality.avgScore >= 90 ? 'warn' : 'bad'}
                  chip={data.quality ? `${num(data.quality.evaluations)} EVALS` : 'NO DATA'}
                  subtext={data.quality ? `${data.quality.advisorsEvaluated} advisors evaluated` : 'Quality data unavailable'}
                  bar={{ pct: data.quality?.avgScore ?? null, tickPct: 95 }}
                  info="Average QA score for the selected period." />
              </Link>
            )}
            {scope !== 'viewer' && (
              <Link href="/kpi" className="block">
                <KpiCard compact label={isAdvisor ? 'My KPI Score' : 'KPI Average'} icon={<IconPercent />}
                  iconClass="bg-indigo-100 text-indigo-700"
                  value={isAdvisor
                    ? (data.kpi?.myScore == null ? DNA : String(Math.round(data.kpi.myScore)))
                    : (data.kpi?.teamAverage == null ? DNA : `${Math.round(data.kpi.teamAverage)}%`)}
                  tone={!data.kpi ? 'neutral' : isAdvisor
                    ? ((data.kpi.myScore ?? 0) >= 80 ? 'good' : (data.kpi.myScore ?? 0) >= 60 ? 'warn' : 'bad')
                    : ((data.kpi.teamAverage ?? 0) >= 95 ? 'good' : (data.kpi.teamAverage ?? 0) >= 85 ? 'warn' : 'bad')}
                  chip={isAdvisor ? (data.kpi?.myCategory ? `CATEGORY ${data.kpi.myCategory}` : 'NO DATA')
                    : data.kpi?.counts ? `A ${data.kpi.counts.A} · B ${data.kpi.counts.B} · C ${data.kpi.counts.C} · D ${data.kpi.counts.D}` : 'NO DATA'}
                  subtext={data.kpi ? data.kpi.period : mode === 'today' ? 'KPI is monthly — switch to Monthly' : 'KPI holds the current period only'}
                  bar={{ pct: isAdvisor ? data.kpi?.myScore ?? null : data.kpi?.teamAverage ?? null, tickPct: 80 }}
                  info="KPI Performance sheet values, shown as-is." />
              </Link>
            )}
            {perf && (
              <Link href="/kpi/overview" className="block">
                <KpiCard compact label="Login / Logout" icon={<IconCalendar />} iconClass="bg-sky-100 text-sky-700"
                  value={perf.loginPct === null ? DNA : `${Math.round(perf.loginPct)}%`}
                  tone={perf.loginPct === null ? 'neutral' : perf.loginPct >= 95 ? 'good' : perf.loginPct >= 90 ? 'warn' : 'bad'}
                  chip={perf.logoutPct === null ? 'NO DATA' : `LOGOUT ${Math.round(perf.logoutPct)}%`}
                  subtext="Average login compliance"
                  bar={{ pct: perf.loginPct, tickPct: 95 }}
                  info="Average login and logout ratios from raw data." />
              </Link>
            )}
          </div>

          {/* Trend + Attendance donut (reference row) */}
          <div className="grid gap-3 lg:grid-cols-3">
            <Section title="Team Performance Trend" href="/kpi/overview" className="lg:col-span-2">
              {data.performanceTrend.every((t) => t.achievement === null)
                ? <Empty text={mode === 'today' ? 'Trend is available in Monthly view.' : DNA} />
                : (
                  <>
                    <p className="mb-1 text-right text-xs text-slate-500">
                      <span className="font-bold text-sky-300">● Actual</span> achievement % · target 100%
                    </p>
                    <LineChart suffix="%" points={data.performanceTrend.map((t) => ({
                      label: t.label, value: t.achievement,
                    }))} />
                  </>
                )}
            </Section>
            <Section title={mode === 'today' ? 'Attendance Today' : 'Attendance Overview (Month)'} href="/kpi/overview">
              {!data.attendanceMonth ? <Empty text={DNA} /> : (
                <DonutChart centerLabel={mode === 'today' ? 'advisors' : 'advisor-days'} segments={[
                  { label: 'Present', value: data.attendanceMonth.present, color: '#16a34a' },
                  { label: 'Absent', value: data.attendanceMonth.absent, color: '#dc2626' },
                  { label: 'OFF', value: data.attendanceMonth.off, color: '#f59e0b' },
                ]} />
              )}
            </Section>
          </div>

          {/* Ranking Top/Bottom 10 + Live + Attention */}
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-4">
            <Section title="🏆 Advisor Performance Ranking — Top 10" href="/kpi">
              <RankingList rows={data.performanceRanking?.top ?? []} startRank={1} advisor={isAdvisor} my={data.performanceRanking?.my ?? null} total={data.performanceRanking?.totalRanked ?? 0} />
              {data.performanceRanking && (
                <p className="mt-2 text-[11px] leading-snug text-slate-500">{data.performanceRanking.formula}
                  {data.performanceRanking.excluded > 0 && ` ${data.performanceRanking.excluded} advisor(s) excluded (less than 2 scores).`}</p>
              )}
            </Section>

            <Section title="⚠️ Needs Improvement — Bottom 10" href="/kpi">
              <RankingList rows={data.performanceRanking?.bottom ?? []} startRank={Math.max(1, (data.performanceRanking?.totalRanked ?? 10) - 9)} advisor={isAdvisor} my={null} total={data.performanceRanking?.totalRanked ?? 0} bottom />
            </Section>

            <Section title="Live Team Status" href={isAdvisor ? '/activity' : '/activity/live'}>
              {!live ? <Empty text={DNA} /> : isAdvisor ? (
                <div className="text-sm text-slate-200">
                  {live.myActivity ? (
                    <p><span className="font-bold text-emerald-400">● Working now:</span> {live.myActivity.activity}
                      <span className="block text-xs text-slate-500">
                        Running for {durationSince(live.myActivity.startedAt)}
                      </span></p>
                  ) : <p className="text-slate-500">No activity running right now. Start one from My Activity.</p>}
                </div>
              ) : (
                <div>
                  <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700">Working {live.working}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">Break {live.onBreak}</span>
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-700">Meeting {live.inMeeting}</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-slate-400">Not Active {live.notActive}</span>
                  </div>
                  {isTeam && live.active.length > 0 ? (
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-slate-400">
                          <th className="py-1 pr-2 font-semibold">Employee</th>
                          <th className="py-1 pr-2 font-semibold">Current Task</th>
                          <th className="py-1 pr-2 font-semibold">Duration</th>
                          <th className="py-1 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {live.active.slice(0, 6).map((a, i) => {
                          const status = a.status === 'break' ? ['Break', 'bg-amber-100 text-amber-700']
                            : a.status === 'meeting' ? ['Meeting', 'bg-sky-100 text-sky-700']
                            : ['Working', 'bg-emerald-100 text-emerald-700'];
                          return (
                            <tr key={i} className="border-b border-white/5">
                              <td className="max-w-[110px] truncate py-1.5 pr-2 font-semibold text-slate-100">{a.name}</td>
                              <td className="max-w-[100px] truncate py-1.5 pr-2 text-slate-400">{a.activity}</td>
                              <td className="py-1.5 pr-2 text-slate-400">{durationSince(a.startedAt)}</td>
                              <td className="py-1.5">
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${status[1]}`}>{status[0]}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <p className="py-3 text-center text-xs text-slate-400">No advisor is on a tracked activity right now.</p>
                  )}
                  <p className="mt-2 text-[11px] text-slate-400">
                    Last updated {new Date(live.updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · refreshes every minute
                  </p>
                </div>
              )}
            </Section>

            <Section title="Management Attention Required">
              {data.attention.length === 0 ? (
                <Empty text="No exceptions detected for this period. Everything looks healthy." />
              ) : (
                <ul className="space-y-2.5">
                  {data.attention.slice(0, 6).map((a, i) => (
                    <li key={i}>
                      <Link href={a.href} className="flex items-start gap-2.5 text-sm">
                        <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${SEVERITY_PILL[a.severity]}`}>
                          {SEVERITY_LABEL[a.severity]}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold text-slate-100">{a.title}</span>
                          <span className="block truncate text-xs text-slate-500">{a.detail}</span>
                        </span>
                        <span className="shrink-0 text-slate-300">›</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>

          {/* Extra charts */}
          <div className="grid gap-3 lg:grid-cols-2">
            {isTeam && (
              <Section title="Lag Hours by Advisor — Top 10 (Performance Overview)" href="/kpi/overview">
                {data.lagByAdvisor.length === 0 ? <Empty text={DNA} /> : (
                  <HorizontalBarChart compact
                    points={data.lagByAdvisor.map((a) => ({
                      label: a.name,
                      value: Math.round(a.lagSeconds / 60),
                      color: (a.lagPerDaySeconds ?? 0) > 3600 ? '#dc2626'
                        : (a.lagPerDaySeconds ?? 0) > 1800 ? '#f59e0b' : '#16a34a',
                    }))}
                    formatValue={(v) => hms(v * 60)} />
                )}
              </Section>
            )}
            <Section title={isAdvisor ? 'My Sales' : mode === 'today' ? 'Sales Ranking Today' : 'Sales Ranking — This Month (Top 10)'} href={isAdvisor ? '/sales/my' : '/sales'}>
              {!data.sales || data.sales.ranking.length === 0 ? <Empty text={DNA} /> : (
                <ul className="space-y-1.5 text-sm">
                  {data.sales.ranking.map((r, i) => (
                    <li key={`${r.email}-${i}`} className="flex items-center gap-2">
                      <span className="w-6 shrink-0 text-right font-bold text-slate-400">{i + 1}.</span>
                      {isTeam ? (
                        <Link className="min-w-0 flex-1 truncate font-semibold text-slate-100 hover:text-teal-300 hover:underline"
                          href={`/sales/advisor?email=${encodeURIComponent(r.email)}&name=${encodeURIComponent(r.name)}`}>
                          {r.name}
                        </Link>
                      ) : <span className="min-w-0 flex-1 truncate font-semibold text-slate-100">{r.name}</span>}
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${r.zone === 'safe' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                        {r.zone === 'safe' ? 'SAFE' : 'RED'}
                      </span>
                      <span className="shrink-0 font-bold text-white">{r.units} units</span>
                      <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">{taka(r.revenue)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Lead Status" href={isAdvisor ? '/leads' : '/analytics'}>
              {!data.leads || data.leads.status.length === 0 ? <Empty text={DNA} /> : (
                <DonutChart centerLabel="leads" segments={data.leads.status.map((s, i) => ({
                  label: s.label, value: s.value,
                  color: ['#f59e0b', '#16a34a', '#38bdf8', '#7c3aed', '#f97316', '#94a3b8'][i % 6],
                }))} />
              )}
            </Section>
            {!isAdvisor && (
              <Section title="Daily Sales Trend (units)" href="/sales">
                {!data.sales || data.sales.daily.length === 0 ? <Empty text={DNA} /> : (
                  <BarChart points={data.sales.daily.map((d) => ({
                    label: d.date.slice(8), value: d.units, note: d.date,
                  }))} />
                )}
              </Section>
            )}
            {isTeam && (
              <Section title="Daily Chat Sessions" href="/chat/daily">
                {!data.chat || data.chat.daily.length === 0 ? <Empty text={DNA} /> : (
                  <BarChart points={data.chat.daily.map((d) => ({
                    label: d.date.slice(8), value: d.sessions, note: d.date,
                  }))} />
                )}
              </Section>
            )}
          </div>

          {/* Quick Actions + Data Health (reference bottom row) */}
          <div className="grid gap-3 lg:grid-cols-3">
            <Section title="Quick Actions" className="lg:col-span-2">
              <div className="flex flex-wrap gap-2">
                {[
                  ['Employee Directory', '/'],
                  ...(scope !== 'viewer' ? [['KPI Performance', '/kpi'], ['Performance Overview', '/kpi/overview']] : []),
                  ['Sales Performance', isAdvisor ? '/sales/my' : '/sales'],
                  ...(scope !== 'viewer' ? [['Lead Management', '/leads']] : [['Lead Analytics', '/analytics']]),
                  ...(scope !== 'viewer' ? [['Live Team Activity', '/activity/live'], ['Team Roster', '/roster'], ['Activity Reports', '/activity/reports']] : []),
                  ...(isTeam ? [['Swap Approval', '/roster/swap/approvals']] : []),
                  ...(isAdvisor ? [['My Activity', '/activity'], ['My Roster', '/roster/my']] : []),
                ].map(([label, href]) => (
                  <Link key={label} href={href}
                    className="rounded-xl border border-white/10 bg-white/[0.05] px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-teal-400/50 hover:text-teal-300">
                    {label}
                  </Link>
                ))}
              </div>
            </Section>
            <Section title="Data Health">
              <ul className="space-y-1.5 text-xs text-slate-400">
                <li><span className="font-bold text-emerald-400">✓</span> Portal data loaded ·{' '}
                  {new Date(data.generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</li>
                <li><span className="font-bold text-emerald-400">✓</span> Sales data latest date:{' '}
                  {data.sales?.latestDataDate ?? DNA}</li>
                <li><span className="font-bold text-emerald-400">✓</span> Cached up to 5 minutes (database quota safe)</li>
              </ul>
              <UiSdkButton variant="unstyled" size="unstyled" type="button" aria-label="Refresh data"
                onClick={() => load()}
                className="mt-3 rounded-full border border-teal-400/60 px-3 py-1 text-xs font-bold text-teal-300">
                Refresh Data
              </UiSdkButton>
              <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
                <IconAlert /> Refresh re-reads the cached dashboard; source data updates on its own sync cycle.
              </p>
            </Section>
          </div>
        </>
      )}
    </div>
  );
}
