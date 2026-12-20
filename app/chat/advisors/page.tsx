'use client';
import { Select as UiSdkSelect } from '@/components/ui/select';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Input as UiSdkInput } from '@/components/ui/input';
import { Textarea as UiSdkTextarea } from '@/components/ui/textarea';


// Chat Performance — Advisor Performance (Phase 4).
// Default: All Advisors comparison table ONLY (no individual KPI
// cards/charts). Selecting an advisor shows their KPI cards, charts,
// session report, insights and (TL-only) coaching feedback.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, DonutChart, LineChart, shortDate } from '@/components/charts';
import type { ChatAgent, ChatFilterOptions } from '@/lib/chat-analytics';

interface Detail {
  kpis: Record<string, number | null>;
  daily: any[];
  channels: { channel: string; sessions: number }[];
  departments: { department: string; sessions: number }[];
  tags: { tag: string; sessions: number }[];
  hourly: { hour: number; sessions: number }[];
}

const CHANNEL_COLORS: Record<string, string> = {
  WHATSAPP: '#25d366', FACEBOOK: '#1877f2', WEB: '#f59e0b',
};
const TAG_COLORS = ['#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899', '#64748b',
  '#f43f5e', '#14b8a6', '#a855f7', '#eab308', '#3b82f6', '#84cc16'];

const fmt = (n: number | null | undefined) =>
  n == null ? '—' : Number(n).toLocaleString('en-GB');
function fmtDuration(sec: number | null | undefined): string {
  if (sec == null) return '—';
  const s = Math.round(Number(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}
const dhakaToday = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
function shiftDate(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'prevMonth' | 'custom';
function presetRange(p: Preset): { from: string; to: string } {
  const today = dhakaToday();
  switch (p) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const y = shiftDate(today, -1); return { from: y, to: y }; }
    case '7d': return { from: shiftDate(today, -6), to: today };
    case '30d': return { from: shiftDate(today, -29), to: today };
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    case 'prevMonth': {
      const prevTo = shiftDate(today.slice(0, 8) + '01', -1);
      return { from: prevTo.slice(0, 8) + '01', to: prevTo };
    }
    default: return { from: '2026-12-01', to: today };
  }
}
function pct(cur: any, prev: any): number | null {
  if (cur == null || prev == null || Number(prev) === 0) return null;
  return Math.round(((Number(cur) - Number(prev)) / Number(prev)) * 1000) / 10;
}
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) =>
    r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const selectCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';
const cardCls = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';

function Kpi({ label, value, change, goodWhenUp, info }: {
  label: string; value: string; change: number | null;
  goodWhenUp: boolean; info: string;
}) {
  const good = change == null || change === 0 ? null : (change > 0) === goodWhenUp;
  return (
    <div className={cardCls} title={info}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      {change == null
        ? <p className="mt-1 text-xs text-slate-400">No previous-period data</p>
        : <p className={`mt-1 text-xs font-medium ${good ? 'text-emerald-600' : good === false ? 'text-red-600' : 'text-slate-500'}`}>
            {change > 0 ? '▲' : change < 0 ? '▼' : '—'} {Math.abs(change)}% vs previous period
          </p>}
    </div>
  );
}

type SortKey = keyof ChatAgent;

export default function AdvisorPerformancePage() {
  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(() => presetRange('month').from);
  const [to, setTo] = useState(() => presetRange('month').to);
  const [agent, setAgent] = useState(''); // '' = All Advisors
  const [channel, setChannel] = useState('');
  const [department, setDepartment] = useState('');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('sessions');
  const [sortDir, setSortDir] = useState(-1);
  const [page, setPage] = useState(1);

  const [agents, setAgents] = useState<ChatAgent[]>([]);
  const [options, setOptions] = useState<ChatFilterOptions | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [prevKpis, setPrevKpis] = useState<any>(null);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [canCoach, setCanCoach] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionsTotal, setSessionsTotal] = useState(0);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionSearch, setSessionSearch] = useState('');

  const [fb, setFb] = useState({ strengths: '', improvementAreas: '', coachingNotes: '', followUpDate: '', reviewStatus: 'Open' });
  const [fbMsg, setFbMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const qs = new URLSearchParams({ from, to });
    if (channel) qs.set('channel', channel);
    if (department) qs.set('department', department);
    if (agent) qs.set('agent', agent);
    try {
      const res = await fetch(`/api/chat-advisors?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load.');
      if (agent) {
        setDetail(json.data.detail);
        setPrevKpis(json.data.previousKpis);
        setFeedback(json.data.feedback ?? []);
        setCanCoach(Boolean(json.data.canCoach));
      } else {
        setAgents(json.data.agents ?? []);
        setOptions(json.data.options ?? null);
        setDetail(null);
      }
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally { setLoading(false); }
  }, [from, to, agent, channel, department]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); setSessionPage(1); }, [agent, from, to, channel, department, search]);

  const loadSessions = useCallback(async () => {
    if (!agent) return;
    const qs = new URLSearchParams({
      from, to, agent, sessions: '1', page: String(sessionPage),
    });
    if (channel) qs.set('channel', channel);
    if (sessionSearch) qs.set('search', sessionSearch);
    const res = await fetch(`/api/chat-advisors?${qs.toString()}`);
    const json = await res.json();
    if (json.ok) {
      setSessions(json.data.rows ?? []);
      setSessionsTotal(json.data.total ?? 0);
    }
  }, [agent, from, to, channel, sessionPage, sessionSearch]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') { const r = presetRange(p); setFrom(r.from); setTo(r.to); }
  };

  const visibleAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = agents.filter((a) => !q || (a.agent || '').toLowerCase().includes(q));
    return [...rows].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (typeof av === 'string') return sortDir * av.localeCompare(String(bv));
      return sortDir * (Number(av ?? -1) - Number(bv ?? -1));
    });
  }, [agents, search, sortKey, sortDir]);

  const pageRows = visibleAgents.slice((page - 1) * 15, page * 15);
  const totalPages = Math.max(1, Math.ceil(visibleAgents.length / 15));

  const exportAll = () => downloadCsv(`advisor-chat-performance-${from}-to-${to}.csv`, [
    ['Rank', 'Advisor', 'Total Chat Count', 'Unique Visitors', 'User Messages',
     'Advisor Messages', 'Avg Chat Duration (sec)', 'Avg Wait (sec)',
     'Avg First Response (sec)', 'Avg Initial Response (sec)',
     'Total Snooze (sec)', 'Avg Messages per Session'],
    ...visibleAgents.map((a, i) => [i + 1, a.agent, a.sessions, a.unique_visitors,
      a.user_messages, a.advisor_messages, a.avg_duration_sec ?? '',
      a.avg_wait_sec ?? '', a.avg_frt_sec ?? '', a.avg_irt_sec ?? '',
      a.total_snooze_sec,
      a.sessions ? ((a.user_messages + a.advisor_messages) / a.sessions).toFixed(2) : '']),
  ]);

  const saveFeedback = async () => {
    setFbMsg('');
    const res = await fetch('/api/chat-advisors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent, ...fb }),
    });
    const json = await res.json();
    if (json.ok) {
      setFbMsg('Feedback saved.');
      setFb({ strengths: '', improvementAreas: '', coachingNotes: '', followUpDate: '', reviewStatus: 'Open' });
      load();
    } else setFbMsg(json.error || 'Save failed.');
  };

  const k = detail?.kpis;
  const insights = useMemo(() => {
    if (!detail || !k) return [];
    const out: string[] = [];
    const vol = pct(k.total_sessions, prevKpis?.total_sessions);
    if (vol != null) out.push(`Chat volume ${vol >= 0 ? 'increased' : 'decreased'} ${Math.abs(vol)}% vs the previous period (${fmt(k.total_sessions)} sessions).`);
    const frt = pct(k.avg_frt_sec, prevKpis?.avg_frt_sec);
    if (frt != null) out.push(`Average first response time ${frt <= 0 ? 'improved' : 'increased'} ${Math.abs(frt)}% (now ${fmtDuration(k.avg_frt_sec)}).`);
    const wait = pct(k.avg_wait_sec, prevKpis?.avg_wait_sec);
    if (wait != null) out.push(`Average waiting time ${wait <= 0 ? 'improved' : 'increased'} ${Math.abs(wait)}% (now ${fmtDuration(k.avg_wait_sec)}).`);
    const topCh = detail.channels[0];
    if (topCh && Number(k.total_sessions) > 0) {
      out.push(`${topCh.channel} accounted for ${Math.round((topCh.sessions / Number(k.total_sessions)) * 100)}% of sessions.`);
    }
    const topTag = detail.tags[0];
    if (topTag) out.push(`Most frequent chat tag: "${topTag.tag}" (${fmt(topTag.sessions)} sessions).`);
    const busiest = [...detail.hourly].sort((a, b) => b.sessions - a.sessions)[0];
    if (busiest) out.push(`Busiest request hour: ${busiest.hour}:00 (${fmt(busiest.sessions)} sessions).`);
    if (Number(k.total_sessions) > 0) {
      out.push(`Average messages per session: ${((Number(k.user_messages) + Number(k.advisor_messages)) / Number(k.total_sessions)).toFixed(1)}.`);
    }
    return out;
  }, [detail, k, prevKpis]);

  const th = (label: string, key: SortKey, numeric = true) => (
    <th key={key} className={`cursor-pointer select-none py-2 pr-3 ${numeric ? 'text-right' : ''}`}
      onClick={() => {
        if (sortKey === key) setSortDir(-sortDir);
        else { setSortKey(key); setSortDir(-1); }
      }}>
      {label}{sortKey === key ? (sortDir === -1 ? ' ↓' : ' ↑') : ''}
    </th>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Advisor Performance</h1>
        <p className="text-sm text-slate-500">
          {agent ? `${agent} · ` : 'All Advisors · '}{from} to {to} (Asia/Dhaka)
        </p>
      </div>

      <div className={`flex flex-wrap items-center gap-2 ${cardCls}`}>
        <UiSdkSelect value={agent} onChange={(e) => setAgent(e.target.value)}
          className="min-w-56 rounded-lg border-2 border-slate-900 bg-white px-3 py-2 text-sm font-semibold text-slate-900">
          <option value="">All Advisors</option>
          {(options?.agents ?? agents.map((a) => a.agent)).map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
        {agent && (
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setAgent('')}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">
            Reset Selection
          </UiSdkButton>
        )}
        {([
          ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 Days'],
          ['30d', 'Last 30 Days'], ['month', 'This Month'],
          ['prevMonth', 'Previous Month'], ['custom', 'Custom'],
        ] as [Preset, string][]).map(([p, label]) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={p} onClick={() => applyPreset(p)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${preset === p ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {label}
          </UiSdkButton>
        ))}
        <UiSdkDatePicker value={from} min="2026-12-01" className={selectCls}
          onChange={(e) => { setPreset('custom'); setFrom(e.target.value); }} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} className={selectCls}
          onChange={(e) => { setPreset('custom'); setTo(e.target.value); }} />
        <UiSdkSelect value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
          <option value="">All Channels</option>
          {(options?.channels ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={department} onChange={(e) => setDepartment(e.target.value)} className={selectCls}>
          <option value="">All Departments</option>
          {(options?.departments ?? []).map((d) => <option key={d} value={d}>{d}</option>)}
        </UiSdkSelect>
      </div>

      {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      {!agent && (
        <section className={cardCls}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">
              All Advisor Chat Performance ({visibleAgents.length} advisors)
            </h2>
            <div className="flex gap-2">
              <UiSdkInput value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search advisor…" className={selectCls} />
              <UiSdkButton variant="unstyled" size="unstyled" onClick={exportAll}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
                Export CSV
              </UiSdkButton>
            </div>
          </div>
          <p className="mb-2 text-xs text-slate-500">
            Ranked by the selected column. Chat count shows workload, not quality —
            read it with response-time and engagement metrics.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Rank</th>
                  {th('Advisor Name', 'agent', false)}
                  {th('Total Chat Count', 'sessions')}
                  {th('Unique Visitors', 'unique_visitors')}
                  {th('User Messages', 'user_messages')}
                  {th('Advisor Messages', 'advisor_messages')}
                  {th('Avg Chat Duration', 'avg_duration_sec')}
                  {th('Avg Wait Time', 'avg_wait_sec')}
                  {th('Avg First Response', 'avg_frt_sec')}
                  {th('Avg Initial Response', 'avg_irt_sec')}
                  {th('Total Snooze', 'total_snooze_sec')}
                  <th className="py-2 text-right">Avg Msg / Session</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((a, i) => (
                  <tr key={a.agent}
                    className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                    onClick={() => setAgent(a.agent)}>
                    <td className="py-2 pr-3 text-slate-500">{(page - 1) * 15 + i + 1}</td>
                    <td className="py-2 pr-3 font-medium text-slate-800">
                      {a.agent}
                      {(a as any).employee_id && (
                        <span className="block text-xs font-normal text-slate-500">
                          {(a as any).employee_name} · {(a as any).employee_id}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold">{fmt(a.sessions)}</td>
                    <td className="py-2 pr-3 text-right">{fmt(a.unique_visitors)}</td>
                    <td className="py-2 pr-3 text-right">{fmt(a.user_messages)}</td>
                    <td className="py-2 pr-3 text-right">{fmt(a.advisor_messages)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(a.avg_duration_sec)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(a.avg_wait_sec)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(a.avg_frt_sec)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(a.avg_irt_sec)}</td>
                    <td className="py-2 pr-3 text-right">{fmtDuration(a.total_snooze_sec)}</td>
                    <td className="py-2 text-right">
                      {a.sessions ? ((a.user_messages + a.advisor_messages) / a.sessions).toFixed(1) : '—'}
                    </td>
                  </tr>
                ))}
                {pageRows.length === 0 && !loading && (
                  <tr><td colSpan={12} className="py-6 text-center text-slate-500">
                    No advisor data in the selected period/filters.
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
            <span>Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <UiSdkButton variant="unstyled" size="unstyled" disabled={page <= 1} onClick={() => setPage(page - 1)}
                className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</UiSdkButton>
              <UiSdkButton variant="unstyled" size="unstyled" disabled={page >= totalPages} onClick={() => setPage(page + 1)}
                className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40">Next</UiSdkButton>
            </div>
          </div>
        </section>
      )}

      {agent && detail && k && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Kpi label="Total Chat Sessions" value={fmt(k.total_sessions)}
              change={pct(k.total_sessions, prevKpis?.total_sessions)} goodWhenUp
              info="Distinct session IDs handled." />
            <Kpi label="Unique Visitors" value={fmt(k.unique_visitors)}
              change={pct(k.unique_visitors, prevKpis?.unique_visitors)} goodWhenUp
              info="Distinct visitor contacts handled." />
            <Kpi label="User Messages" value={fmt(k.user_messages)}
              change={pct(k.user_messages, prevKpis?.user_messages)} goodWhenUp
              info="Visitor messages received." />
            <Kpi label="Advisor Messages" value={fmt(k.advisor_messages)}
              change={pct(k.advisor_messages, prevKpis?.advisor_messages)} goodWhenUp
              info="Messages sent by the advisor." />
            <Kpi label="Avg Chat Duration" value={fmtDuration(k.avg_duration_sec)}
              change={pct(k.avg_duration_sec, prevKpis?.avg_duration_sec)} goodWhenUp={false}
              info="Average last chat duration." />
            <Kpi label="Avg Wait Time" value={fmtDuration(k.avg_wait_sec)}
              change={pct(k.avg_wait_sec, prevKpis?.avg_wait_sec)} goodWhenUp={false}
              info="Average visitor wait before assignment." />
            <Kpi label="Avg First Response" value={fmtDuration(k.avg_frt_sec)}
              change={pct(k.avg_frt_sec, prevKpis?.avg_frt_sec)} goodWhenUp={false}
              info="Average first response time." />
            <Kpi label="Avg Initial Response" value={fmtDuration(k.avg_irt_sec)}
              change={pct(k.avg_irt_sec, prevKpis?.avg_irt_sec)} goodWhenUp={false}
              info="Average initial response time." />
            <Kpi label="Avg Msg / Session"
              value={Number(k.total_sessions) ? ((Number(k.user_messages) + Number(k.advisor_messages)) / Number(k.total_sessions)).toFixed(1) : '—'}
              change={null} goodWhenUp info="(User + advisor messages) ÷ sessions." />
            <Kpi label="Total Snooze" value={fmtDuration(k.total_snooze_sec)}
              change={pct(k.total_snooze_sec, prevKpis?.total_snooze_sec)} goodWhenUp={false}
              info="Total snooze duration." />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Chat Count Trend</h2>
              <LineChart points={detail.daily.map((d) => ({ label: shortDate(d.date), value: d.sessions }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">User vs Advisor Messages (daily total)</h2>
              <BarChart points={detail.daily.map((d) => ({
                label: shortDate(d.date),
                value: d.user_messages + d.advisor_messages,
                note: `User ${fmt(d.user_messages)} · Advisor ${fmt(d.advisor_messages)}`,
              }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Chat Duration Analysis (avg)</h2>
              <LineChart formatValue={(v) => fmtDuration(v)}
                points={detail.daily.map((d) => ({ label: shortDate(d.date), value: d.avg_duration_sec }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">First Response Time Trend (avg)</h2>
              <LineChart formatValue={(v) => fmtDuration(v)}
                points={detail.daily.map((d) => ({ label: shortDate(d.date), value: d.avg_frt_sec }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Waiting Time Trend (avg)</h2>
              <LineChart formatValue={(v) => fmtDuration(v)}
                points={detail.daily.map((d) => ({ label: shortDate(d.date), value: d.avg_wait_sec }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Hourly Chat Volume</h2>
              <BarChart points={Array.from({ length: 24 }, (_, h) => ({
                label: `${h}:00`,
                value: detail.hourly.find((x) => x.hour === h)?.sessions ?? 0,
              }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Channel-wise Chat Distribution</h2>
              <DonutChart centerLabel="sessions" segments={detail.channels.map((c) => ({
                label: c.channel, value: c.sessions,
                color: CHANNEL_COLORS[c.channel] ?? '#64748b',
              }))} />
            </section>
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">Chat Tag Distribution (top 12)</h2>
              {detail.tags.length === 0
                ? <p className="text-sm text-slate-500">No tagged sessions in this period.</p>
                : <DonutChart centerLabel="sessions" segments={detail.tags.map((t, i) => ({
                    label: t.tag, value: t.sessions,
                    color: TAG_COLORS[i % TAG_COLORS.length],
                  }))} />}
            </section>
          </div>

          <section className={cardCls}>
            <h2 className="mb-2 text-sm font-semibold text-slate-800">Performance Insights</h2>
            {insights.length === 0
              ? <p className="text-sm text-slate-500">Not enough data for insights in this period.</p>
              : <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {insights.map((s, i) => <li key={i}>{s}</li>)}
                </ul>}
            <p className="mt-2 text-xs text-slate-400">
              Evidence-based observations only — a single metric does not define performance.
            </p>
          </section>

          <section className={cardCls}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-800">
                Detailed Chat Report ({fmt(sessionsTotal)} sessions)
              </h2>
              <UiSdkInput value={sessionSearch}
                onChange={(e) => { setSessionSearch(e.target.value); setSessionPage(1); }}
                placeholder="Search visitor / session ID…" className={selectCls} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-3">Session ID</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Channel</th>
                    <th className="py-2 pr-3">Visitor</th>
                    <th className="py-2 pr-3">Request</th>
                    <th className="py-2 pr-3 text-right">Duration</th>
                    <th className="py-2 pr-3 text-right">User Msg</th>
                    <th className="py-2 pr-3 text-right">Advisor Msg</th>
                    <th className="py-2 pr-3 text-right">First Resp</th>
                    <th className="py-2 pr-3 text-right">Wait</th>
                    <th className="py-2">Tag</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.source_session_id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 text-slate-500">{s.source_session_id}</td>
                      <td className="py-2 pr-3">{s.session_date}</td>
                      <td className="py-2 pr-3">{s.channel_type ?? '—'}</td>
                      <td className="py-2 pr-3">{s.visitor_name ?? '—'}</td>
                      <td className="py-2 pr-3">
                        {s.chat_request_time
                          ? new Date(s.chat_request_time).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })
                          : '—'}
                      </td>
                      <td className="py-2 pr-3 text-right">{fmtDuration(s.duration_sec)}</td>
                      <td className="py-2 pr-3 text-right">{fmt(s.user_messages)}</td>
                      <td className="py-2 pr-3 text-right">{fmt(s.advisor_messages)}</td>
                      <td className="py-2 pr-3 text-right">{fmtDuration(s.frt_sec)}</td>
                      <td className="py-2 pr-3 text-right">{fmtDuration(s.wait_sec)}</td>
                      <td className="py-2">{s.tag ?? '—'}</td>
                    </tr>
                  ))}
                  {sessions.length === 0 && (
                    <tr><td colSpan={11} className="py-6 text-center text-slate-500">
                      No sessions match.
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
              <span>Page {sessionPage} of {Math.max(1, Math.ceil(sessionsTotal / 25))}</span>
              <div className="flex gap-2">
                <UiSdkButton variant="unstyled" size="unstyled" disabled={sessionPage <= 1} onClick={() => setSessionPage(sessionPage - 1)}
                  className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40">Previous</UiSdkButton>
                <UiSdkButton variant="unstyled" size="unstyled" disabled={sessionPage * 25 >= sessionsTotal}
                  onClick={() => setSessionPage(sessionPage + 1)}
                  className="rounded-lg border border-slate-300 px-3 py-1 disabled:opacity-40">Next</UiSdkButton>
              </div>
            </div>
          </section>

          {canCoach && (
            <section className={cardCls}>
              <h2 className="mb-3 text-sm font-semibold text-slate-800">
                Team Leader Feedback & Coaching Record
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-sm text-slate-600">Performance Strengths
                  <UiSdkTextarea value={fb.strengths} rows={3}
                    onChange={(e) => setFb({ ...fb, strengths: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm text-slate-600">Improvement Areas
                  <UiSdkTextarea value={fb.improvementAreas} rows={3}
                    onChange={(e) => setFb({ ...fb, improvementAreas: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm text-slate-600 md:col-span-2">Coaching Notes
                  <UiSdkTextarea value={fb.coachingNotes} rows={3}
                    onChange={(e) => setFb({ ...fb, coachingNotes: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm text-slate-600">Follow-up Date
                  <UiSdkDatePicker value={fb.followUpDate}
                    onChange={(e) => setFb({ ...fb, followUpDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm text-slate-600">Review Status
                  <UiSdkSelect value={fb.reviewStatus}
                    onChange={(e) => setFb({ ...fb, reviewStatus: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-2">
                    <option>Open</option><option>In Progress</option><option>Completed</option>
                  </UiSdkSelect>
                </label>
              </div>
              <UiSdkButton variant="unstyled" size="unstyled" onClick={saveFeedback}
                className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">
                Save Feedback
              </UiSdkButton>
              {fbMsg && <span className="ml-3 text-sm text-slate-600">{fbMsg}</span>}
              {feedback.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h3 className="text-sm font-semibold text-slate-700">Feedback History</h3>
                  {feedback.map((f) => (
                    <div key={f.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                      <p className="font-medium text-slate-800">
                        {f.feedback_date} · {f.review_status}
                        {f.follow_up_date ? ` · Follow-up ${f.follow_up_date}` : ''}
                      </p>
                      {f.strengths && <p className="mt-1"><b>Strengths:</b> {f.strengths}</p>}
                      {f.improvement_areas && <p className="mt-1"><b>Improvement:</b> {f.improvement_areas}</p>}
                      {f.coaching_notes && <p className="mt-1"><b>Notes:</b> {f.coaching_notes}</p>}
                      <p className="mt-1 text-xs text-slate-400">
                        By {f.created_by} · {new Date(f.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
