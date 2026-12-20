'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';
import { Input as UiSdkInput } from '@/components/ui/input';


// Chat Performance — Query Analytics (Phase 6): chat tags.
import { useCallback, useEffect, useState } from 'react';
import { BarChart, DonutChart, HorizontalBarChart, LineChart, shortDate } from '@/components/charts';

const COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444',
  '#06b6d4', '#f97316', '#84cc16', '#ec4899', '#64748b'];
const fmt = (n: any) => (n == null ? '—' : Number(n).toLocaleString('en-GB'));
function fmtDuration(sec: any): string {
  if (sec == null) return '—';
  const s = Math.round(Number(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const cardCls = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const selectCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800';

export default function QueryAnalyticsPage() {
  const [from, setFrom] = useState(() => today().slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [agent, setAgent] = useState('');
  const [channel, setChannel] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All Categories');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const qs = new URLSearchParams({ from, to });
    if (agent) qs.set('agent', agent);
    if (channel) qs.set('channel', channel);
    try {
      const res = await fetch(`/api/chat-insights?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load.');
      setData(json.data);
    } catch (e) { setError(String((e as Error)?.message || e)); }
    finally { setLoading(false); }
  }, [from, to, agent, channel]);

  useEffect(() => { load(); }, [load]);

  const kpi = data?.kpi ?? {};
  const tags: any[] = (data?.top_tags ?? []).filter((t: any) =>
    t.tag.toLowerCase().includes(search.trim().toLowerCase()));
  const exportCsv = () => {
    const rows: any[][] = [
      ['Tag', 'Sessions', 'Unique Visitors', 'Avg Duration (sec)', 'Avg First Response (sec)'],
      ...tags.map((t) => [t.tag, t.sessions, t.unique_visitors,
        t.avg_duration_sec ?? '', t.avg_frt_sec ?? '']),
    ];
    const csv = rows.map((r: any[]) => r.map((c: any) =>
      `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `query-analytics-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Query Analytics</h1>
          <p className="text-sm text-slate-500">
            {from} to {to} (Asia/Dhaka) · based on chat tags
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={exportCsv}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Export CSV
        </UiSdkButton>
      </div>

      <div className={`flex flex-wrap items-center gap-2 ${cardCls}`}>
        <UiSdkDatePicker value={from} min="2026-12-01" className={selectCls}
          onChange={(e) => setFrom(e.target.value)} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} className={selectCls}
          onChange={(e) => setTo(e.target.value)} />
        <UiSdkSelect value={agent} onChange={(e) => setAgent(e.target.value)} className={selectCls}>
          <option value="">All Advisors</option>
          {(data?.options?.agents ?? []).map((a: string) => <option key={a} value={a}>{a}</option>)}
        </UiSdkSelect>
        <UiSdkSelect value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
          <option value="">All Channels</option>
          {(data?.options?.channels ?? []).map((c: string) => <option key={c} value={c}>{c}</option>)}
        </UiSdkSelect>
        <UiSdkInput value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tag…" className={selectCls} />
      </div>

      {error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Total Sessions', fmt(kpi.total_sessions)],
          ['Tagged Sessions', fmt(kpi.tagged_sessions)],
          ['Distinct Tags', fmt(kpi.distinct_tags)],
          ['Unique Visitors', fmt(kpi.unique_visitors)],
        ].map(([label, value]) => (
          <div key={label} className={cardCls}>
            <p className="text-xs uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Top Query Tags</h2>
          <HorizontalBarChart points={tags.slice(0, 10).map((t) => ({
            label: t.tag, value: t.sessions,
          }))} />
        </section>
        <section className={cardCls}>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Tag Share (Top 10)</h2>
          <DonutChart centerLabel="sessions" segments={tags.slice(0, 10).map((t, i) => ({
            label: t.tag, value: t.sessions, color: COLORS[i % COLORS.length],
          }))} />
        </section>
      </div>

      <section className={cardCls}>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">
          All Tags (top {tags.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Tag</th>
                <th className="py-2 pr-3 text-right">Sessions</th>
                <th className="py-2 pr-3 text-right">Unique Visitors</th>
                <th className="py-2 pr-3 text-right">Avg Duration</th>
                <th className="py-2 text-right">Avg First Response</th>
              </tr>
            </thead>
            <tbody>
              {tags.map((t) => (
                <tr key={t.tag} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-medium text-slate-800">{t.tag}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{fmt(t.sessions)}</td>
                  <td className="py-2 pr-3 text-right">{fmt(t.unique_visitors)}</td>
                  <td className="py-2 pr-3 text-right">{fmtDuration(t.avg_duration_sec)}</td>
                  <td className="py-2 text-right">{fmtDuration(t.avg_frt_sec)}</td>
                </tr>
              ))}
              {tags.length === 0 && !loading && (
                <tr><td colSpan={5} className="py-6 text-center text-slate-500">No tags in this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Category-wise Reports (additive — QAP/QBP/COM/Others) */}
      <section className={cardCls}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-800">Category-wise Reports</h2>
          <UiSdkSelect value={category} onChange={(e) => setCategory(e.target.value)}
            className={selectCls} aria-label="Category Search">
            {['All Categories', 'QAP', 'QBP', 'COM', 'Others'].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </UiSdkSelect>
        </div>
        {(data?.category_report?.categories ?? [])
          .filter((c: any) => category === 'All Categories' || c.category === category)
          .map((c: any) => (
          <div key={c.category} className="mb-6 border-t border-slate-100 pt-4">
            <h3 className="mb-3 text-base font-bold text-slate-900">
              {c.category} Performance
            </h3>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Total Chat Count', fmt(c.kpi?.total_sessions)],
                ['Unique Visitors', fmt(c.kpi?.unique_visitors)],
                ['User Messages', fmt(c.kpi?.user_messages)],
                ['Advisor Messages', fmt(c.kpi?.advisor_messages)],
                ['Avg Chat Duration', fmtDuration(c.kpi?.avg_duration_sec)],
                ['Avg Wait Time', fmtDuration(c.kpi?.avg_wait_sec)],
                ['Avg First Response', fmtDuration(c.kpi?.avg_frt_sec)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs uppercase text-slate-500">{label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Advisor-wise Chat Count
                </h4>
                <HorizontalBarChart points={(c.advisors ?? []).slice(0, 10).map((a: any) => ({
                  label: a.agent, value: a.sessions,
                }))} />
              </div>
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Channel-wise Chat Count
                </h4>
                <DonutChart centerLabel="sessions" segments={(c.channels ?? []).map((ch: any, i: number) => ({
                  label: ch.channel, value: ch.sessions, color: COLORS[i % COLORS.length],
                }))} />
              </div>
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Daily Chat Count Trend
                </h4>
                <LineChart points={(c.daily ?? []).map((d: any) => ({
                  label: shortDate(d.date), value: d.sessions,
                }))} />
              </div>
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Chat Tag-wise Breakdown
                </h4>
                <BarChart points={(c.tags ?? []).slice(0, 8).map((t: any) => ({
                  label: t.tag.length > 28 ? t.tag.slice(0, 28) + '…' : t.tag,
                  value: t.sessions,
                }))} />
              </div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-3">Original Chat Tag</th>
                    <th className="py-2 text-right">Sessions</th>
                  </tr>
                </thead>
                <tbody>
                  {(c.tags ?? []).map((t: any) => (
                    <tr key={t.tag} className="border-b border-slate-100">
                      <td className="py-2 pr-3">{t.tag}</td>
                      <td className="py-2 text-right font-semibold">{fmt(t.sessions)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        {!data?.category_report && !loading && (
          <p className="text-sm text-slate-500">Category data is not available yet.</p>
        )}
      </section>
    </div>
  );
}
