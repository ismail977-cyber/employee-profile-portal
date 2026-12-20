'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Quality Performance — QA Wise Quality Performance (Phase 4).
// Evaluator activity (evaluations done, coverage, avg score given),
// not the evaluator's own score. TL/reviewers only (API enforced).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, MultiLineChart, shortDate } from '@/components/charts';
import type { QualityQaReport } from '@/lib/quality-analytics';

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
const COLORS = ['#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899'];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

export default function QualityQaPage() {
  const [preset, setPreset] = useState<Preset>('month');
  const init = presetRange('month');
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [evaluator, setEvaluator] = useState('');
  const [report, setReport] = useState<QualityQaReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = new URLSearchParams({ from, to });
    if (evaluator) q.set('evaluator', evaluator);
    try {
      const res = await fetch(`/api/quality-qa?${q.toString()}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setReport(json.data.report);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [from, to, evaluator]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const dailySeries = useMemo(() => {
    if (!report) return [];
    const dates = Array.from(new Set(report.daily.map((d) => d.date))).sort();
    const names = report.evaluators.map((e) => e.evaluator_name || '—');
    return names.map((name, i) => ({
      label: name,
      color: COLORS[i % COLORS.length],
      points: dates.map((date) => {
        const row = report.daily.find(
          (d) => d.date === date && (d.evaluator_name || '—') === name,
        );
        return { label: shortDate(date), value: row ? row.evals : 0 };
      }),
    }));
  }, [report]);

  const total = (report?.evaluators || []).reduce((s, e) => s + e.evals, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">QA Wise Quality Performance</h1>
          <p className="text-sm text-slate-500">
            Evaluator activity — evaluations done, advisor coverage, average score given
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
        <UiSdkSelect value={evaluator} onChange={(e) => setEvaluator(e.target.value)} className={selectCls}>
          <option value="">All QA Evaluators</option>
          {(report?.options || []).filter(Boolean).sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading && !report ? <p className="text-sm text-slate-500">Loading quality data…</p> : null}

      {report ? (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {report.evaluators.map((e, i) => (
              <UiSdkButton variant="unstyled" size="unstyled" key={e.evaluator_name || 'blank'}
                onClick={() => setEvaluator(evaluator === e.evaluator_name ? '' : (e.evaluator_name || ''))}
                className={`rounded-2xl border bg-white p-4 text-left shadow-sm ${evaluator === e.evaluator_name ? 'border-slate-900' : 'border-slate-200'}`}>
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <span className="inline-block h-3 w-3 rounded-full"
                    style={{ background: COLORS[i % COLORS.length] }} />
                  {e.evaluator_name || '—'}
                </p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{e.evals}</p>
                <p className="text-xs text-slate-500">
                  evaluations ({total ? Math.round((e.evals / total) * 100) : 0}% of team) ·
                  {' '}{e.advisors_covered} advisors covered
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  Avg score given: <b>{e.avg_given == null ? '—' : `${e.avg_given}%`}</b>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Excellent {e.excellent} · Good {e.good} · Below 90% {e.below} ·
                  {' '}Critical {e.criticals}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {e.first_date || '—'} → {e.last_date || '—'}
                </p>
              </UiSdkButton>
            ))}
          </div>

          <Section title="Daily Evaluations by QA Evaluator">
            <MultiLineChart series={dailySeries} />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Evaluations Done">
              <BarChart points={report.evaluators.map((e) => ({
                label: e.evaluator_name || '—', value: e.evals,
              }))} />
            </Section>
            <Section title="Channel Split by Evaluator">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">QA Evaluator</th><th>Channel</th><th>Evaluations</th>
                </tr></thead>
                <tbody>
                  {report.channels.map((c) => (
                    <tr key={`${c.evaluator_name}-${c.channel}`}
                      className="border-t border-slate-100">
                      <td className="py-1.5 font-medium text-slate-800">{c.evaluator_name || '—'}</td>
                      <td>{c.channel || '—'}</td>
                      <td>{c.evals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </div>

          {evaluator ? (
            <Section title={`Recent Evaluations by ${evaluator}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-slate-500">
                    <th className="py-1">Date</th><th>Advisor</th><th>Channel</th>
                    <th>Wing</th><th>Score Given</th><th>Critical Error</th>
                  </tr></thead>
                  <tbody>
                    {report.recent.map((r) => (
                      <tr key={r.source_row} className="border-t border-slate-100">
                        <td className="py-1.5 whitespace-nowrap">{r.service_date}</td>
                        <td className="font-medium text-slate-800">{r.advisor_name}</td>
                        <td>{r.chat_type || '—'}</td>
                        <td>{r.wing || '—'}</td>
                        <td className="font-semibold">{r.qa_mark == null ? '—' : `${r.qa_mark}%`}</td>
                        <td className={r.critical_errors ? 'font-medium text-red-600' : 'text-slate-400'}>
                          {r.critical_errors || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          ) : (
            <p className="text-xs text-slate-400">
              Click an evaluator card to see their recent evaluations.
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
