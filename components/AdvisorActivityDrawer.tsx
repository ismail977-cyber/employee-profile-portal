// Individual advisor detail drawer for the Live Team Activity Dashboard.
// Shows one advisor's sessions for the selected day, a per-activity
// breakdown, and — Team Leader only — a Stop button on a running
// activity (reason required, 1–500 chars). Advisors and QA see no
// Stop button. Matches the LeadDetailDrawer shell (fixed overlay,
// right-side panel, Escape to close).

'use client';

import { clientFetch } from '@/lib/client-fetch-cache';
import { Textarea } from '@/components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from '@/components/Avatar';
import ActivityIcon from '@/components/ActivityIcon';
import {
  formatDhakaDate,
  formatDhakaTime,
  formatDuration,
  type ActivitySessionDto,
  type AdvisorDetailDto,
  type TeamAdvisorDto,
} from '@/lib/activity-format';

// Activity data fetches time out after 15s: a hung request shows a clear
// on-screen message instead of spinning forever.
const FETCH_TIMEOUT_MS = 15000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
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
      throw new Error('Request took too long — please try Refresh.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}

function statusPill(status: string) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
        Active
      </span>
    );
  }
  if (status === 'force_stopped') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
        Stopped by TL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
      Completed
    </span>
  );
}

export default function AdvisorActivityDrawer({
  advisor,
  date,
  isTeamLeader,
  onClose,
  onStopped,
}: {
  advisor: TeamAdvisorDto;
  date: string; // yyyy-MM-dd (Asia/Dhaka) the board is viewing
  isTeamLeader: boolean;
  onClose: () => void;
  onStopped: () => void;
}) {
  const [detail, setDetail] = useState<AdvisorDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Stop dialog
  const [stopOpen, setStopOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState('');
  const [stopDone, setStopDone] = useState('');

  // Focus management: move focus into the drawer when it opens and hand
  // it back to the control that opened it when it closes, so keyboard
  // users are never stranded.
  const panelRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<Element | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    prevFocusRef.current = document.activeElement;
    panelRef.current?.focus();
    return () => {
      (prevFocusRef.current as HTMLElement | null)?.focus?.();
    };
  }, []);
  // When the Stop panel opens, focus its reason field.
  useEffect(() => {
    if (stopOpen) reasonRef.current?.focus();
  }, [stopOpen]);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from: date, to: date });
      const json = await api<{ data: AdvisorDetailDto }>(
        `/api/activity/team/advisor/${encodeURIComponent(advisor.employeeId)}?${qs.toString()}`,
      );
      setDetail(json.data);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this advisor’s activity.');
    } finally {
      setLoading(false);
    }
  }, [advisor.employeeId, date]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Escape closes the Stop panel first; only then the whole drawer.
      if (stopOpen) {
        setStopOpen(false);
        setReason('');
        setStopError('');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, stopOpen]);

  // The active session may have started before the viewed day, so it may
  // not be in the range fetch — merge it in from the live board data.
  const sessions: ActivitySessionDto[] = (() => {
    const list = detail?.sessions ?? [];
    const active = advisor.activeSession;
    if (active && !list.some((s) => s.id === active.id)) return [active, ...list];
    return list;
  })();
  const activeSession = advisor.activeSession ?? sessions.find((s) => s.status === 'active') ?? null;

  const doStop = async () => {
    const clean = reason.trim();
    if (!clean) {
      setStopError('A reason is required to stop an activity.');
      return;
    }
    if (clean.length > 500) {
      setStopError('The reason must be 500 characters or fewer.');
      return;
    }
    setStopping(true);
    setStopError('');
    try {
      const json = await api<{ data: ActivitySessionDto }>('/api/activity/team/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId: advisor.employeeId, reason: clean }),
      });
      const stopped = json.data;
      setStopDone(
        `Stopped at ${formatDhakaTime(stopped.endTime)} — ${formatDuration(stopped.durationSeconds)} tracked. Reason: ${clean}`,
      );
      setStopOpen(false);
      setReason('');
      onStopped();
      await loadDetail();
    } catch (e) {
      setStopError(e instanceof Error ? e.message : 'Could not stop the activity.');
    } finally {
      setStopping(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-label={`${advisor.name} — activity details`}>
      <button aria-label="Close advisor details" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col overflow-y-auto bg-white shadow-xl focus:outline-none"
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <Avatar name={advisor.name} photoUrl={advisor.photoUrl} size="md" />
            <div>
              <h2 className="text-base font-bold text-slate-900">{advisor.name}</h2>
              <p className="text-sm text-slate-500">
                {advisor.employeeId} · {advisor.designation}
                {advisor.team ? ` · ${advisor.team}` : ''}
              </p>
              <p className="text-xs text-slate-400">{formatDhakaDate(date)}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg px-2 py-1 text-xl font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          {stopDone && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {stopDone}
            </div>
          )}

          {/* Summary */}
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-slate-50 px-2 py-3">
              <p className="text-lg font-bold text-slate-900">{formatDuration(detail?.totalSeconds ?? advisor.todayTotalSeconds)}</p>
              <p className="text-xs text-slate-500">Tracked</p>
            </div>
            <div className="rounded-xl bg-slate-50 px-2 py-3">
              <p className="text-lg font-bold text-slate-900">{detail?.completedCount ?? advisor.todayCompletedCount}</p>
              <p className="text-xs text-slate-500">Completed</p>
            </div>
            <div className="rounded-xl bg-slate-50 px-2 py-3">
              <p className="text-lg font-bold text-slate-900">{formatDuration(detail?.avgSeconds ?? 0)}</p>
              <p className="text-xs text-slate-500">Avg duration</p>
            </div>
          </div>

          {/* Active session + Stop (Team Leader only) */}
          {activeSession && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-emerald-700">
                      <ActivityIcon icon={activeSession.icon} size={16} />
                    </span>
                    {activeSession.activityName}
                    {statusPill(activeSession.status)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Started {formatDhakaTime(activeSession.startTime)} · still running
                  </p>
                </div>
                {isTeamLeader && !stopOpen && (
                  <button
                    onClick={() => setStopOpen(true)}
                    className="shrink-0 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                  >
                    Stop activity
                  </button>
                )}
              </div>
              {isTeamLeader && stopOpen && (
                <div className="mt-4 rounded-lg border border-red-200 bg-white p-3">
                  <label className="block text-xs font-semibold text-slate-700" htmlFor="stop-reason">
                    Reason for stopping (required)
                  </label>
                  <Textarea
                    id="stop-reason"
                    ref={reasonRef}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                    maxLength={500}
                    placeholder="e.g. Shift ended — advisor forgot to stop the timer"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-red-500 focus:outline-none"
                  />
                  <p className="mt-1 text-right text-xs text-slate-400">{reason.length}/500</p>
                  {stopError && (
                    <p role="alert" className="mt-1 text-sm text-red-700">
                      {stopError}
                    </p>
                  )}
                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={doStop}
                      disabled={stopping || reason.trim().length === 0}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {stopping ? 'Stopping…' : 'Confirm stop'}
                    </button>
                    <button
                      onClick={() => {
                        setStopOpen(false);
                        setReason('');
                        setStopError('');
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    The original start time is preserved. This stop is recorded in the audit log with your name and
                    this reason.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Per-activity breakdown */}
          {detail && detail.byActivity.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-slate-900">By activity</h3>
              <ul className="mt-2 space-y-1.5">
                {detail.byActivity.map((a) => (
                  <li key={a.name} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2 font-medium text-slate-800">
                      <ActivityIcon icon={a.icon} size={16} />
                      {a.name}
                      <span className="text-xs text-slate-400">× {a.count}</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-800">{formatDuration(a.seconds)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Sessions */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Sessions — {formatDhakaDate(date)}</h3>
            {loading ? (
              <div className="mt-2 space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : error ? (
              <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                {error}
              </p>
            ) : sessions.length === 0 ? (
              <p className="mt-2 rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
                No activity tracked on this day.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {sessions.map((s) => (
                  <li key={s.id} className="rounded-lg border border-slate-200 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          <ActivityIcon icon={s.icon} size={16} />
                        </span>
                        {s.activityName}
                      </span>
                      {statusPill(s.status)}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDhakaTime(s.startTime)} – {s.endTime ? formatDhakaTime(s.endTime) : 'still running'} ·{' '}
                      {s.endTime ? formatDuration(s.durationSeconds) : 'running now'}
                      {s.status === 'force_stopped' && s.stopReason ? ` · Stopped by ${s.stoppedBy || 'Team Leader'}: ${s.stopReason}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
