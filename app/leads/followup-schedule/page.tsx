'use client';
import { DatePicker as UiSdkDatePicker } from '@/components/ui/date-picker';
import { Select as UiSdkSelect } from '@/components/ui/select';
import { Input as UiSdkInput } from '@/components/ui/input';
import { Button as UiSdkButton } from '@/components/ui/button';


// Follow-Up Schedule — Expert/Executive set slots, advisors Start/Complete
// (also drives Activity Tracker Follow-Up Call), Team Leader report.

import { useCallback, useEffect, useState } from 'react';

interface Row {
  id: number;
  schedule_date: string;
  advisor_name: string;
  advisor_email: string | null;
  roster: string | null;
  slot_start: string;
  slot_end: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
}
interface Advisor { name: string; email: string; designation: string }

const inputCls = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700';

function fmtTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${suffix}`;
}
function durationMins(r: Row): string {
  if (!r.started_at) return '—';
  const end = r.completed_at ? new Date(r.completed_at).getTime() : Date.now();
  const mins = Math.max(0, Math.round((end - new Date(r.started_at).getTime()) / 60000));
  return `${mins} mins`;
}

export default function FollowUpSchedulePage() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<Row[]>([]);
  const [advisors, setAdvisors] = useState<Advisor[]>([]);
  const [canSchedule, setCanSchedule] = useState(false);
  const [myName, setMyName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [formAdvisor, setFormAdvisor] = useState('');
  const [formTime, setFormTime] = useState('15:00');
  const [formRoster, setFormRoster] = useState('');
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/followup-schedule?date=${date}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Failed to load');
      setRows(json.rows || []);
      setAdvisors(json.advisors || []);
      setCanSchedule(Boolean(json.canSchedule));
      setMyName(json.advisorName || '');
      setError('');
    } catch (e) {
      setError(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60000);
    return () => clearInterval(t);
  }, []);

  const act = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/followup-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!json.ok) setError(json.error || 'Failed');
    await load();
  };

  const completed = rows.filter((r) => r.status === 'Completed').length;
  const inProgress = rows.filter((r) => r.status === 'In Progress').length;
  const notStarted = rows.filter((r) => r.status === 'Scheduled').length;

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Follow-Up Schedule</h1>
          <p className="text-sm text-slate-500">Daily follow-up call slots · Slot Duration: 40 mins</p>
        </div>
        <UiSdkDatePicker value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Total Slots', rows.length, 'text-slate-900'],
          ['Completed', completed, 'text-green-600'],
          ['In Progress', inProgress, 'text-blue-600'],
          ['Not Started', notStarted, 'text-red-600'],
        ].map(([label, value, cls]) => (
          <div key={String(label)} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold ${cls}`}>{value}</p>
          </div>
        ))}
      </div>

      {canSchedule ? (
        <div className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-4 shadow-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Advisor</label>
            <UiSdkSelect value={formAdvisor} onChange={(e) => setFormAdvisor(e.target.value)} className={inputCls}>
              <option value="">Select advisor</option>
              {advisors.map((a) => <option key={a.email || a.name} value={a.name}>{a.name}</option>)}
            </UiSdkSelect>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Roster</label>
            <UiSdkInput value={formRoster} onChange={(e) => setFormRoster(e.target.value)}
              placeholder="14:00-23:00" className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Slot Start</label>
            <UiSdkInput type="time" value={formTime} onChange={(e) => setFormTime(e.target.value)} className={inputCls} />
          </div>
          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => {
              const adv = advisors.find((a) => a.name === formAdvisor);
              act({
                action: 'create', schedule_date: date, advisor_name: formAdvisor,
                advisor_email: adv?.email || null, roster: formRoster, slot_start: formTime,
              });
            }}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">
            + Add Schedule
          </UiSdkButton>
        </div>
      ) : null}

      {error ? (
        <div className="mb-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : null}
      {loading ? <p className="text-sm text-slate-500">Loading schedule…</p> : null}
      {!loading && rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          No follow-up schedule for this date.
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Advisor</th>
              <th className="px-3 py-2 font-medium">Roster</th>
              <th className="px-3 py-2 font-medium">Slot</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Duration</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const mine = r.advisor_name === myName;
              return (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-3 py-2 font-medium">{r.advisor_name}</td>
                  <td className="px-3 py-2">{r.roster || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {fmtTime(r.slot_start)} – {fmtTime(r.slot_end)}
                  </td>
                  <td className="px-3 py-2">
                    <span className={
                      r.status === 'Completed' ? 'font-semibold text-green-600'
                        : r.status === 'In Progress' ? 'font-semibold text-blue-600'
                          : 'font-semibold text-red-600'}>
                      {r.status === 'Scheduled' ? 'Not Started' : r.status}
                    </span>
                  </td>
                  <td className="px-3 py-2">{durationMins(r)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {mine && r.status === 'Scheduled' ? (
                      <UiSdkButton variant="unstyled" size="unstyled" onClick={() => act({ action: 'start', id: r.id })}
                        className="rounded-lg bg-green-600 px-3 py-1.5 text-sm font-medium text-white">
                        Start Follow-Up
                      </UiSdkButton>
                    ) : null}
                    {mine && r.status === 'In Progress' ? (
                      <UiSdkButton variant="unstyled" size="unstyled" onClick={() => act({ action: 'complete', id: r.id })}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">
                        Complete
                      </UiSdkButton>
                    ) : null}
                    {canSchedule ? (
                      <UiSdkButton variant="unstyled" size="unstyled" onClick={() => act({ action: 'delete', id: r.id })}
                        className="ml-2 rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-600">
                        Delete
                      </UiSdkButton>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
