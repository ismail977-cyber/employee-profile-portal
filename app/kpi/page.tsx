// KPI Performance — advisor KPI, live from the
// "Digital Productivity Report" Google Sheet (tab "KPI ").
//
// Team Leader / reviewers see all advisors + team summary. Advisors see
// ONLY their own row (matched server-side by I-help ID); viewers see a
// role notice (analytics only, same as /leads). The sheet is the source
// of truth and the portal NEVER recomputes scores — values are shown
// exactly as in the sheet (a blank or formula-error cell renders "—").
// The period, structure and rules are read from the sheet on every
// fresh read, so the report follows the sheet month to month — none of
// them is hardcoded here. TL Feedback checkboxes (sheet columns P–X)
// are ignored at Ismail's request and never shown.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clearClientFetchCache, clientFetch } from '@/lib/client-fetch-cache';
import { Input, Select } from '@/components/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import KpiCard, { IconAlert, IconCheck, IconPercent, IconUsers } from '@/components/KpiCard';
import { formatDhakaDateTime } from '@/lib/activity-format';
import type { KpiAdvisor, KpiData, KpiDisbursementItem, KpiResponse } from '@/lib/types';
import { isReviewerRole } from '@/lib/roles';
import { roleLabel } from '@/lib/nav';

// KPI fetches time out after 15s: a hung request shows a clear
// on-screen message instead of spinning forever.
const FETCH_TIMEOUT_MS = 15000;

async function api<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await clientFetch(url, { signal: controller.signal });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !json || json.ok === false) {
      throw new Error((json && json.error) || `Request failed (HTTP ${res.status}).`);
    }
    return json as unknown as T;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error('Request took too long — please try again.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

/** Category badge colours (portal badge styles; the sheet paints A
 *  green, B light blue, C light purple and D lavender — D is rose here
 *  so the lowest band reads as needing attention). */
function categoryClass(band: string): string {
  if (band === 'A') return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  if (band === 'B') return 'bg-sky-50 text-sky-700 border border-sky-200';
  if (band === 'C') return 'bg-violet-50 text-violet-700 border border-violet-200';
  return 'bg-rose-50 text-rose-700 border border-rose-200';
}

function pct(v: number | null): string {
  return v === null ? '—' : `${v}%`;
}

function num(v: number | null): string {
  return v === null ? '—' : String(v);
}

/** KPI payout for a total score, derived from the sheet's disbursement
 *  rules (the highest threshold at or below the score wins; the short
 *  label is read from that rule's own wording). */
function payoutFor(total: number | null, disbursement: KpiDisbursementItem[]): string {
  if (total === null || disbursement.length === 0) return '—';
  const sorted = [...disbursement].sort((a, b) => b.min - a.min);
  const hit = sorted.find((d) => total >= d.min);
  if (!hit) return '—';
  const t = hit.text.toLowerCase();
  if (t.includes('full')) return 'Full KPI amount';
  if (t.includes('half')) return 'Half of the KPI amount';
  if (t.includes('one-fourth') || t.includes('quarter')) return 'One-fourth of the KPI amount';
  if (t.includes('below') || t.includes('no kpi') || t.includes('no payment')) return 'No KPI payment';
  return hit.text;
}

/** One component cell: the measured value + its score underneath. */
function ComponentCell({ value, score }: { value: string; score: string }) {
  return (
    <span className="block">
      <span className="block font-semibold text-slate-800">{value}</span>
      <span className="block text-xs text-slate-400">Score {score}</span>
    </span>
  );
}

type SortKey = 'total-desc' | 'total-asc' | 'name';

/** Compact-card tone from the existing category bands: A = full KPI
 *  (green), B = half KPI (amber), C/D = quarter/no KPI (red). */
function categoryTone(band: string): 'good' | 'warn' | 'bad' | 'neutral' {
  if (band === 'A') return 'good';
  if (band === 'B') return 'warn';
  if (band === 'C' || band === 'D') return 'bad';
  return 'neutral';
}

/** Compact-card tone for a Quality % from Ismail's Quality KPI bands
 *  (95–100% = 40 marks, 90–<95% = 20, <90% = 0). */
function qualityTone(v: number | null): 'good' | 'warn' | 'bad' | 'neutral' {
  if (v === null) return 'neutral';
  if (v >= 95) return 'good';
  if (v >= 90) return 'warn';
  return 'bad';
}

function qualityChip(v: number | null): string | undefined {
  if (v === null) return undefined;
  if (v >= 95) return 'GOOD';
  if (v >= 90) return 'WATCH';
  return 'LOW';
}

/** Short payout chip from the sheet's disbursement wording. */
function payoutChip(total: number | null, disbursement: KpiDisbursementItem[]): string | undefined {
  const p = payoutFor(total, disbursement);
  if (p.startsWith('Full')) return 'FULL KPI';
  if (p.startsWith('Half')) return 'HALF KPI';
  if (p.startsWith('One-fourth')) return 'QUARTER KPI';
  if (p.startsWith('No KPI')) return 'NO KPI';
  return undefined;
}

function sharePct(n: number, total: number): number {
  return total > 0 ? (n / total) * 100 : 0;
}

export default function KpiPage() {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTeamLeader = role === 'team-leader';
  const isAdvisor = role === 'advisor';
  const isTeamViewer = role === 'team-leader' || isReviewerRole(role);

  const [data, setData] = useState<KpiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sort, setSort] = useState<SortKey>('total-desc');

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  const load = useCallback(
    async (refresh: boolean) => {
      if (refresh) clearClientFetchCache();
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        // Team Leader refresh bypasses the Apps Script cache (fresh
        // sheet read); everyone else re-reads the cached snapshot.
        const url = refresh && isTeamLeader ? '/api/kpi?refresh=1' : '/api/kpi';
        const res = await api<KpiResponse>(url);
        setData(res.data ?? null);
      } catch (e) {
        setError(String((e as Error)?.message || e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isTeamLeader],
  );

  useEffect(() => {
    if (sessionStatus === 'authenticated') load(false);
  }, [sessionStatus, load]);

  const rows = useMemo(() => {
    const list = [...(data?.advisors ?? [])];
    const q = search.trim().toLowerCase();
    const filtered = list.filter((a) => {
      if (categoryFilter !== 'All' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q);
    });
    filtered.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      const at = a.totalScore ?? -1;
      const bt = b.totalScore ?? -1;
      return sort === 'total-desc' ? bt - at : at - bt;
    });
    return filtered;
  }, [data, search, categoryFilter, sort]);

  const myRow: KpiAdvisor | null = isAdvisor ? (data?.advisors?.[0] ?? null) : null;
  const counts = data?.counts;
  const attention = (counts?.C ?? 0) + (counts?.D ?? 0);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">KPI Performance</h1>
        <p className="mt-1 text-sm text-slate-500">
          {data?.period ? `${data.period} · ` : ''}Live from Google Sheets — Digital Productivity Report
        </p>
        <p className="mt-1 text-sm text-slate-500">
          {session?.user?.name || session?.user?.email}
          {role === 'team-leader' && (
            <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
              Team Leader
            </span>
          )}
          {isReviewerRole(role) && (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {roleLabel(role)}
            </span>
          )}
          {role === 'advisor' && (
            <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              Advisor
            </span>
          )}
        </p>
      </div>
      <div className="text-right">
        <p className="text-sm font-semibold text-slate-800">{data?.period ?? '—'}</p>
        <p className="text-xs text-slate-400">
          Last synced: {data?.fetchedAt ? formatDhakaDateTime(data.fetchedAt) : '—'}
        </p>
        <UiSdkButton variant="unstyled" size="unstyled"
          type="button"
          onClick={() => load(true)}
          disabled={loading || refreshing}
          className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600 disabled:opacity-50"
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </UiSdkButton>
      </div>
    </div>
  );

  if (sessionStatus !== 'authenticated') {
    return (
      <div className="mt-16 space-y-3">
        <p className="sr-only">
          {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
        </p>
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
      </div>
    );
  }

  if (role === 'viewer') {
    return (
      <div>
        {header}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Not available for your role</h2>
          <p className="mt-1 text-sm text-slate-500">
            KPI Performance is for advisors, the Team Leader, and reviewers. Viewer accounts can only see Lead
            Analytics Performance.
          </p>
        </div>
      </div>
    );
  }

  // Rendered only from the API data — no hardcoded fallback: if the
  // sheet stops carrying a structure or rule, the section says so
  // instead of showing a stale month's numbers.
  const structure = data?.structure ?? [];
  const categories = data?.categories ?? [];
  const disbursement = data?.disbursement ?? [];
  const rules = data?.rules ?? [];
  const hasCalc = structure.length > 0 || categories.length > 0 || disbursement.length > 0 || rules.length > 0;
  /** Max score for a component, looked up in the sheet's structure. */
  const maxFor = (key: string): number | null => {
    const hit = structure.find((s) => s.component.toLowerCase().includes(key.toLowerCase()));
    return hit ? hit.maxScore : null;
  };
  /** "min–max" band text for a category letter, from the sheet. */
  const bandRange = (band: string): string => {
    const hit = categories.find((c) => c.band === band);
    return hit ? `${hit.min}–${hit.max}` : '—';
  };
  /** Threshold of the half-KPI disbursement rule, from the sheet. */
  const halfMin = disbursement.find((d) => d.text.toLowerCase().includes('half'))?.min ?? null;
  /** Total max score, from the sheet's "Total" structure row. */
  const totalMax = structure.find((s) => s.component.toLowerCase() === 'total')?.maxScore ?? null;

  return (
    <div>
      {header}

      {error && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <p className="font-semibold">KPI could not be loaded.</p>
          <p className="mt-1">{error}</p>
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            onClick={() => load(false)}
            className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
          >
            Retry
          </UiSdkButton>
        </div>
      )}

      {loading && !data && !error && (
        <div className="mt-6 space-y-3" aria-label="Loading KPI">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      )}

      {data && (
        <>
          {/* ---- Summary cards (compact) ---- */}
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {isTeamViewer && (
              <>
                <KpiCard
                  compact
                  label="Team Average"
                  value={data.teamAverage === null ? '—' : String(data.teamAverage)}
                  unit={data.teamAverage === null ? undefined : '%'}
                  icon={<IconPercent />}
                  iconClass="bg-indigo-100 text-indigo-700"
                  tone={qualityTone(data.teamAverage)}
                  chip={qualityChip(data.teamAverage)}
                  subtext="Quality average · KPI sheet"
                  bar={{ pct: data.teamAverage, tickPct: 95 }}
                  info="Team average Quality % from the KPI sheet (row 35) — the sheet's own figure. Bar tick = 95% (full Quality marks band)."
                />
                <KpiCard
                  compact
                  label="Total Advisors"
                  value={String(data.totalAdvisors)}
                  icon={<IconUsers />}
                  iconClass="bg-slate-100 text-slate-700"
                  tone="neutral"
                  subtext={`KPI rows · ${data.period}`}
                  info={`Advisors with a KPI row in ${data.period}.`}
                />
                <KpiCard
                  compact
                  label="Category A"
                  value={String(counts?.A ?? 0)}
                  unit={`/ ${data.totalAdvisors}`}
                  icon={<IconCheck />}
                  iconClass="bg-emerald-100 text-emerald-700"
                  tone={(counts?.A ?? 0) > 0 ? 'good' : 'neutral'}
                  chip="FULL KPI"
                  subtext={`Band ${bandRange('A')} · ${Math.round(sharePct(counts?.A ?? 0, data.totalAdvisors))}% of team`}
                  bar={{ pct: sharePct(counts?.A ?? 0, data.totalAdvisors) }}
                  info={`Advisors scoring ${categories.find((c) => c.band === 'A')?.min ?? 80} or above — full KPI amount per the sheet's disbursement rules.`}
                />
                <KpiCard
                  compact
                  label="Needs Attention (C + D)"
                  value={String(attention)}
                  unit={`/ ${data.totalAdvisors}`}
                  icon={<IconAlert />}
                  iconClass="bg-amber-100 text-amber-700"
                  tone={attention === 0 ? 'good' : (counts?.D ?? 0) > 0 ? 'bad' : 'warn'}
                  chip={attention === 0 ? 'GOOD' : (counts?.D ?? 0) > 0 ? 'HIGH' : 'WATCH'}
                  subtext={`C ${counts?.C ?? 0} · D ${counts?.D ?? 0}${halfMin !== null ? ` · below ${halfMin} half-KPI mark` : ''}`}
                  segments={[
                    { pct: sharePct(counts?.A ?? 0, data.totalAdvisors), className: 'bg-emerald-600' },
                    { pct: sharePct(counts?.B ?? 0, data.totalAdvisors), className: 'bg-sky-500' },
                    { pct: sharePct(counts?.C ?? 0, data.totalAdvisors), className: 'bg-violet-500' },
                    { pct: sharePct(counts?.D ?? 0, data.totalAdvisors), className: 'bg-rose-600' },
                  ]}
                  info="Advisors in the lower bands — the payout for each band is in the KPI disbursement rules below. Bar shows the A/B/C/D team split."
                />
              </>
            )}
            {isAdvisor && myRow && (
              <>
                <KpiCard
                  compact
                  label="My Total Score"
                  value={num(myRow.totalScore)}
                  unit={totalMax !== null ? `/ ${totalMax}` : undefined}
                  icon={<IconCheck />}
                  iconClass="bg-emerald-100 text-emerald-700"
                  tone={categoryTone(myRow.category)}
                  chip={payoutChip(myRow.totalScore, disbursement)}
                  subtext={`Category ${myRow.category || '—'} · ${payoutFor(myRow.totalScore, disbursement)}`}
                  bar={{
                    pct:
                      myRow.totalScore !== null && totalMax
                        ? (myRow.totalScore / totalMax) * 100
                        : null,
                    tickPct:
                      totalMax
                        ? ((categories.find((c) => c.band === 'A')?.min ?? 80) / totalMax) * 100
                        : undefined,
                  }}
                  info={`Your total KPI score for ${data.period}, exactly as in the sheet. Bar tick = Category A mark.`}
                />
                <KpiCard
                  compact
                  label="My Category"
                  value={myRow.category || '—'}
                  icon={<IconUsers />}
                  iconClass="bg-slate-100 text-slate-700"
                  tone={categoryTone(myRow.category)}
                  chip={payoutChip(myRow.totalScore, disbursement)}
                  subtext={`Band ${bandRange(myRow.category)} · ${payoutFor(myRow.totalScore, disbursement)}`}
                  bar={{
                    pct:
                      myRow.totalScore !== null && totalMax
                        ? (myRow.totalScore / totalMax) * 100
                        : null,
                    tickPct:
                      totalMax
                        ? ((categories.find((c) => c.band === 'A')?.min ?? 80) / totalMax) * 100
                        : undefined,
                  }}
                  info="Your category band and the KPI payout it earns per the sheet's disbursement rules."
                />
                <KpiCard
                  compact
                  label="Team Average"
                  value={data.teamAverage === null ? '—' : String(data.teamAverage)}
                  unit={data.teamAverage === null ? undefined : '%'}
                  icon={<IconPercent />}
                  iconClass="bg-indigo-100 text-indigo-700"
                  tone={qualityTone(data.teamAverage)}
                  chip={qualityChip(data.teamAverage)}
                  subtext="Quality average · KPI sheet"
                  bar={{ pct: data.teamAverage, tickPct: 95 }}
                  info="Team average Quality % from the KPI sheet (row 35) — the sheet's own figure. Bar tick = 95% (full Quality marks band)."
                />
              </>
            )}
          </div>

          {/* ---- Advisor with no KPI row ---- */}
          {isAdvisor && data.noKpiRow && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">No KPI row found for you</h2>
              <p className="mt-1 text-sm text-slate-500">
                The {data.period} KPI sheet has no row for your I-help ID. Please check with the Team
                Leader — your row may be missing from the sheet.
              </p>
            </div>
          )}

          {/* ---- KPI table ---- */}
          {rows.length > 0 && (
            <section aria-label="KPI table" className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                <h2 className="text-base font-semibold text-slate-900">
                  {isAdvisor ? `My KPI — ${data.period}` : `Advisor KPI — ${data.period}`}
                </h2>
                <span className="text-sm text-slate-400">
                  {rows.length} of {data.advisors.length} advisor{data.advisors.length === 1 ? '' : 's'}
                </span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {!isAdvisor && (
                    <>
                      <label htmlFor="kpi-search" className="sr-only">
                        Search by name or ID
                      </label>
                      <Input
                        id="kpi-search"
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search name or ID…"
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
                      />
                      <label htmlFor="kpi-category" className="sr-only">
                        Filter by category
                      </label>
                      <Select
                        id="kpi-category"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
                      >
                        <option value="All">All categories</option>
                        {categories.length > 0
                          ? categories.map((c) => (
                              <option key={c.band} value={c.band}>
                                {c.band} ({c.min}–{c.max})
                              </option>
                            ))
                          : ['A', 'B', 'C', 'D'].map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                      </Select>
                    </>
                  )}
                  <label htmlFor="kpi-sort" className="sr-only">
                    Sort rows
                  </label>
                  <Select
                    id="kpi-sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortKey)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
                  >
                    <option value="total-desc">Total score: high to low</option>
                    <option value="total-asc">Total score: low to high</option>
                    <option value="name">Name: A to Z</option>
                  </Select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                      <th scope="col" className="px-4 py-3 font-semibold">ID</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Advisor</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Lag{maxFor('Lag') !== null ? ` (max ${maxFor('Lag')})` : ''}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Login{maxFor('Login') !== null ? ` (max ${maxFor('Login')})` : ''}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Logout{maxFor('Logout') !== null ? ` (max ${maxFor('Logout')})` : ''}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Quality{maxFor('Quality') !== null ? ` (max ${maxFor('Quality')})` : ''}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Exam{maxFor('Exam') !== null ? ` (max ${maxFor('Exam')})` : ''}</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Total</th>
                      <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr key={a.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-600">{a.id}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{a.name}</td>
                        <td className="px-4 py-3"><ComponentCell value={pct(a.lagPct)} score={num(a.lagScore)} /></td>
                        <td className="px-4 py-3"><ComponentCell value={pct(a.loginPct)} score={num(a.loginScore)} /></td>
                        <td className="px-4 py-3"><ComponentCell value={pct(a.logoutPct)} score={num(a.logoutScore)} /></td>
                        <td className="px-4 py-3"><ComponentCell value={pct(a.qualityPct)} score={num(a.qualityScore)} /></td>
                        <td className="px-4 py-3">
                          <ComponentCell value={a.exam === null ? '—' : `${a.exam} / 20`} score={num(a.examScore)} />
                        </td>
                        <td className="px-4 py-3 text-base font-bold text-slate-900">{num(a.totalScore)}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${categoryClass(a.category)}`}>
                            {a.category || '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-400">
                Scores are shown exactly as in the sheet — the portal does not recalculate them. A “—”
                means the sheet cell is blank or holds a formula error.
              </p>
            </section>
          )}

          {isTeamViewer && rows.length === 0 && !loading && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">No advisors match</h2>
              <p className="mt-1 text-sm text-slate-500">
                Try clearing the search or choosing a different category.
              </p>
            </div>
          )}

          {/* ---- How KPI is calculated ---- */}
          <section aria-label="How KPI is calculated" className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">How KPI is calculated</h2>
            <p className="mt-1 text-sm text-slate-500">
              From the Digital Productivity Report, KPI tab ({data.period}).
              {totalMax !== null ? ` The components add up to ${totalMax}.` : ''}
            </p>
            {!hasCalc ? (
              <p className="mt-4 text-sm text-slate-500">
                The KPI structure and rules were not found in the sheet — please check the KPI tab
                layout (structure rows 41–47, rules rows 49–62).
              </p>
            ) : (
            <div className="mt-4 grid gap-6 md:grid-cols-2">
              <div>
                {structure.length > 0 && (
                  <>
                <h3 className="text-sm font-semibold text-slate-800">Components</h3>
                <table className="mt-2 w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                      <th scope="col" className="py-2 text-left font-semibold">Component</th>
                      <th scope="col" className="py-2 text-right font-semibold">Max score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {structure.map((s) => (
                      <tr key={s.component} className="border-b border-slate-50 last:border-0">
                        <td className="py-2 text-slate-700">{s.component}</td>
                        <td className="py-2 text-right font-semibold text-slate-900">{s.maxScore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                  </>
                )}
                {categories.length > 0 && (
                  <>
                <h3 className="mt-5 text-sm font-semibold text-slate-800">Categories</h3>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {categories.map((c) => (
                    <li key={c.band} className="flex items-center gap-2">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${categoryClass(c.band)}`}>
                        {c.band}
                      </span>
                      {c.min}–{c.max}
                    </li>
                  ))}
                </ul>
                  </>
                )}
              </div>
              <div>
                {disbursement.length > 0 && (
                  <>
                <h3 className="text-sm font-semibold text-slate-800">KPI disbursement</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {disbursement.map((d) => (
                    <li key={d.min}>{d.text}</li>
                  ))}
                </ul>
                  </>
                )}
                {rules.length > 0 && (
                  <>
                <h3 className="mt-5 text-sm font-semibold text-slate-800">Other rules</h3>
                <dl className="mt-2 space-y-2 text-sm">
                  {rules.map((r) => (
                    <div key={r.title}>
                      <dt className="font-semibold text-slate-800">{r.title}</dt>
                      <dd className="text-slate-600">{r.text}</dd>
                    </div>
                  ))}
                </dl>
                  </>
                )}
              </div>
            </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
