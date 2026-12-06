// KPI Performance — SERVER ONLY.
// Calls the Apps Script `kpi` action (same API key as the rest of the
// portal, via lib/appscript — never in the client). The sheet
// ("Digital Productivity Report", tab "KPI ") is the source of truth;
// the portal displays sheet values as-is and never recomputes scores.
import { callAppsScript } from '@/lib/appscript';
import type {
  KpiAdvisor,
  KpiCategoryBand,
  KpiData,
  KpiDisbursementItem,
  KpiRule,
  KpiStructureItem,
} from '@/lib/types';

export type { KpiAdvisor, KpiData } from '@/lib/types';

function kpiError_(message: string): Error {
  return new Error(`KPI could not be loaded: ${message}`);
}

function numOrNull_(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asStr_(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

/** Current "Month YYYY" in Asia/Dhaka — used ONLY when the API omits
 *  the period (the Apps Script action always derives it from the
 *  sheet's B1 date first). */
function currentPeriod_(): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

/** The KPI table for the period named in the sheet (B1 date). `refresh` forces a fresh sheet read,
 *  bypassing the Apps Script cache — honored by the caller only for the
 *  Team Leader. Missing file/tab -> throws (the route turns it into a
 *  503 with a Retry affordance on the page). */
export async function getKpi(refresh = false): Promise<KpiData> {
  let json: unknown;
  try {
    ({ json } = await callAppsScript({ action: 'kpi', ...(refresh ? { refresh: '1' } : {}) }));
  } catch (e) {
    throw kpiError_(String((e as Error)?.message || e));
  }
  const d = json as { ok?: boolean; error?: string } & Partial<KpiData>;
  if (!d || d.ok !== true) throw kpiError_(d?.error || 'kpi returned an unexpected response');
  const counts =
    d.counts && typeof d.counts === 'object'
      ? { A: d.counts.A || 0, B: d.counts.B || 0, C: d.counts.C || 0, D: d.counts.D || 0 }
      : { A: 0, B: 0, C: 0, D: 0 };
  return {
    period: typeof d.period === 'string' && d.period ? d.period : currentPeriod_(),
    title: typeof d.title === 'string' ? d.title : null,
    teamAverage: numOrNull_(d.teamAverage),
    totalAdvisors: typeof d.totalAdvisors === 'number' ? d.totalAdvisors : 0,
    counts,
    structure: Array.isArray(d.structure)
      ? (d.structure as Partial<KpiStructureItem>[])
          .map((s) => ({ component: asStr_(s.component), maxScore: numOrNull_(s.maxScore) ?? 0 }))
          .filter((s) => s.component !== '')
      : [],
    categories: Array.isArray(d.categories)
      ? (d.categories as Partial<KpiCategoryBand>[])
          .map((c) => ({ band: asStr_(c.band), min: numOrNull_(c.min) ?? 0, max: numOrNull_(c.max) ?? 0 }))
          .filter((c) => c.band !== '')
      : [],
    disbursement: Array.isArray(d.disbursement)
      ? (d.disbursement as Partial<KpiDisbursementItem>[])
          .map((x) => ({ min: numOrNull_(x.min) ?? 0, text: asStr_(x.text) }))
          .filter((x) => x.text !== '')
      : [],
    rules: Array.isArray(d.rules)
      ? (d.rules as Partial<KpiRule>[])
          .map((r) => ({ title: asStr_(r.title), text: asStr_(r.text) }))
          .filter((r) => r.title !== '' && r.text !== '')
      : [],
    advisors: Array.isArray(d.advisors)
      ? (d.advisors as Partial<KpiAdvisor>[]).map((a) => ({
          id: String(a.id || ''),
          name: String(a.name || ''),
          lagPct: numOrNull_(a.lagPct),
          lagScore: numOrNull_(a.lagScore),
          loginPct: numOrNull_(a.loginPct),
          loginScore: numOrNull_(a.loginScore),
          logoutPct: numOrNull_(a.logoutPct),
          logoutScore: numOrNull_(a.logoutScore),
          qualityPct: numOrNull_(a.qualityPct),
          qualityScore: numOrNull_(a.qualityScore),
          exam: numOrNull_(a.exam),
          examScore: numOrNull_(a.examScore),
          totalScore: numOrNull_(a.totalScore),
          category: String(a.category || ''),
        }))
      : [],
    fetchedAt: typeof d.fetchedAt === 'string' ? d.fetchedAt : null,
  };
}
