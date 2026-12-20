'use client';
import { Button as UiSdkButton } from '@/components/ui/button';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Input as UiSdkInput } from '@/components/ui/input';
import { Select as UiSdkSelect } from '@/components/ui/select';


// Individual Advisor Sales dashboard (shared by /sales/advisor for
// TL/reviewers and /sales/my for the advisor's own report).
// Data: /api/sales-individual (server-side authorization by email).

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart, DonutChart, HorizontalBarChart, LineChart, shortDate,
} from '@/components/charts';
import type { IndividualSales } from '@/lib/sales-individual';

type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'prevMonth' | 'custom';
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'prevMonth', label: 'Previous Month' },
  { key: 'custom', label: 'Custom' },
];
const COLORS = ['#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#ec4899',
  '#64748b', '#f97316', '#14b8a6'];
const selectCls =
  'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700';

function dhakaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}
function shiftDate(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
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
    default: return { from: today.slice(0, 8) + '01', to: today };
  }
}
export function fmtBDT(n: number): string {
  return '৳' + Math.round(n).toLocaleString('en-GB');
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

export default function IndividualSalesDashboard({
  email, titleName,
}: {
  /** Agent email to request; empty = own report (server resolves). */
  email: string;
  titleName?: string;
}) {
  const [preset, setPreset] = useState<Preset>('month');
  const init = presetRange('month');
  const [from, setFrom] = useState(init.from);
  const [to, setTo] = useState(init.to);
  const [data, setData] = useState<(IndividualSales & { role: string }) | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // Transaction table state
  const [search, setSearch] = useState('');
  const [renewFilter, setRenewFilter] = useState('');
  const [discountFilter, setDiscountFilter] = useState('');
  const [sortKey, setSortKey] = useState<'date' | 'price'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = new URLSearchParams({ from, to });
    if (email) q.set('email', email);
    try {
      const res = await fetch(`/api/sales-individual?${q.toString()}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setData(json.data);
      setPage(1);
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [from, to, email]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const k = data?.kpis;
  const name = titleName || data?.agentName || 'Advisor';

  const filteredTx = useMemo(() => {
    let rows = data?.transactions || [];
    const s = search.trim().toLowerCase();
    if (s) {
      rows = rows.filter((r) =>
        [r.transaction_id, r.reference_id, r.item_name]
          .some((v) => String(v || '').toLowerCase().includes(s)));
    }
    if (renewFilter) rows = rows.filter((r) => (r.renew_type || '') === renewFilter);
    if (discountFilter) {
      rows = rows.filter((r) => (r.discount_code || '') === discountFilter);
    }
    const sorted = rows.slice().sort((a, b) => {
      const cmp = sortKey === 'date'
        ? a.sale_date.localeCompare(b.sale_date)
        : a.price - b.price;
      return sortDir === 'desc' ? -cmp : cmp;
    });
    return sorted;
  }, [data, search, renewFilter, discountFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredTx.length / PAGE_SIZE));
  const pageRows = filteredTx.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const filteredRevenue = filteredTx.reduce((sum, r) => sum + r.price, 0);

  const exportCsv = () => {
    const header = ['Date', 'Item Name', 'Transaction ID', 'Reference ID',
      'Renew_type', 'User Name', 'User Contact', 'User Email',
      'discount_code', 'Agent Name', 'Price'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [header.join(',')].concat(filteredTx.map((r) => [
      r.sale_date, r.item_name, r.transaction_id, r.reference_id,
      r.renew_type, r.user_name, r.user_contact, r.user_email,
      r.discount_code, r.agent_name, r.price,
    ].map(esc).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sales-${data?.agentEmail || 'advisor'}-${from}-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const toggleSort = (key: 'date' | 'price') => {
    if (sortKey === key) setSortDir(sortDir === 'desc' ? 'asc' : 'desc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {titleName === 'My Sales Report' ? 'My Sales Report' : `Advisor Sales Performance — ${name}`}
          </h1>
          <p className="text-sm text-slate-500">
            {data?.agentEmail || email} · Raw Sales transactions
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
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading && !data ? <p className="text-sm text-slate-500">Loading sales data…</p> : null}
      {data && k && k.totalTransactions === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          No sales transactions for this advisor in the selected date range.
        </div>
      ) : null}

      {k && data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <KpiCard label="Total Sales Revenue" value={fmtBDT(k.totalRevenue)} />
            <KpiCard label="Total Transactions" value={String(k.totalTransactions)} />
            <KpiCard label="Total Sales Units" value={String(k.totalUnits)} />
            <KpiCard label="Avg Transaction Value" value={fmtBDT(k.avgTransactionValue)} />
            <KpiCard label="Renewal Sales" value={String(k.renewalSales)}
              sub={fmtBDT(k.renewalRevenue)} />
            <KpiCard label="Unique Customers" value={String(k.uniqueCustomers)} />
            <KpiCard label="Discount Code Usage" value={String(k.discountUsage)} />
            <KpiCard label="Daily Average Sales" value={fmtBDT(k.dailyAvgSales)} />
            <KpiCard label="Monthly Sales Revenue" value={fmtBDT(k.monthlyRevenue)}
              sub={to.slice(0, 7)} />
            <KpiCard label="Target Achievement"
              value={k.targetAchievementPct == null ? '—' : `${k.targetAchievementPct}%`}
              sub={`${k.totalUnits} / ${k.target} units · ${k.zone === 'safe' ? 'Safe Zone' : 'Red Zone'}`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Daily Sales Revenue Trend">
              <LineChart formatValue={(v) => fmtBDT(v)}
                points={data.daily.map((d) => ({
                  label: shortDate(d.date), value: d.revenue,
                  note: `${d.transactions} transactions`,
                }))} />
            </Section>
            <Section title="Monthly Sales Performance">
              <BarChart formatValue={(v) => fmtBDT(v)}
                points={data.monthly.map((m) => ({
                  label: m.month, value: m.revenue,
                  note: `${m.transactions} transactions`,
                }))} />
            </Section>
            <Section title="Daily Transaction Count">
              <BarChart points={data.daily.map((d) => ({
                label: shortDate(d.date), value: d.transactions,
              }))} />
            </Section>
            <Section title="Transaction Volume Trend">
              <LineChart points={data.daily.map((d) => ({
                label: shortDate(d.date), value: d.transactions,
                note: fmtBDT(d.revenue),
              }))} />
            </Section>
            <Section title="Item-wise Sales Distribution">
              <DonutChart centerLabel="units"
                segments={data.byItem.slice(0, 8).map((x, i) => ({
                  label: x.label, value: x.units,
                  color: COLORS[i % COLORS.length],
                }))} />
            </Section>
            <Section title="Renewal Type Distribution">
              <DonutChart centerLabel="units"
                segments={data.byRenewType.map((x, i) => ({
                  label: x.label, value: x.units,
                  color: COLORS[i % COLORS.length],
                }))} />
            </Section>
          </div>

          <Section title="Revenue Contribution by Item">
            <HorizontalBarChart compact formatValue={(v) => fmtBDT(v)}
              points={data.byItem.slice(0, 15).map((x) => ({
                label: x.label, value: x.revenue,
              }))} />
          </Section>

          <Section title="Discount Code Usage">
            <BarChart points={data.byDiscount.slice(0, 12).map((x) => ({
              label: x.label, value: x.units,
              note: fmtBDT(x.revenue),
            }))} />
          </Section>

          <Section title="Date-wise Raw Sales Report">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <UiSdkInput value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search Transaction ID / Reference ID / Item…"
                className={`${selectCls} min-w-[260px]`} />
              <UiSdkSelect value={renewFilter}
                onChange={(e) => { setRenewFilter(e.target.value); setPage(1); }}
                className={selectCls}>
                <option value="">All Renew_type</option>
                {data.byRenewType.map((x) => (
                  <option key={x.label} value={x.label === '—' ? '' : x.label}>{x.label}</option>
                ))}
              </UiSdkSelect>
              <UiSdkSelect value={discountFilter}
                onChange={(e) => { setDiscountFilter(e.target.value); setPage(1); }}
                className={selectCls}>
                <option value="">All discount_code</option>
                {data.byDiscount.filter((x) => x.label !== 'No code').map((x) => (
                  <option key={x.label} value={x.label}>{x.label}</option>
                ))}
              </UiSdkSelect>
              <UiSdkButton variant="unstyled" size="unstyled" onClick={exportCsv}
                className="ml-auto rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
                Export CSV
              </UiSdkButton>
            </div>
            <p className="mb-2 text-sm text-slate-500">
              {filteredTx.length} transactions · Total revenue {fmtBDT(filteredRevenue)}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2 font-medium">
                      <UiSdkButton variant="unstyled" size="unstyled" onClick={() => toggleSort('date')} className="uppercase tracking-wide">
                        Date {sortKey === 'date' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </UiSdkButton>
                    </th>
                    <th className="px-3 py-2 font-medium">Item Name</th>
                    <th className="px-3 py-2 font-medium">Transaction ID</th>
                    <th className="px-3 py-2 font-medium">Reference ID</th>
                    <th className="px-3 py-2 font-medium">Renew_type</th>
                    <th className="px-3 py-2 font-medium">User Name</th>
                    <th className="px-3 py-2 font-medium">User Contact</th>
                    <th className="px-3 py-2 font-medium">User Email</th>
                    <th className="px-3 py-2 font-medium">discount_code</th>
                    <th className="px-3 py-2 font-medium">Agent Name</th>
                    <th className="px-3 py-2 text-right font-medium">
                      <UiSdkButton variant="unstyled" size="unstyled" onClick={() => toggleSort('price')} className="uppercase tracking-wide">
                        Price {sortKey === 'price' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </UiSdkButton>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.transaction_id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2">{r.sale_date}</td>
                      <td className="max-w-[220px] truncate px-3 py-2" title={r.item_name || ''}>{r.item_name || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.transaction_id}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.reference_id || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.renew_type || '—'}</td>
                      <td className="px-3 py-2">{r.user_name || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.user_contact || '—'}</td>
                      <td className="max-w-[200px] truncate px-3 py-2" title={r.user_email || ''}>{r.user_email || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.discount_code || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.agent_name || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium">{fmtBDT(r.price)}</td>
                    </tr>
                  ))}
                  {pageRows.length === 0 ? (
                    <tr><td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                      No transactions match these filters.
                    </td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-sm text-slate-600">
              <span>Page {page} of {totalPages}</span>
              <div className="flex gap-2">
                <UiSdkButton variant="unstyled" size="unstyled" disabled={page <= 1} onClick={() => setPage(page - 1)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-50">
                  Previous
                </UiSdkButton>
                <UiSdkButton variant="unstyled" size="unstyled" disabled={page >= totalPages} onClick={() => setPage(page + 1)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-50">
                  Next
                </UiSdkButton>
              </div>
            </div>
          </Section>
        </>
      ) : null}
    </div>
  );
}
