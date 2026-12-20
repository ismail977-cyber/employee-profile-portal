'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';
import { Input as UiSdkInput } from '@/components/ui/input';


// Quality Performance — All Advisors Quality Performance (Phase 3).
// Default: all-advisor table. Select an advisor for individual
// dashboard (KPIs, trend, parameters, recent evaluations).

import { useCallback, useEffect, useState } from 'react';
import { DonutChart, HorizontalBarChart, LineChart, shortDate } from '@/components/charts';
import type {
  QualityAdvisor, QualityAdvisorDetail,
} from '@/lib/quality-analytics';

interface ApiData {
  advisors: QualityAdvisor[];
  options: { advisors: string[] };
  detail: QualityAdvisorDetail | null;
  selectedAdvisor: string | null;
  role: string;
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
      const prevEnd = shiftDate(first, -1);
      return { from: prevEnd.slice(0, 8) + '01', to: prevEnd };
    }
    default: return { from: '2026-12-01', to: today };
  }
}
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'prevMonth', label: 'Previous Month' },
  { key: 'custom', label: 'Custom' },
];
const selectCls =
  'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700';

function bandBadge(score: number | null) {
  if (score == null) return <span className="text-slate-400">—</span>;
  const cls = score >= 95
    ? 'bg-emerald-100 text-emerald-700'
    : score >= 90
      ? 'bg-amber-100 text-amber-700'
      : 'bg-red-100 text-red-700';
  const label = score >= 95 ? '95–100% · 40' : score >= 90 ? '90–95% · 20' : '<90% · 0';
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>;
}
function KpiCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      {sub ? <p className="mt-1 text-xs text-slate-400">{sub}</p> : null}
    </div>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

export default function QualityAdvisorsPage() {
  const [preset, setPreset] = useState<Preset>('month');
  const init = presetRange('month');
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [advisor, setAdvisor] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<ApiData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = new URLSearchParams({ from, to });
    if (advisor) q.set('advisor', advisor);
    try {
      const res = await fetch(`/api/quality-advisors?${q.toString()}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setData(json.data);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [from, to, advisor]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const detail = data?.detail;
  const dk = detail?.kpis;
  const rows = (data?.advisors || []).filter((a) =>
    a.advisor_name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">All Advisors Quality Performance</h1>
          <p className="text-sm text-slate-500">
            Select an advisor for the individual quality dashboard
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={load} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Refresh
        </UiSdkButton>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {PRESETS.map((p) => (
          <UiSdkButton variant="unstyled" size="unstyled" key={p.key} onClick={() => applyPreset(p.key)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${preset === p.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {p.label}
          </UiSdkButton>
        ))}
        <UiSdkDatePicker value={from} onChange={(e) => { setPreset('custom'); setFrom(e.target.value); }} className={selectCls} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} onChange={(e) => { setPreset('custom'); setTo(e.target.value); }} className={selectCls} />
        <UiSdkSelect value={advisor} onChange={(e) => setAdvisor(e.target.value)} className={selectCls}>
          <option value="">All Advisors (table)</option>
          {(data?.options.advisors || []).slice().sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
        <UiSdkInput value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search advisor…" className={selectCls} />
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading && !data ? <p className="text-sm text-slate-500">Loading quality data…</p> : null}

      {!advisor ? (
        <Section title={`All Advisors (${rows.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-500">
                <th className="py-1">#</th><th>Advisor</th><th>Evaluations</th>
                <th>Avg Score</th><th>Band / KPI Marks</th>
                <th>Critical</th><th>Last Evaluated</th>
              </tr></thead>
              <tbody>
                {rows.map((a, i) => (
                  <tr key={a.advisor_name}
                    onClick={() => setAdvisor(a.advisor_name)}
                    className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                    <td className="py-1.5 text-slate-400">{i + 1}</td>
                    <td className="font-medium text-slate-800">{a.advisor_name}</td>
                    <td>{a.evals}</td>
                    <td className="font-semibold">{a.avg_score == null ? '—' : `${a.avg_score}%`}</td>
                    <td>{bandBadge(a.avg_score)}</td>
                    <td className={a.criticals ? 'font-semibold text-red-600' : ''}>{a.criticals}</td>
                    <td className="text-slate-500">{a.last_date || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-400">Click an advisor row to open the individual dashboard.</p>
        </Section>
      ) : null}

      {advisor && dk ? (
        <>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold text-slate-900">{advisor}</h2>
            {bandBadge(dk.avg_score)}
            <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setAdvisor('')}
              className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">
              ← All Advisors
            </UiSdkButton>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <KpiCard label="Evaluations" value={String(dk.total_evaluations)} />
            <KpiCard label="Avg Score" value={dk.avg_score == null ? '—' : `${dk.avg_score}%`} />
            <KpiCard label="KPI Marks" value={`${dk.kpi_points} / 40`} />
            <KpiCard label="Best / Worst" value={`${dk.best_score ?? '—'} / ${dk.worst_score ?? '—'}`} />
            <KpiCard label="Excellent 95–100%" value={String(dk.excellent)} />
            <KpiCard label="Good 90–95%" value={String(dk.good)} />
            <KpiCard label="Below 90%" value={String(dk.below)} />
            <KpiCard label="Critical Errors" value={String(dk.critical_errors)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Score Band Distribution">
              <DonutChart centerLabel="evaluations" segments={[
                { label: 'Excellent 95–100%', value: dk.excellent, color: '#10b981' },
                { label: 'Good 90–95%', value: dk.good, color: '#f59e0b' },
                { label: 'Below 90%', value: dk.below, color: '#ef4444' },
              ]} />
            </Section>
            <Section title="Daily Average Score Trend">
              <LineChart suffix="%" points={(detail?.daily || []).map((d) => ({
                label: shortDate(d.date), value: d.avg_score,
                note: `${d.evals} evaluations`,
              }))} />
            </Section>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Channel-wise">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">Channel</th><th>Evaluations</th><th>Avg Score</th>
                </tr></thead>
                <tbody>
                  {(detail?.channels || []).map((c) => (
                    <tr key={c.channel || 'blank'} className="border-t border-slate-100">
                      <td className="py-1.5 font-medium text-slate-800">{c.channel || '—'}</td>
                      <td>{c.evals}</td>
                      <td>{c.avg_score == null ? '—' : `${c.avg_score}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title="Evaluated By">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">QA Evaluator</th><th>Evaluations</th><th>Avg Given</th>
                </tr></thead>
                <tbody>
                  {(detail?.evaluators || []).map((e) => (
                    <tr key={e.evaluator_name || 'blank'} className="border-t border-slate-100">
                      <td className="py-1.5 font-medium text-slate-800">{e.evaluator_name || '—'}</td>
                      <td>{e.evals}</td>
                      <td>{e.avg_given == null ? '—' : `${e.avg_given}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </div>
          <Section title="Recent Evaluations">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">Date</th><th>Evaluator</th><th>Channel</th>
                  <th>Wing</th><th>Score</th><th>Critical Error</th><th>QA Remarks</th>
                </tr></thead>
                <tbody>
                  {(detail?.recent || []).map((r) => (
                    <tr key={r.source_row} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 whitespace-nowrap">{r.service_date}</td>
                      <td>{r.evaluator_name || '—'}</td>
                      <td>{r.chat_type || '—'}</td>
                      <td>{r.wing || '—'}</td>
                      <td className="font-semibold">{r.qa_mark == null ? '—' : `${r.qa_mark}%`}</td>
                      <td className={r.critical_errors ? 'font-medium text-red-600' : 'text-slate-400'}>
                        {r.critical_errors || '—'}
                      </td>
                      <td className="max-w-xs text-slate-600">{r.qa_remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
<section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <h2 className="mb-2 text-xs font-semibold text-slate-700">Parameter-wise Performance (weakest first)</h2>
            <HorizontalBarChart compact formatValue={(v) => `${v}%`}
              points={(detail?.parameters || []).map((p) => ({
                label: p.parameter, value: p.pct,
                color: p.pct >= 95 ? '#10b981' : p.pct >= 90 ? '#f59e0b' : '#ef4444',
              }))} />
          </section>
        </>
      ) : null}
    </div>
  );
}
