// Current-activity panel for My Activity. The live elapsed time is
// computed from the SERVER start_time (passed in as the session) against
// the page's ticking clock — never from a browser-only counter — so a
// refresh, logout or lost connection cannot reset it.
'use client';

import ActivityIcon from '@/components/ActivityIcon';
import {
  formatClock,
  formatDhakaDateTime,
  type ActivityCategoryDto,
  type ActivitySessionDto,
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
  onManualEntry: () => void;
  onViewHistory: () => void;
  onRequestCorrection: () => void;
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
  onManualEntry,
  onViewHistory,
  onRequestCorrection,
}: ActivityTimerCardProps) {
  const elapsedSeconds = session
    ? Math.max(0, Math.floor((nowMs - new Date(session.startTime).getTime()) / 1000))
    : 0;
  const selectedCategory = categories.find((c) => c.id === selectedActivityId);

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
            <button
              onClick={onStop}
              disabled={stopping}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {stopping ? 'Ending…' : 'End Activity'}
            </button>
            <button
              onClick={onManualEntry}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Manual Time Entry
            </button>
            <button
              onClick={onRequestCorrection}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Request Time Correction
            </button>
            <button
              onClick={onViewHistory}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View Activity History
            </button>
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
              <select
                value={selectedActivityId}
                onChange={(e) => onSelectActivity(e.target.value)}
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
              </select>
            </span>
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={onStart}
              disabled={!selectedActivityId || starting || categories.length === 0}
              className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {starting ? 'Starting…' : 'Start Activity'}
            </button>
            <button
              onClick={onManualEntry}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Manual Time Entry
            </button>
            <button
              onClick={onRequestCorrection}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Request Time Correction
            </button>
            <button
              onClick={onViewHistory}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              View Activity History
            </button>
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
