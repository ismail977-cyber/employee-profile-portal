'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';


// Chat Performance — Executive Dashboard (Phase 7).
// Summary KPIs vs previous period, top advisors, channel mix,
// print/PDF + CSV export. Data: /api/chat-overview.
import { useCallback, useEffect, useState } from 'react';
import { DonutChart, LineChart, shortDate } from '@/components/charts';

const CHANNEL_COLORS: Record<string, string> = {
  WHATSAPP: '#25d366', FACEBOOK: '#1877f2', WEB: '#f59e0b',
};
const fmt = (n: any) => (n == null ? '—' : Number(n).toLocaleString('en-GB'));
function fmtDuration(sec: any): string {
  if (sec == null) return '—';
  const s = Math.round(Number(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const cardCls = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const selectCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';

function Delta({ cur, prev, invert }: { cur: any; prev: any; invert?: boolean }) {
  if (cur == null || prev == null || Number(prev) === 0) {
    return <span className="text-xs text-slate-400">vs prev period —</span>;
  }
  const pct = ((Number(cur) - Number(prev)) / Number(prev)) * 100;
  const good = invert ? pct <= 0 : pct >= 0;
  return (
    <span className={`text-xs font-medium ${good ? 'text-emerald-600' : 'text-red-600'}`}>
      {pct >= 0 ? '▲' : '▼'} {Math.abs(pct).toFixed(1)}% vs prev period
    </span>
  );
}

export default function ExecutiveDashboardPage() {
  const [from, setFrom] = useState(() => today().slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await fetch(`/api/chat-overview?from=${from}&to=${to}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load.');
      setData(json.data);
    } catch (e) { setError(String((e as Error)?.message || e)); }
    finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const k = data?.current?.kpis ?? {};
  const p = data?.previousKpis ?? {};
  const agents: any[] = data?.current?.agents ?? [];
  const channels: any[] = data?.current?.channels ?? [];
  const daily: any[] = data?.current?.daily ?? [];

  const exportCsv = () => {
    const rows: any[][] = [
      ['Executive Chat Summary', `${from} to ${to}`],
      ['Metric', 'Current', 'Previous Period'],
      ['Total Sessions', k.total_sessions ?? '', p.total_sessions ?? ''],
      ['Unique Visitors', k.unique_visitors ?? '', p.unique_visitors ?? ''],
      ['User Messages', k.user_messages ?? '', p.user_messages ?? ''],
      ['Advisor Messages', k.advisor_messages ?? '', p.advisor_messages ?? ''],
      ['Avg Duration (sec)', k.avg_duration_sec ?? '', p.avg_duration_sec ?? ''],
      ['Avg Wait (sec)', k.avg_wait_sec ?? '', p.avg_wait_sec ?? ''],
      ['Avg First Response (sec)', k.avg_frt_sec ?? '', p.avg_frt_sec ?? ''],
      ['Active Advisors', k.active_advisors ?? '', p.active_advisors ?? ''],
      [],
      ['Top Advisors', 'Sessions', 'Unique Visitors', 'Avg First Response (sec)'],
      ...agents.slice(0, 10).map((a) => [a.agent, a.sessions,
        a.unique_visitors, a.avg_frt_sec ?? '']),
      [],
      ['Channel', 'Sessions', 'Unique Visitors'],
      ...channels.map((c) => [c.channel, c.sessions, c.unique_visitors]),
    ];
    const csv = rows.map((r: any[]) => r.map((c: any) =>
      `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `executive-chat-summary-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const cards: [string, string, any, any, boolean][] = [
    ['Total Sessions', fmt(k.total_sessions), k.total_sessions, p.total_sessions, false],
    ['Unique Visitors', fmt(k.unique_visitors), k.unique_visitors, p.unique_visitors, false],
    ['User Messages', fmt(k.user_messages), k.user_messages, p.user_messages, false],
    ['Advisor Messages', fmt(k.advisor_messages), k.advisor_messages, p.advisor_messages, false],
    ['Avg Chat Duration', fmtDuration(k.avg_duration_sec), k.avg_duration_sec, p.avg_duration_sec, true],
    ['Avg Wait Time', fmtDuration(k.avg_wait_sec), k.avg_wait_sec, p.avg_wait_sec, true],
    ['Avg First Response', fmtDuration(k.avg_frt_sec), k.avg_frt_sec, p.avg_frt_sec, true],
    ['Active Advisors', fmt(k.active_advisors), k.active_advisors, p.active_advisors, false],
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Executive Dashboard</h1>
          <p className="text-sm text-slate-500">
            {from} to {to} (Asia/Dhaka)
            {data?.previousPeriod
              ? ` · compared with ${data.previousPeriod.from} to ${data.previousPeriod.to}`
              : ''}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <UiSdkButton variant="unstyled" size="unstyled" onClick={exportCsv}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
            Export CSV
          </UiSdkButton>
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => window.print()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800">
            Print / PDF
          </UiSdkButton>
        </div>
      </div>

      <div className={`flex flex-wrap items-center gap-2 print:hidden ${cardCls}`}>
        <UiSdkDatePicker value={from} min="2026-12-01" className={selectCls}
          onChange={(e) => setFrom(e.target.value)} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} className={selectCls}
          onChange={(e) => setTo(e.target.value)} />
      </div>

      {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(([label, value, cur, prev, invert]) => (
          <div key={label} className={cardCls}>
            <p className="text-xs uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
            <Delta cur={cur} prev={prev} invert={invert} />
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Daily Sessions</h2>
          <LineChart points={daily.map((d) => ({ label: shortDate(d.date), value: d.sessions }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Channel Mix</h2>
          <DonutChart centerLabel="sessions" segments={channels.map((c) => ({
            label: c.channel, value: c.sessions,
            color: CHANNEL_COLORS[c.channel] ?? '#64748b',
          }))} />
        </section>
      </div>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Top 10 Advisors</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Advisor</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3 text-right">Unique Visitors</th>
                <th className="py-2 pr-3 text-right">Advisor Msg</th>
                <th className="py-2 pr-3 text-right">Avg Duration</th>
                <th className="py-2 text-right">Avg First Response</th>
              </tr>
            </thead>
            <tbody>
              {agents.slice(0, 10).map((a, i) => (
                <tr key={a.agent} className="border-b border-slate-100">
                  <td className="py-2 pr-3 text-slate-500">{i + 1}</td>
                  <td className="py-2 pr-3 font-medium text-slate-800">{a.agent}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{fmt(a.sessions)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(a.unique_visitors)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(a.advisor_messages)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(a.avg_duration_sec)}</td>
                  <td className="py-2 text-right">{fmtDuration(a.avg_frt_sec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
