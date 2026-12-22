import { Button as UiSdkButton } from '@/components/ui/button';
// Premium KPI card for the Sales Analytics Dashboard.
// Keeps the old behaviour: the whole card is a button that filters the
// lead table (via onClick), and the active card gets the brand ring.
// Colours use the portal's theme-mapped Tailwind utilities so the card
// adapts to Light / Dark / Blue / Brand.

import type { ReactNode } from 'react';
import { Sparkline } from './charts';

export interface KpiTrend {
  /** Percent change, or point change when unit is 'pts'. Null = no base. */
  pct: number | null;
  unit?: '%' | 'pts';
  /** e.g. 'vs Previous 7 Days' */
  label: string;
  /** True when the direction is good for the business (direction rules
   *  differ per KPI: up is good for Purchased, down is good for Overdue). */
  good: boolean | null;
  /** When true, show a grey "unavailable" chip instead of a number. */
  unavailable?: boolean;
  unavailableText?: string;
}

export interface KpiRow {
  label: string;
  value: string;
}

export type KpiTone = 'good' | 'warn' | 'bad' | 'neutral';

interface KpiCardProps {
  label: string;
  value: string;
  icon: ReactNode;
  /** e.g. 'bg-indigo-100 text-indigo-700' (theme-mapped by globals.css). */
  iconClass: string;
  rows?: KpiRow[];
  /** Compact variant (≈96px, half height): status strip, chip,
   *  one subtext line, mini bar/segments. Default tall layout is
   *  unchanged for every other page. */
  compact?: boolean;
  tone?: KpiTone;
  /** Plain-word status chip, e.g. 'GOOD' / 'WATCH' / 'HIGH'. */
  chip?: string;
  /** Small unit suffix after the value, e.g. 'hrs' or '/ 15 days'. */
  unit?: string;
  /** Single context line under the value. */
  subtext?: string;
  /** Mini bar: fill pct (0–100) + optional black target tick pct. */
  bar?: { pct: number | null; tickPct?: number } | null;
  /** Segmented bar (e.g. present/absent/OFF attendance). */
  segments?: { pct: number; className: string }[] | null;
  trend?: KpiTrend | null;
  sparkline?: (number | null)[] | null;
  /** Caption under the sparkline. Defaults to 'Last 7 days'. */
  sparklineCaption?: string;
  progress?: { pct: number | null; label: string } | null;
  alert?: { text: string; tone: 'amber' | 'red' } | null;
  /** Tooltip text explaining the KPI and how it is calculated. */
  info: string;
  /** Optional: when given, the whole card is a button that runs onClick
   *  (on /leads it filters the lead table). When omitted, the card is a
   *  plain display-only div (on /analytics there is no table to filter). */
  onClick?: () => void;
  active?: boolean;
}

function trendChip(trend: KpiTrend) {
  if (trend.unavailable) {
    return (
      <span
        title={trend.unavailableText || 'Historical data unavailable'}
        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500"
      >
        {trend.unavailableText || 'Historical data unavailable'}
      </span>
    );
  }
  if (trend.pct === null) {
    return (
      <span
        title="No previous-period data to compare with"
        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500"
      >
        No previous data
      </span>
    );
  }
  const up = trend.pct > 0;
  const flat = trend.pct === 0;
  const good = trend.good;
  const cls = flat
    ? 'bg-slate-100 text-slate-500'
    : good
      ? 'bg-emerald-50 text-emerald-700'
      : 'bg-red-50 text-red-700';
  const arrow = flat ? '—' : up ? '▲' : '▼';
  const shown = trend.unit === 'pts' ? `${up ? '+' : ''}${trend.pct} pts` : `${up ? '+' : ''}${trend.pct}%`;
  return (
    <span title={`${shown} ${trend.label}`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>
      <span aria-hidden>{arrow}</span>
      {shown} {trend.label}
    </span>
  );
}

const COMPACT_STRIP: Record<KpiTone, string> = {
  good: 'bg-emerald-600',
  warn: 'bg-amber-600',
  bad: 'bg-rose-600',
  neutral: 'bg-slate-400',
};
const COMPACT_CHIP: Record<KpiTone, string> = {
  good: 'bg-emerald-100 text-emerald-700',
  warn: 'bg-amber-100 text-amber-700',
  bad: 'bg-rose-100 text-rose-700',
  neutral: 'bg-slate-100 text-slate-600',
};

export default function KpiCard({
  label,
  value,
  icon,
  iconClass,
  rows = [],
  compact = false,
  tone = 'neutral',
  chip,
  unit,
  subtext,
  bar,
  segments,
  trend,
  sparkline,
  sparklineCaption,
  progress,
  alert,
  info,
  onClick,
  active = false,
}: KpiCardProps) {
  if (compact) {
    const fillPct = bar?.pct === null || bar?.pct === undefined ? 0 : Math.min(Math.max(bar.pct, 0), 100);
    const tickPct = bar?.tickPct === undefined ? null : Math.min(Math.max(bar.tickPct, 0), 100);
    return (
      <div
        title={`${label}. ${info}`}
        className={`relative w-full overflow-hidden rounded-[14px] border bg-white py-3 pl-4 pr-3.5 shadow-sm ${
          active ? 'border-brand-600 ring-1 ring-brand-600' : 'border-slate-200'
        }`}
      >
        <span aria-hidden className={`absolute bottom-0 left-0 top-0 w-1 ${COMPACT_STRIP[tone]}`} />
        <span className="flex items-center gap-1.5">
          <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5 ${iconClass}`}>
            {icon}
          </span>
          <span className="truncate text-[10.5px] font-bold uppercase tracking-wide text-slate-500">{label}</span>
          {chip && (
            <span className={`ml-auto shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${COMPACT_CHIP[tone]}`}>
              {chip}
            </span>
          )}
        </span>
        <span className="mt-1.5 block text-[23px] font-extrabold leading-tight text-slate-900">
          {value}
          {unit && <small className="ml-1 text-xs font-semibold text-slate-400">{unit}</small>}
        </span>
        {subtext && <span className="block truncate text-[11.5px] text-slate-500">{subtext}</span>}
        {segments && segments.length > 0 ? (
          <span className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {segments.map((s, i) => (
              <span key={i} className={`block h-full ${s.className}`} style={{ width: `${Math.min(Math.max(s.pct, 0), 100)}%` }} />
            ))}
          </span>
        ) : bar ? (
          <span className="relative mt-2 block h-1.5 rounded-full bg-slate-100" aria-hidden>
            <span className={`block h-full rounded-full ${COMPACT_STRIP[tone]}`} style={{ width: `${fillPct}%` }} />
            {tickPct !== null && (
              <span
                className="absolute -top-0.5 h-2.5 w-0.5 rounded bg-slate-700"
                style={{ left: tickPct >= 100 ? 'calc(100% - 2px)' : `${tickPct}%` }}
              />
            )}
          </span>
        ) : null}
      </div>
    );
  }
  const clickable = typeof onClick === 'function';
  const Tag = (clickable ? 'button' : 'div') as 'button' | 'div';
  return (
    <Tag
      onClick={onClick}
      title={clickable ? `${label} — click to filter the lead table. ${info}` : `${label}. ${info}`}
      className={`group flex w-full flex-col rounded-2xl border bg-white p-4 text-left shadow-sm transition duration-200 sm:p-5 ${
        clickable ? 'hover:-translate-y-0.5 hover:shadow-md' : ''
      } ${active ? 'border-brand-600 ring-1 ring-brand-600' : 'border-slate-200 hover:border-brand-500'}`}
    >
      <span className="flex items-start justify-between gap-2">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>{icon}</span>
        {clickable ? (
          // The info text is already in the card button's title, so the
          // indicator stays decorative here (a nested button is invalid).
          <span
            title={info}
            aria-hidden
            className="flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-400"
          >
            i
          </span>
        ) : (
          // Display-only card: the "i" is the only way to reach the info
          // text, so it is a real focusable button with an accessible name.
          <UiSdkButton variant="unstyled" size="unstyled"
            type="button"
            title={info}
            aria-label={`About ${label}`}
            className="flex h-5 w-5 shrink-0 cursor-help items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-400"
          >
            i
          </UiSdkButton>
        )}
      </span>
      <span className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="mt-1 text-[28px] font-bold leading-none text-slate-900">{value}</span>
      {trend && <span className="mt-2.5">{trendChip(trend)}</span>}
      {progress && (
        <span className="mt-3 block">
          <span className="flex items-center justify-between text-xs text-slate-500">
            <span>{progress.label}</span>
            <span className="font-semibold text-slate-700">{progress.pct === null ? '—' : `${progress.pct}%`}</span>
          </span>
          <span className="mt-1.5 block h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <span
              className="block h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${progress.pct === null ? 0 : Math.min(Math.max(progress.pct, 0), 100)}%` }}
            />
          </span>
        </span>
      )}
      <span className="mt-3 space-y-1 border-t border-slate-100 pt-3">
        {rows.map((r) => (
          <span key={r.label} className="flex items-center justify-between text-[13px]">
            <span className="text-slate-500">{r.label}</span>
            <span className="font-semibold text-slate-800">{r.value}</span>
          </span>
        ))}
      </span>
      {sparkline && sparkline.length > 1 && (
        <span className="mt-3 block">
          <Sparkline values={sparkline} />
          <span className="mt-1 block text-[11px] text-slate-400">{sparklineCaption ?? 'Last 7 days'}</span>
        </span>
      )}
      {alert && (
        <span
          className={`mt-3 rounded-lg px-2.5 py-2 text-xs font-medium leading-snug ${
            alert.tone === 'red' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'
          }`}
        >
          {alert.text}
        </span>
      )}
    </Tag>
  );
}

// --- Simple line icons (stroke style, no emoji) ---

function iconWrap(children: ReactNode) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

export const IconUsers = () => iconWrap(<><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>);
export const IconCheck = () => iconWrap(<><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></>);
export const IconClock = () => iconWrap(<><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>);
export const IconAlert = () => iconWrap(<><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>);
export const IconCalendar = () => iconWrap(<><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></>);
export const IconPhone = () => iconWrap(<><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></>);
export const IconPercent = () => iconWrap(<><line x1="19" y1="5" x2="5" y2="19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>);
