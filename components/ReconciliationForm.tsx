// Time Correction request form (Phase 4) — advisors ask the Team Leader
// to fix an entry's times, or to record an activity they missed entirely.
// The activity of an existing entry is FIXED (a correction corrects
// times); only a missed activity lets the advisor pick the activity.
// Client-side validation mirrors the server; the server re-checks
// everything (range, 12h cap, future, overlap, duplicate pending).
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { clientFetch } from '@/lib/client-fetch-cache';
import { DateTimePicker, Select, Textarea } from '@/components/ui';
import { useEffect, useState } from 'react';
import ActivityIcon from '@/components/ActivityIcon';
import {
  addDaysIso,
  dhakaTodayIso,
  formatDhakaDateTime,
  formatDhakaTime,
  formatDuration,
  type ActivityCategoryDto,
  type ActivitySessionDto,
  type ReconciliationRequestDto,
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

/** "2026-12-04T10:30" for a datetime-local input (local components). */
function toLocalInputValue(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function ReconciliationForm({
  categories,
  onClose,
  onSubmitted,
}: {
  categories: ActivityCategoryDto[];
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [sessions, setSessions] = useState<ActivitySessionDto[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');

  const [entryId, setEntryId] = useState('missed');
  const [activityId, setActivityId] = useState('');
  const [reqStart, setReqStart] = useState('');
  const [reqEnd, setReqEnd] = useState('');
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');

  // Entries that can be corrected: the advisor's ended sessions from the
  // last 30 days. A still-running session cannot be corrected — end it
  // first (the server enforces the same rule).
  useEffect(() => {
    (async () => {
      try {
        const today = dhakaTodayIso();
        const qs = new URLSearchParams({
          page: '1',
          pageSize: '100',
          from: addDaysIso(today, -29),
          to: today,
        });
        const json = await api<{ data: ActivitySessionDto[] }>(`/api/activity/history?${qs.toString()}`);
        setSessions((json.data ?? []).filter((s) => s.endTime !== null));
        setSessionsError('');
      } catch (e) {
        setSessionsError(e instanceof Error ? e.message : 'Could not load your entries.');
      } finally {
        setSessionsLoading(false);
      }
    })();
  }, []);

  // Prefill the requested times when the chosen entry changes.
  useEffect(() => {
    if (entryId === 'missed') {
      const now = new Date();
      setActivityId('');
      setReqStart(toLocalInputValue(new Date(now.getTime() - 60 * 60 * 1000)));
      setReqEnd(toLocalInputValue(now));
      return;
    }
    const s = sessions.find((x) => x.id === entryId);
    if (s) {
      setActivityId(s.activityId);
      setReqStart(toLocalInputValue(new Date(s.startTime)));
      setReqEnd(s.endTime ? toLocalInputValue(new Date(s.endTime)) : '');
    }
  }, [entryId, sessions]);

  const selectedSession = entryId === 'missed' ? null : sessions.find((s) => s.id === entryId) ?? null;
  const selectedCategory = categories.find((c) => c.id === activityId);

  async function handleSubmit() {
    setError('');
    if (!activityId) {
      setError('Please choose an activity.');
      return;
    }
    if (!reqStart || !reqEnd) {
      setError('Requested start and end date/time are both required.');
      return;
    }
    const start = new Date(reqStart);
    const end = new Date(reqEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setError('Invalid start or end time.');
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setError('End time must be after start time.');
      return;
    }
    if (end.getTime() > Date.now() + 5 * 60 * 1000) {
      setError('End time cannot be in the future.');
      return;
    }
    if (Math.floor((end.getTime() - start.getTime()) / 1000) > 12 * 3600) {
      setError('An activity cannot be longer than 12 hours.');
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      setError('A reason is required for a time correction.');
      return;
    }
    if (cleanReason.length > 500) {
      setError('The reason must be 500 characters or fewer.');
      return;
    }
    if (remarks.trim().length > 1000) {
      setError('Remarks must be 1000 characters or fewer.');
      return;
    }
    setSaving(true);
    try {
      await api<{ data: ReconciliationRequestDto }>('/api/activity/reconciliation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: selectedSession ? selectedSession.id : null,
          activityId,
          requestedStart: start.toISOString(),
          requestedEnd: end.toISOString(),
          reason: cleanReason,
          remarks: remarks.trim(),
        }),
      });
      setDone(
        selectedSession
          ? `Correction request sent for ${selectedSession.activityName}. The Team Leader will review it.`
          : 'Missed activity request sent. The Team Leader will review it.',
      );
      onSubmitted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send the correction request.');
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <section
        className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm sm:p-5"
        aria-label="Correction request sent"
      >
        <h2 className="text-base font-semibold text-emerald-900">Request sent</h2>
        <p className="mt-1 text-sm text-emerald-800">{done}</p>
        <p className="mt-1 text-sm text-emerald-800">
          You can follow its status in My Correction Requests below.
        </p>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={onClose}
          className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Done
        </UiSdkButton>
      </section>
    );
  }

  return (
    <section
      className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
      aria-label="Request time correction"
    >
      <h2 className="text-base font-semibold text-slate-900">Request Time Correction</h2>
      <p className="mt-0.5 text-sm text-slate-500">
        Ask the Team Leader to fix an entry&apos;s times, or to record an activity you missed. Nothing changes
        until the Team Leader approves it.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="text-xs font-medium text-slate-500">Entry to correct</span>
          <Select
            value={entryId}
            onChange={(e) => setEntryId(e.target.value)}
            disabled={sessionsLoading}
            aria-label="Entry to correct"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="missed">Missed activity (not in my history)</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.activityName} — {formatDhakaDateTime(s.startTime)} – {formatDhakaTime(s.endTime)} (
                {formatDuration(s.durationSeconds)})
              </option>
            ))}
          </Select>
          {sessionsError && <span className="mt-1 block text-xs text-amber-700">{sessionsError}</span>}
          {sessionsLoading && <span className="mt-1 block text-xs text-slate-400">Loading your entries…</span>}
        </label>

        {selectedSession && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 sm:col-span-2">
            Original entry: <span className="font-medium text-slate-800">{selectedSession.activityName}</span> ·{' '}
            {formatDhakaDateTime(selectedSession.startTime)} – {formatDhakaTime(selectedSession.endTime)} (
            {formatDuration(selectedSession.durationSeconds)}). The activity cannot be changed for an existing
            entry — only its times.
          </p>
        )}

        <label className="block">
          <span className="text-xs font-medium text-slate-500">Activity</span>
          <span className="mt-1 flex items-center gap-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <ActivityIcon icon={selectedCategory?.icon ?? 'briefcase'} size={20} />
            </span>
            <Select
              value={activityId}
              onChange={(e) => setActivityId(e.target.value)}
              disabled={!!selectedSession}
              aria-label="Correction activity"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 disabled:opacity-60"
            >
              <option value="">Select an activity…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </span>
        </label>
        <span className="hidden sm:block" />

        <label className="block">
          <span className="text-xs font-medium text-slate-500">Requested start date &amp; time</span>
          <DateTimePicker
            value={reqStart}
            onChange={(e) => setReqStart(e.target.value)}
            ariaLabel="Requested start"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-slate-500">Requested end date &amp; time</span>
          <DateTimePicker
            value={reqEnd}
            onChange={(e) => setReqEnd(e.target.value)}
            ariaLabel="Requested end"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="text-xs font-medium text-slate-500">
            Reason <span className="text-red-600">*</span> ({reason.length}/500)
          </span>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Why do the times need correcting? (e.g. forgot to stop the timer)"
            aria-label="Correction reason"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="text-xs font-medium text-slate-500">Remarks (optional, {remarks.length}/1000)</span>
          <Textarea
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Anything else the Team Leader should know"
            aria-label="Correction remarks"
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={handleSubmit}
          disabled={saving}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {saving ? 'Sending…' : 'Send Correction Request'}
        </UiSdkButton>
        <UiSdkButton variant="unstyled" size="unstyled"
          onClick={onClose}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </UiSdkButton>
      </div>
    </section>
  );
}
