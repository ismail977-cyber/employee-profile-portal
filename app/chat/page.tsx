'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Chat Performance — Overall Chat Overview (Phase 3).
// Data: /api/chat-overview -> Supabase RPC over chat_sessions
// (raw_data mirror, December 2026 onwards, auto-synced every 15 min).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, DonutChart, LineChart, shortDate } from '@/components/charts';
import type {
  ChatFilterOptions,
  ChatKpis,
  ChatOverview,
} from '@/lib/chat-analytics';

interface ApiData {
  current: ChatOverview;
  previousKpis: ChatKpis;
  previousPeriod: { from: string; to: string };
  options: ChatFilterOptions;
}

const CHANNEL_COLORS: Record<string, string> = {
  WHATSAPP: '#25d366',
  FACEBOOK: '#1877f2',
  WEB: '#f59e0b',
};
const DEPT_COLORS = ['#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#64748b', '#ec4899'];

function fmt(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('en-GB');
}

function fmtDuration(sec: number | null | undefined): string {
  if (sec == null) return '—';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}

function dhakaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}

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
      const first = today.slice(0, 8) + '01';
      const prevTo = shiftDate(first, -1);
      return { from: prevTo.slice(0, 8) + '01', to: prevTo };
    }
    default: return { from: '2026-12-01', to: today };
  }
}

function pctChange(cur: number | null, prev: number | null): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

function Kpi({
  label, value, change, goodWhenUp, info,
}: {
  label: string;
  value: string;
  change: number | null;
  goodWhenUp: boolean;
  info: string;
}) {
  const good = change == null || change === 0 ? null : (change > 0) === goodWhenUp;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" title={info}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      {change == null ? (
        <p className="mt-1 text-xs text-slate-400">No previous-period data</p>
      ) : (
        <p className={`mt-1 text-xs font-medium ${good ? 'text-emerald-600' : good === false ? 'text-red-600' : 'text-slate-500'}`}>
          {change > 0 ? '▲' : change < 0 ? '▼' : '—'} {Math.abs(change)}% vs previous period
        </p>
      )}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

export default function ChatOverviewPage() {
  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(() => presetRange('month').from);
  const [to, setTo] = useState(() => presetRange('month').to);
  const [agent, setAgent] = useState('');
  const [department, setDepartment] = useState('');
  const [channel, setChannel] = useState('');
  const [subChannel, setSubChannel] = useState('');
  const [data, setData] = useState<ApiData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ from, to });
    if (agent) qs.set('agent', agent);
    if (department) qs.set('department', department);
    if (channel) qs.set('channel', channel);
    if (subChannel) qs.set('subChannel', subChannel);
    try {
      const res = await fetch(`/api/chat-overview?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load chat data.');
      setData(json.data);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [from, to, agent, department, channel, subChannel]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const reset = () => {
    setAgent(''); setDepartment(''); setChannel(''); setSubChannel('');
    applyPreset('month');
  };

  const k = data?.current.kpis;
  const pk = data?.previousKpis;
  const daily = data?.current.daily ?? [];
  const hourly = useMemo(() => {
    const map = new Map((data?.current.hourly ?? []).map((h) => [h.hour, h.sessions]));
    return Array.from({ length: 24 }, (_, h) => ({
      label: `${h}:00`,
      value: map.get(h) ?? 0,
    }));
  }, [data]);

  const selectCls =
    'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Overall Chat Overview</h1>
          <p className="text-sm text-slate-500">
            Digital Team chat performance · {from} to {to} (Asia/Dhaka)
            {data?.options.last_synced_at && (
              <> · Last synced {new Date(data.options.last_synced_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</>
            )}
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={load} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Refresh
        </UiSdkButton>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {([
          ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 Days'],
          ['30d', 'Last 30 Days'], ['month', 'This Month'],
          ['prevMonth', 'Previous Month'], ['custom', 'Custom'],
        ] as [Preset, string][]).map(([p, label]) => (
          <UiSdkButton variant="unstyled" size="unstyled"
            key={p}
            onClick={() => applyPreset(p)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${preset === p ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            {label}
          </UiSdkButton>
        ))}
        <UiSdkDatePicker value={from} min="2026-12-01"
          onChange={(e) => { setPreset('custom'); setFrom(e.target.value); }} className={selectCls} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to}
          onChange={(e) => { setPreset('custom'); setTo(e.target.value); }} className={selectCls} />
        <UiSdkSelect value={agent} onChange={(e) => setAgent(e.target.value)} className={selectCls}>
          <option value="">All Advisors</option>
          {(data?.options.agents ?? []).map((a) => <option key={a} value={a}>{a}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={department} onChange={(e) => setDepartment(e.target.value)} className={selectCls}>
          <option value="">All Departments</option>
          {(data?.options.departments ?? []).map((d) => <option key={d} value={d}>{d}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
          <option value="">All Channels</option>
          {(data?.options.channels ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={subChannel} onChange={(e) => setSubChannel(e.target.value)} className={selectCls}>
          <option value="">All Sub-Channels</option>
          {(data?.options.sub_channels ?? []).map((s) => (
            <option key={s} value={s}>{s.length > 40 ? s.slice(0, 40) + '…' : s}</option>
          ))}
        </UiSdkSelect>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={reset} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700">
          Reset Filters
        </UiSdkButton>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      )}
      {loading && !data && <p className="text-sm text-slate-500">Loading chat performance…</p>}

      {k && pk && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Total Sessions" value={fmt(k.total_sessions)}
              change={pctChange(k.total_sessions, pk.total_sessions)} goodWhenUp
              info="Distinct chat session IDs in the selected period." />
            <Kpi label="Unique Visitors" value={fmt(k.unique_visitors)}
              change={pctChange(k.unique_visitors, pk.unique_visitors)} goodWhenUp
              info="Distinct visitor contacts in the selected period." />
            <Kpi label="User Messages" value={fmt(k.user_messages)}
              change={pctChange(k.user_messages, pk.user_messages)} goodWhenUp
              info="Sum of visitor messages across sessions." />
            <Kpi label="Advisor Messages" value={fmt(k.advisor_messages)}
              change={pctChange(k.advisor_messages, pk.advisor_messages)} goodWhenUp
              info="Sum of advisor messages across sessions." />
            <Kpi label="Avg Chat Duration" value={fmtDuration(k.avg_duration_sec)}
              change={pctChange(k.avg_duration_sec, pk.avg_duration_sec)} goodWhenUp={false}
              info="Average last chat duration per session." />
            <Kpi label="Avg Wait Time" value={fmtDuration(k.avg_wait_sec)}
              change={pctChange(k.avg_wait_sec, pk.avg_wait_sec)} goodWhenUp={false}
              info="Average visitor wait time before assignment." />
            <Kpi label="Avg First Response" value={fmtDuration(k.avg_frt_sec)}
              change={pctChange(k.avg_frt_sec, pk.avg_frt_sec)} goodWhenUp={false}
              info="Average first response time." />
            <Kpi label="Avg Initial Response" value={fmtDuration(k.avg_irt_sec)}
              change={pctChange(k.avg_irt_sec, pk.avg_irt_sec)} goodWhenUp={false}
              info="Average initial response time." />
            <Kpi label="Messages / Session"
              value={k.total_sessions ? ((k.user_messages + k.advisor_messages) / k.total_sessions).toFixed(1) : '—'}
              change={null} goodWhenUp
              info="(User + advisor messages) ÷ sessions." />
            <Kpi label="Active Advisors" value={fmt(k.active_advisors)}
              change={pctChange(k.active_advisors, pk.active_advisors)} goodWhenUp
              info="Advisors with at least one session." />
            <Kpi label="Active Channels" value={fmt(k.active_channels)}
              change={null} goodWhenUp info="Channels with sessions in the period." />
            <Kpi label="Total Chat Duration" value={fmtDuration(k.total_duration_sec)}
              change={pctChange(k.total_duration_sec, pk.total_duration_sec)} goodWhenUp
              info="Sum of chat durations across sessions." />
          </div>

          {k.total_sessions === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No chat sessions in the selected period/filters. Data starts from 1 Dec 2026.
            </div>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Day-wise Total Chat Sessions">
                  <LineChart points={daily.map((d) => ({ label: shortDate(d.date), value: d.sessions }))} />
                </Card>
                <Card title="Daily Unique Visitors">
                  <LineChart points={daily.map((d) => ({ label: shortDate(d.date), value: d.unique_visitors }))} />
                </Card>
                <Card title="Channel-wise Chat Distribution">
                  <DonutChart centerLabel="sessions"
                    segments={(data?.current.channels ?? []).map((c) => ({
                      label: c.channel, value: c.sessions,
                      color: CHANNEL_COLORS[c.channel] ?? '#64748b',
                    }))} />
                </Card>
                <Card title="Department-wise Chat Distribution">
                  <DonutChart centerLabel="sessions"
                    segments={(data?.current.departments ?? []).map((d, i) => ({
                      label: d.department, value: d.sessions,
                      color: DEPT_COLORS[i % DEPT_COLORS.length],
                    }))} />
                </Card>
                <Card title="User vs Advisor Messages (daily total)">
                  <BarChart points={daily.map((d) => ({
                    label: shortDate(d.date),
                    value: d.user_messages + d.advisor_messages,
                    note: `User ${fmt(d.user_messages)} · Advisor ${fmt(d.advisor_messages)}`,
                  }))} />
                </Card>
                <Card title="Hourly Chat Volume (request hour)">
                  <BarChart points={hourly} />
                </Card>
                <Card title="Chat Duration Trend (avg)">
                  <LineChart formatValue={(v) => fmtDuration(v)}
                    points={daily.map((d) => ({ label: shortDate(d.date), value: d.avg_duration_sec }))} />
                </Card>
                <Card title="Average Wait Time Trend">
                  <LineChart formatValue={(v) => fmtDuration(v)}
                    points={daily.map((d) => ({ label: shortDate(d.date), value: d.avg_wait_sec }))} />
                </Card>
              </div>

              <Card title="Channel Comparison">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2 pr-3">Channel</th>
                        <th className="py-2 pr-3 text-right">Sessions</th>
                        <th className="py-2 pr-3 text-right">Unique Visitors</th>
                        <th className="py-2 pr-3 text-right">User Msg</th>
                        <th className="py-2 pr-3 text-right">Advisor Msg</th>
                        <th className="py-2 pr-3 text-right">Avg Duration</th>
                        <th className="py-2 pr-3 text-right">Avg Wait</th>
                        <th className="py-2 text-right">Avg First Response</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data?.current.channels ?? []).map((c) => (
                        <tr key={c.channel} className="border-b border-slate-100">
                          <td className="py-2 pr-3 font-medium text-slate-800">{c.channel}</td>
                          <td className="py-2 pr-3 text-right">{fmt(c.sessions)}</td>
                          <td className="py-2 pr-3 text-right">{fmt(c.unique_visitors)}</td>
                          <td className="py-2 pr-3 text-right">{fmt(c.user_messages)}</td>
                          <td className="py-2 pr-3 text-right">{fmt(c.advisor_messages)}</td>
                          <td className="py-2 pr-3 text-right">{fmtDuration(c.avg_duration_sec)}</td>
                          <td className="py-2 pr-3 text-right">{fmtDuration(c.avg_wait_sec)}</td>
                          <td className="py-2 text-right">{fmtDuration(c.avg_frt_sec)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
