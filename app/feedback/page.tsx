'use client';
// Advisor Feedback (Ismail 2026-12-30): Team Leader gives improvement
// feedback and tracks date/advisor/type; advisors see their own only
// as "Team Leader Feedback" (server-enforced in /api/feedback).
import { useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Button as UiSdkButton } from '@/components/ui/button';
import { Select, DatePicker, Textarea } from '@/components/ui';
import { Checkbox as UiSdkCheckbox } from '@/components/ui/checkbox';
import { dhakaTodayIso } from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';

const TYPES = ['Sales', 'Quality', 'Login/Logout', 'Follow-up Call', 'Lag Time', 'Attendance', 'Behavior/Attitude', 'Product Knowledge', 'Activity Tracker', 'Other'];

interface Feedback {
  id: string; advisor_name: string; advisor_email: string | null;
  feedback_date: string; feedback_type: string; note: string;
  follow_up_date: string | null; status: string; created_by: string;
}

const selCls = 'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800';

// feedback_type stores one or more types joined ', ' (multi-type entries).
const splitTypes = (value: string) => value.split(',').map((t) => t.trim()).filter(Boolean);

export default function FeedbackPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const role = session?.user?.role;
  const isTL = role === 'team-leader';
  const isAdvisor = role === 'advisor';
  const canView = isTL || isAdvisor || isReviewerRole(role);

  useEffect(() => { if (status === 'unauthenticated') router.replace('/login'); }, [status, router]);

  const [rows, setRows] = useState<Feedback[]>([]);
  const [advisors, setAdvisors] = useState<{ name: string; email: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [fAdvisor, setFAdvisor] = useState('');
  const [fType, setFType] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [advisorEmail, setAdvisorEmail] = useState('');
  const [date, setDate] = useState(dhakaTodayIso());
  const [types, setTypes] = useState<string[]>([TYPES[0]]);
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/feedback');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Could not load feedback.');
      setRows(json.data.feedback || []);
      setAdvisors(json.data.advisors || []);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load feedback.'); }
    setLoading(false);
  }
  useEffect(() => { if (status === 'authenticated' && canView) load(); }, [status, canView]);

  const filtered = useMemo(() => rows.filter((r) =>
    (!fAdvisor || r.advisor_email === fAdvisor) &&
    (!fType || splitTypes(r.feedback_type).includes(fType)) &&
    (!fStatus || r.status === fStatus)), [rows, fAdvisor, fType, fStatus]);

  const summary = useMemo(() => {
    const month = dhakaTodayIso().slice(0, 7);
    const thisMonth = rows.filter((r) => r.feedback_date.startsWith(month));
    const counts = new Map<string, number>();
    rows.forEach((r) => splitTypes(r.feedback_type).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      thisMonth: thisMonth.length,
      covered: new Set(thisMonth.map((r) => r.advisor_email || r.advisor_name)).size,
      open: rows.filter((r) => r.status === 'open').length,
      topType: top ? `${top[0]} (${top[1]})` : '—',
    };
  }, [rows]);

  async function submit() {
    setSaving(true); setMsg('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advisorEmail, feedbackDate: date, feedback_types: types, note, followUpDate: followUp }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Could not save feedback.');
      setNote(''); setFollowUp(''); setTypes([TYPES[0]]); setShowForm(false);
      setMsg('Feedback saved.');
      await load();
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not save feedback.'); }
    setSaving(false);
  }

  async function toggleStatus(r: Feedback) {
    await fetch('/api/feedback', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: r.id, status: r.status === 'open' ? 'done' : 'open' }),
    });
    load();
  }
  async function remove(r: Feedback) {
    await fetch(`/api/feedback?id=${encodeURIComponent(r.id)}`, { method: 'DELETE' });
    load();
  }

  if (status === 'authenticated' && !canView) {
    return <div className="p-6 text-sm text-slate-700">Advisor Feedback is not available for your role.</div>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{isAdvisor ? 'Team Leader Feedback' : 'Advisor Feedback'}</h1>
          <p className="text-sm text-slate-500">{isAdvisor ? 'Improvement feedback from your Team Leader.' : 'Improvement feedback track — date, advisor, type.'}</p>
        </div>
        {isTL && (
          <UiSdkButton variant="unstyled" size="unstyled" onClick={() => setShowForm(!showForm)}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700">
            + Give Feedback
          </UiSdkButton>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['This Month', summary.thisMonth],
          ['Advisors Covered', summary.covered],
          ['Open Follow-ups', summary.open],
          ['Top Type', summary.topType],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-lg font-bold text-slate-900">{value}</div>
            <div className="text-xs text-slate-500">{label}</div>
          </div>
        ))}
      </div>

      {msg && <p className="mt-3 text-sm font-medium text-teal-700">{msg}</p>}
      {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}

      {isTL && showForm && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium text-slate-700">Advisor
              <Select value={advisorEmail} onChange={(e) => setAdvisorEmail(e.target.value)} aria-label="Advisor" className={`${selCls} mt-1 w-full`}>
                <option value="">Select advisor</option>
                {advisors.map((a) => <option key={a.email} value={a.email}>{a.name}</option>)}
              </Select>
            </label>
            <label className="text-sm font-medium text-slate-700">Date
              <DatePicker value={date} onChange={(e) => setDate(e.target.value)} aria-label="Feedback date" className="mt-1 w-full" />
            </label>
            <label className="text-sm font-medium text-slate-700">Follow-up Date (optional)
              <DatePicker value={followUp} onChange={(e) => setFollowUp(e.target.value)} aria-label="Follow-up date" className="mt-1 w-full" />
            </label>
          </div>
          <div className="mt-3">
            <p className="text-sm font-medium text-slate-700">Feedback Types <span className="font-normal text-slate-500">(select one or more)</span></p>
            <div className="mt-2 flex flex-wrap gap-2">
              {TYPES.map((t) => {
                const selected = types.includes(t);
                return (
                  <label key={t} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium ${selected ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                    <UiSdkCheckbox
                      checked={selected}
                      onChange={(e) => setTypes((prev) => e.target.checked ? [...prev, t] : prev.filter((x) => x !== t))}
                      aria-label={`Feedback type ${t}`}
                      className="h-4 w-4 rounded border-slate-300 accent-teal-600"
                    />
                    {t}
                  </label>
                );
              })}
            </div>
            {types.length === 0 && <p className="mt-1 text-xs font-medium text-red-600">Select at least one feedback type.</p>}
          </div>
          <label className="mt-3 block text-sm font-medium text-slate-700">Feedback Note
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full" placeholder="What was discussed / what to improve…" />
          </label>
          <UiSdkButton variant="unstyled" size="unstyled" onClick={submit} disabled={saving || !advisorEmail || types.length === 0 || !note.trim()}
            className="mt-3 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
            {saving ? 'Saving…' : 'Save Feedback'}
          </UiSdkButton>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {!isAdvisor && (
          <Select value={fAdvisor} onChange={(e) => setFAdvisor(e.target.value)} aria-label="Filter advisor" className={selCls}>
            <option value="">All Advisors</option>
            {advisors.map((a) => <option key={a.email} value={a.email}>{a.name}</option>)}
          </Select>
        )}
        <Select value={fType} onChange={(e) => setFType(e.target.value)} aria-label="Filter type" className={selCls}>
          <option value="">All Types</option>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
        <Select value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="Filter status" className={selCls}>
          <option value="">All Status</option>
          <option value="open">Open</option>
          <option value="done">Done</option>
        </Select>
      </div>

      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? <p className="p-4 text-sm text-slate-500">Loading…</p> :
          filtered.length === 0 ? <p className="p-4 text-sm text-slate-500">No feedback yet.</p> :
          filtered.map((r) => (
            <div key={r.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 p-4 last:border-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <span>{r.feedback_date}{isAdvisor ? '' : ` · ${r.advisor_name}`}</span>
                  {splitTypes(r.feedback_type).map((t) => (
                    <span key={t} className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-700">{t}</span>
                  ))}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{r.note}</p>
                {r.follow_up_date && <p className="mt-1 text-xs text-slate-500">Follow-up: {r.follow_up_date}</p>}
              </div>
              <div className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.status === 'open' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                  {r.status === 'open' ? 'Open' : 'Done'}
                </span>
                {isTL && (
                  <>
                    <UiSdkButton variant="unstyled" size="unstyled" onClick={() => toggleStatus(r)}
                      className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      {r.status === 'open' ? 'Mark Done' : 'Reopen'}
                    </UiSdkButton>
                    <UiSdkButton variant="unstyled" size="unstyled" onClick={() => remove(r)}
                      className="rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                      Delete
                    </UiSdkButton>
                  </>
                )}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
