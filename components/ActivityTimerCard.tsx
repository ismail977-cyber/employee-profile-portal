// Current-activity panel for My Activity. The live elapsed time is
// computed from the SERVER start_time (passed in as the session) against
// the page's ticking clock — never from a browser-only counter — so a
// refresh, logout or lost connection cannot reset it.
//
// Roster (Phase 2): today's assigned shift shows under the header.
// OFF days warn but never block the timer; Regine days block starting;
// starting outside the shift slots warns (two-step "Start anyway") but
// never blocks. A missing roster never invents a shift.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { Select } from '@/components/ui';
import { useState } from 'react';
import ActivityIcon from '@/components/ActivityIcon';
import {
  formatClock,
  formatDhakaDateTime,
  shiftHours,
  type ActivityCategoryDto,
  type ActivitySessionDto,
  type RosterDay,
} from '@/lib/activity-format';

interface ActivityTimerCardProps {
  session: ActivitySessionDto | null;
  categories: ActivityCategoryDto[];
  selectedActivityId: string;
  onSelectActivity: (id: string) => void;
  onStart: () => void;
  onStop: () => void;
  starting: boolean;
  stopping: boolean;
  actionError: string;
  nowMs: number;
  rosterToday: RosterDay | null;
  outsideShift: boolean;
  rosterError: string;
  onManualEntry: () => void;
  onViewHistory: () => void;
  onRequestCorrection: () => void;
}

/** 'Today's shift: Night Shift · 23:00–08:00 · 9h' (name omitted when none). */
function shiftLine(day: RosterDay): string {
  const shift = day.shift;
  if (!shift) return '';
  const hours = shiftHours(day);
  const hoursText = hours % 1 === 0 ? `${hours}h` : `${hours.toFixed(1)}h`;
  return `Today's shift: ${shift.name ? `${shift.name} · ` : ''}${shift.label} · ${hoursText}`;
}

export default function ActivityTimerCard({
  session,
  categories,
  selectedActivityId,
  onSelectActivity,
  onStart,
  onStop,
  starting,
  stopping,
  actionError,
  nowMs,
  rosterToday,
  outsideShift,
  rosterError,
  onManualEntry,
  onViewHistory,
  onRequestCorrection,
}: ActivityTimerCardProps) {
  const elapsedSeconds = session
    ? Math.max(0, Math.floor((nowMs - new Date(session.startTime).getTime()) / 1000))
    : 0;
  const selectedCategory = categories.find((c) => c.id === selectedActivityId);
  // Two-step start when outside the shift: first click shows the warning,
  // second click starts anyway. Reset whenever the activity or roster changes.
  const [confirmOutsideShift, setConfirmOutsideShift] = useState(false);
  const isRegine = rosterToday?.status === 'regine';
  const isOff = rosterToday?.status === 'off';
  const noRoster = rosterToday?.status === 'no-roster';

  function handleStartClick() {
    if (outsideShift && !confirmOutsideShift) {
      setConfirmOutsideShift(true);
      return;
    }
    setConfirmOutsideShift(false);
    onStart();
  }

  function handleSelectActivity(id: string) {
    setConfirmOutsideShift(false);
    onSelectActivity(id);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Current activity">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Current Activity</h2>
          {session ? (
            <p className="mt-1 flex items-center gap-2 text-lg font-bold text-slate-900">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <ActivityIcon icon={session.icon} size={20} />
              </span>
              {session.activityName}
            </p>
          ) : (
            <p className="mt-1 text-lg font-bold text-slate-900">No active activity</p>
          )}
        </div>
        {session ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
            </span>
            Active
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
            Not Active
          </span>
        )}
      </div>

      {/* Roster (Phase 2) — today's assigned shift. Never invented: a
          missing roster or a failed load shows a neutral note. */}
      {rosterToday?.status === 'on-shift' && rosterToday.shift && (
        <p className="mt-3 text-sm text-slate-600">{shiftLine(rosterToday)}</p>
      )}
      {isOff && (
        <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Today is your OFF day — the timer still works if you need it.
        </div>
      )}
      {isRegine && (
        <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          You are no longer on the team roster — starting a new activity is blocked for today.
        </div>
      )}
      {noRoster && !rosterError && (
        <p className="mt-3 text-sm text-slate-500">No roster found for today — the timer still works.</p>
      )}
      {!rosterToday && rosterError && (
        <p className="mt-3 text-sm text-slate-500">Roster could not be loaded — the timer still works.</p>
      )}
      {!session && outsideShift && rosterToday?.shift && (
        <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          You are outside your roster shift ({rosterToday.shift.label}). You can still start — this is only a
          warning.
        </div>
      )}

      {session ? (
        <div className="mt-4">
          <p className="text-sm text-slate-500">
            Started <span className="font-medium text-slate-700">{formatDhakaDateTime(session.startTime)}</span>
          </p>
          <p
            className="mt-2 font-mono text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl"
            aria-label={`Elapsed time ${formatClock(elapsedSeconds)}`}
          >
            {formatClock(elapsedSeconds)}
          </p>
          <p className="mt-2 text-xs text-slate-400">
            Counted from the server start time — refreshing, logging out or losing connection does not reset it.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onStop}
              disabled={stopping}
              className="rounded-lg bg-red-600 px-4 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {stopping ? 'Ending…' : 'End Activity'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onManualEntry}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Manual Time Entry
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onRequestCorrection}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Request Time Correction
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onViewHistory}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View Activity History
            </UiSdkButton>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-500">Choose an activity to start</span>
            <span className="mt-1 flex items-center gap-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <ActivityIcon icon={selectedCategory?.icon ?? 'briefcase'} size={20} />
              </span>
              <Select
                value={selectedActivityId}
                onChange={(e) => handleSelectActivity(e.target.value)}
                disabled={categories.length === 0}
                aria-label="Activity"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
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
          <div className="mt-4 flex flex-wrap gap-2">
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={handleStartClick}
              disabled={!selectedActivityId || starting || categories.length === 0 || isRegine}
              className={`rounded-lg px-5 py-3 text-sm font-semibold text-white disabled:opacity-50 ${
                confirmOutsideShift && outsideShift
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {starting
                ? 'Starting…'
                : confirmOutsideShift && outsideShift
                  ? 'Start anyway — outside shift'
                  : 'Start Activity'}
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onManualEntry}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Manual Time Entry
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onRequestCorrection}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Request Time Correction
            </UiSdkButton>
            <UiSdkButton variant="unstyled" size="unstyled"
              onClick={onViewHistory}
              className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View Activity History
            </UiSdkButton>
          </div>
        </div>
      )}

      {actionError && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {actionError}
        </p>
      )}
    </section>
  );
}
