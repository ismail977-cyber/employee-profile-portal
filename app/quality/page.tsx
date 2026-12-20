'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Quality Performance — Team Wise Quality Performance (Phase 2).
// Data: /api/quality-overview -> Supabase RPC over quality_evaluations
// (QA form mirror, December 2026 onwards, auto-synced every 15 min).
// Bands (Ismail 2026-12-15): 95-100% = 40 KPI marks, 90-<95% = 20,
// below 90% = 0.

import { useCallback, useEffect, useState } from 'react';
import { DonutChart, HorizontalBarChart, LineChart, shortDate } from '@/components/charts';
import type { QualityKpis, QualityReport } from '@/lib/quality-analytics';

interface ApiData {
  current: QualityReport;
  previousKpis: QualityKpis;
  previousPeriod: { from: string; to: string };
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
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>
      {label}
    </span>
  );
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

export default function QualityTeamPage() {
  const [preset, setPreset] = useState<Preset>('month');
  const init = presetRange('month');
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [advisor, setAdvisor] = useState('');
  const [evaluator, setEvaluator] = useState('');
  const [channel, setChannel] = useState('');
  const [wing, setWing] = useState('');
  const [data, setData] = useState<ApiData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = new URLSearchParams({ from, to });
    if (advisor) q.set('advisor', advisor);
    if (evaluator) q.set('evaluator', evaluator);
    if (channel) q.set('channel', channel);
    if (wing) q.set('wing', wing);
    try {
      const res = await fetch(`/api/quality-overview?${q.toString()}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setData(json.data);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [from, to, advisor, evaluator, channel, wing]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const cur = data?.current;
  const k = cur?.kpis;
  const prev = data?.previousKpis;
  const opts = cur?.options;

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Team Wise Quality Performance</h1>
          <p className="text-sm text-slate-500">
            QA evaluation scores · 95–100% = 40 KPI marks · 90–95% = 20 · below 90% = 0
          </p>
        </div>
        <UiSdkButton variant="unstyled" size="unstyled" onClick={load} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
          Refresh
        </UiSdkButton>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {PRESETS.map((p) => (
          <UiSdkButton variant="unstyled" size="unstyled"
            key={p.key}
            onClick={() => applyPreset(p.key)}
            className={`rounded-full px-3 py-1 text-sm font-medium ${preset === p.key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            {p.label}
          </UiSdkButton>
        ))}
        <UiSdkDatePicker value={from} onChange={(e) => { setPreset('custom'); setFrom(e.target.value); }} className={selectCls} />
        <span className="text-slate-400">→</span>
        <UiSdkDatePicker value={to} onChange={(e) => { setPreset('custom'); setTo(e.target.value); }} className={selectCls} />
        <UiSdkSelect value={advisor} onChange={(e) => setAdvisor(e.target.value)} className={selectCls}>
          <option value="">All Advisors</option>
          {(opts?.advisors || []).slice().sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
        <UiSdkSelect value={evaluator} onChange={(e) => setEvaluator(e.target.value)} className={selectCls}>
          <option value="">All QA Evaluators</option>
          {(opts?.evaluators || []).filter(Boolean).sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
        <UiSdkSelect value={channel} onChange={(e) => setChannel(e.target.value)} className={selectCls}>
          <option value="">All Channels</option>
          {(opts?.channels || []).filter(Boolean).sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
        <UiSdkSelect value={wing} onChange={(e) => setWing(e.target.value)} className={selectCls}>
          <option value="">All Wings</option>
          {(opts?.wings || []).filter(Boolean).sort().map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </UiSdkSelect>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading && !data ? <p className="text-sm text-slate-500">Loading quality data…</p> : null}

      {k ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <KpiCard label="Evaluations" value={String(k.total_evaluations)}
              sub={prev ? `Prev: ${prev.total_evaluations}` : undefined} />
            <KpiCard label="Team Avg Score" value={k.avg_score == null ? '—' : `${k.avg_score}%`}
              sub={prev?.avg_score != null ? `Prev: ${prev.avg_score}%` : undefined} />
            <KpiCard label="Advisors Evaluated" value={String(k.advisors_evaluated)} />
            <KpiCard label="QA Evaluators" value={String(k.evaluators)} />
            <KpiCard label="Excellent 95–100%" value={String(k.excellent)} />
            <KpiCard label="Good 90–95%" value={String(k.good)} />
            <KpiCard label="Below 90%" value={String(k.below)} />
            <KpiCard label="Critical Errors" value={String(k.critical_errors)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Score Band Distribution">
              <DonutChart
                centerLabel="evaluations"
                segments={[
                  { label: 'Excellent 95–100%', value: k.excellent, color: '#10b981' },
                  { label: 'Good 90–95%', value: k.good, color: '#f59e0b' },
                  { label: 'Below 90%', value: k.below, color: '#ef4444' },
                ]}
              />
            </Section>
            <Section title="Daily Average Score Trend">
              <LineChart
                suffix="%"
                points={(cur?.daily || []).map((d) => ({
                  label: shortDate(d.date),
                  value: d.avg_score,
                  note: `${d.evals} evaluations`,
                }))}
              />
            </Section>
          </div>


          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Channel-wise Quality">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">Channel</th><th>Evaluations</th><th>Avg Score</th>
                </tr></thead>
                <tbody>
                  {(cur?.channels || []).map((c) => (
                    <tr key={c.channel || 'blank'} className="border-t border-slate-100">
                      <td className="py-1.5 font-medium text-slate-800">{c.channel || '—'}</td>
                      <td>{c.evals}</td>
                      <td>{c.avg_score == null ? '—' : `${c.avg_score}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title="Wing-wise Quality">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">Wing</th><th>Evaluations</th><th>Avg Score</th>
                </tr></thead>
                <tbody>
                  {(cur?.wings || []).map((w) => (
                    <tr key={w.wing || 'blank'} className="border-t border-slate-100">
                      <td className="py-1.5 font-medium text-slate-800">{w.wing || '—'}</td>
                      <td>{w.evals}</td>
                      <td>{w.avg_score == null ? '—' : `${w.avg_score}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </div>

          <Section title="Advisor Quality Ranking">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500">
                  <th className="py-1">#</th><th>Advisor</th><th>Evaluations</th>
                  <th>Avg Score</th><th>Band / KPI Marks</th>
                  <th>Critical</th><th>Last Evaluated</th>
                </tr></thead>
                <tbody>
                  {(cur?.advisors || []).map((a, i) => (
                    <tr key={a.advisor_name} className="border-t border-slate-100">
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
          </Section>
<section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <h2 className="mb-2 text-xs font-semibold text-slate-700">Parameter-wise Performance (weakest first)</h2>
            <HorizontalBarChart compact
              formatValue={(v) => `${v}%`}
              points={(cur?.parameters || []).map((p) => ({
                label: p.parameter,
                value: p.pct,
                color: p.pct >= 95 ? '#10b981' : p.pct >= 90 ? '#f59e0b' : '#ef4444',
              }))}
            />
          </section>
        </>
      ) : null}
    </div>
  );
}
