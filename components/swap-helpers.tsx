// Shared client helpers for the Roster Swap pages.
//
// NOTE (integration): the swap API types/helpers live in `@/lib/swap`
// (built by a parallel worker). This file assumes:
//   - `SWAP_STATUS_LABELS: Record<SwapStatus, string>`
//   - `SWAP_STATUS_TONE: Record<SwapStatus, { pill: string }>` — the
//     full badge class lives in `.pill`.
//   - `swapApi<T>(url, init?)` — a 15s-timeout fetch that returns the
//     whole `{ ok: true, data }` envelope as T (same as the Team Roster
//     page's local `api` helper), so call sites use
//     `swapApi<{ data: ... }>` and read `json.data`.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { useEffect, useState, type ReactNode } from 'react';
import { SWAP_STATUS_LABELS, SWAP_STATUS_TONE, type SwapStatus } from '@/lib/swap';
import {
  dhakaTodayIso,
  type RosterDay,
  type RosterMonthCell,
  type RosterMonthResponse,
  type RosterStatus,
} from '@/lib/activity-format';

// Roster fetches time out after 15s: a hung request shows a clear
// on-screen message instead of spinning forever (same as /roster).
const FETCH_TIMEOUT_MS = 15000;

/** 15s-timeout fetch unwrapping the { ok, data } envelope. */
export async function rosterApi<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await clientFetch(url, { ...init, signal: controller.signal });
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

// ---------------------------------------------------------------------------
// Own I-help ID
// ---------------------------------------------------------------------------
// The session JWT does not carry iHelpId. The signed-in user's own roster
// day (GET /api/roster?date=...) is advisor-scoped server-side and
// returns their I-help ID — fetch it once and match it against the month
// grid rows. Team Leader / QA have no roster row, so they get ''.
/** The signed-in user's own I-help ID ('' for TL/QA / no roster row). */
export function useOwnIHelpId(): { iHelpId: string; loading: boolean; error: string } {
  const [iHelpId, setIHelpId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const json = await rosterApi<{ data: RosterDay }>(`/api/roster?date=${dhakaTodayIso()}`);
        if (!cancelled) setIHelpId(json.data?.iHelpId || '');
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load your roster identity.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { iHelpId, loading, error };
}

// ---------------------------------------------------------------------------
// Month grid
// ---------------------------------------------------------------------------

export function useRosterMonth(
  year: number,
  month: number,
  enabled: boolean,
): { roster: RosterMonthResponse | null; loading: boolean; error: string } {
  const [roster, setRoster] = useState<RosterMonthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoading(true);
    rosterApi<{ data: RosterMonthResponse }>(`/api/roster/month?year=${year}&month=${month}`)
      .then((json) => {
        if (cancelled) return;
        setRoster(json.data);
        setError('');
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the roster.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year, month, enabled]);

  return { roster, loading, error };
}

// ---------------------------------------------------------------------------
// Status badge (SWAP_STATUS_LABELS + SWAP_STATUS_TONE from lib/swap)
// ---------------------------------------------------------------------------

const TONE_CLASSES: Record<string, string> = {
  slate: 'bg-slate-100 text-slate-600',
  sky: 'bg-sky-50 text-sky-700',
  amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-50 text-red-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  green: 'bg-emerald-50 text-emerald-700',
  yellow: 'bg-amber-100 text-amber-800',
};

/** Resolve SWAP_STATUS_TONE to a badge class. The tone is an object
 *  with a full `.pill` class; a plain string tone (full class or
 *  semantic name) is handled too, for forward-compatibility. */
export function statusToneClass(status: SwapStatus): string {
  const tone = SWAP_STATUS_TONE[status] as unknown;
  if (
    tone &&
    typeof tone === 'object' &&
    'pill' in tone &&
    typeof (tone as { pill: unknown }).pill === 'string'
  ) {
    return (tone as { pill: string }).pill;
  }
  if (typeof tone === 'string') {
    if (tone.includes('bg-')) return tone;
    return TONE_CLASSES[tone] ?? TONE_CLASSES.slate;
  }
  return TONE_CLASSES.slate;
}

export function StatusBadge({ status }: { status: SwapStatus }) {
  return <span className={statusToneClass(status)}>{SWAP_STATUS_LABELS[status]}</span>;
}

// ---------------------------------------------------------------------------
// Roster cell display (same pill colours as the Team Roster page)
// ---------------------------------------------------------------------------

export function cellPillClass(status: RosterStatus): string {
  if (status === 'on-shift') return 'bg-sky-50 text-sky-700';
  if (status === 'off') return 'bg-amber-100 text-amber-800';
  if (status === 'regine') return 'bg-red-50 text-red-700';
  return 'bg-slate-100 text-slate-600';
}

/** Human shift text for a month-grid cell: '14:00-23:00 (Night Shift)',
 *  'OFF', 'Regine', or '—' for no roster. */
export function shiftLabel(cell: RosterMonthCell | undefined): string {
  if (!cell) return '—';
  if (cell.status === 'on-shift') return cell.name ? `${cell.label} (${cell.name})` : cell.label || '—';
  if (cell.status === 'off') return 'OFF';
  if (cell.status === 'regine') return 'Regine';
  return '—';
}

// ---------------------------------------------------------------------------
// Inline confirm box (preferred over window.confirm, ReconciliationForm
// pattern) — a small confirm step inside a drawer/dialog.
// ---------------------------------------------------------------------------

export function ConfirmBox({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  danger,
}: {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <div
      role="alert"
      className={`rounded-lg border px-3 py-2 text-sm ${
        danger ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'
      }`}
    >
      <p className="font-semibold">{title}</p>
      {body && <div className="mt-1">{body}</div>}
      <div className="mt-3 flex gap-2">
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={onConfirm}
          disabled={busy}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50 ${
            danger ? 'bg-red-600 hover:bg-red-700' : 'bg-brand-600 hover:bg-brand-700'
          }`}
        >
          {busy ? 'Working…' : confirmLabel}
        </UiSdkButton>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={onCancel}
          disabled={busy}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </UiSdkButton>
      </div>
    </div>
  );
}
