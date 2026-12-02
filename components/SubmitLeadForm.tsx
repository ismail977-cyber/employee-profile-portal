'use client';

import { useEffect, useState } from 'react';
import type { Lead, SubmitLeadResponse } from '@/lib/types';

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 disabled:opacity-60';

const LABEL_CLASS = 'text-xs font-medium text-slate-500';

/** Bangladesh mobile: 01XXXXXXXXX (11 digits) or 1XXXXXXXXX (10 digits,
 *  leading 0 stripped). Returns the normalized 01XXXXXXXXX or null. */
function normalizeBdPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const withZero = /^1[3-9]\d{8}$/.test(digits) ? `0${digits}` : digits;
  return /^01[3-9]\d{8}$/.test(withZero) ? withZero : null;
}

interface Props {
  /** Course names from the live sheet data (leadstats `courses`) — never
   *  hardcoded. Empty while the stats are still loading. */
  courses: string[];
  /** Lead source channels from the live sheet data (leadstats `byChannel`
   *  keys) — the same options the Google Form offers. */
  channels: string[];
  onClose: () => void;
  /** Called with the newly created lead after a successful submit, so the
   *  page can reload its lead list and stats. */
  onSubmitted: (lead: Lead) => void;
}

/** Slide-out "Submit New Lead" form. Appends ONE row to the SAME Google
 *  Sheet the Google Form writes to, with the exact form column mapping.
 *  On failure the entered values stay in the form; on success the form
 *  is cleared and "Lead submitted successfully!" is shown. */
export default function SubmitLeadForm({ courses, channels, onClose, onSubmitted }: Props) {
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [course, setCourse] = useState('');
  const [channel, setChannel] = useState('');
  const [remarks, setRemarks] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const listsReady = courses.length > 0 && channels.length > 0;

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (!studentName.trim()) errs.studentName = 'Student name is required.';
    if (!phone.trim()) errs.phone = 'Mobile number is required.';
    else if (!normalizeBdPhone(phone)) errs.phone = 'Enter a valid Bangladeshi mobile number (01XXXXXXXXX).';
    if (!course) errs.course = 'Please choose the interested course.';
    if (!channel) errs.channel = 'Please choose the lead source channel.';
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function submit() {
    if (submitting) return; // double-click guard — one submit per click
    setError('');
    setSuccess('');
    if (!validate()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/submit-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          phone: normalizeBdPhone(phone),
          course,
          channel,
          remarks: remarks.trim(),
        }),
      });
      const json = (await res.json()) as SubmitLeadResponse;
      if (!res.ok || !json.ok || !json.data) {
        // Keep everything the advisor typed — nothing is cleared on failure.
        setError(json.error || `Could not submit the lead (HTTP ${res.status}). Please try again.`);
        return;
      }
      // Success only: clear the form, show the confirmation, refresh the list.
      setStudentName('');
      setPhone('');
      setCourse('');
      setChannel('');
      setRemarks('');
      setFieldErrors({});
      setSuccess('Lead submitted successfully!');
      onSubmitted(json.data);
    } catch {
      // Network failure — keep everything the advisor typed.
      setError('Could not reach the server. Your entries are still here — please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-label="Submit new lead">
      <button aria-label="Close submit new lead form" onClick={onClose} className="absolute inset-0 bg-slate-900/40" />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Submit New Lead</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Saved to the same Google Sheet as the Google Form responses. It will appear in the portal straight
              away.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {success && (
            <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {success}
            </div>
          )}
          {error && (
            <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {!listsReady && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Course and channel lists are still loading — please wait a moment.
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="new-lead-name" className={LABEL_CLASS}>
                Student Name <span className="text-red-600">*</span>
              </label>
              <input
                id="new-lead-name"
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                disabled={submitting}
                maxLength={200}
                placeholder="e.g. Rahim Uddin"
                className={INPUT_CLASS}
              />
              {fieldErrors.studentName && <p className="mt-1 text-xs text-red-600">{fieldErrors.studentName}</p>}
            </div>

            <div>
              <label htmlFor="new-lead-phone" className={LABEL_CLASS}>
                Mobile Number <span className="text-red-600">*</span>
              </label>
              <input
                id="new-lead-phone"
                type="tel"
                inputMode="numeric"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={submitting}
                placeholder="01XXXXXXXXX"
                className={INPUT_CLASS}
              />
              {fieldErrors.phone && <p className="mt-1 text-xs text-red-600">{fieldErrors.phone}</p>}
            </div>

            <div>
              <label htmlFor="new-lead-course" className={LABEL_CLASS}>
                Interested Course Name <span className="text-red-600">*</span>
              </label>
              <select
                id="new-lead-course"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                disabled={submitting || courses.length === 0}
                className={INPUT_CLASS}
              >
                <option value="">{courses.length === 0 ? 'Loading courses…' : 'Select a course'}</option>
                {courses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {fieldErrors.course && <p className="mt-1 text-xs text-red-600">{fieldErrors.course}</p>}
            </div>

            <div>
              <label htmlFor="new-lead-channel" className={LABEL_CLASS}>
                Lead Source Channel <span className="text-red-600">*</span>
              </label>
              <select
                id="new-lead-channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                disabled={submitting || channels.length === 0}
                className={INPUT_CLASS}
              >
                <option value="">{channels.length === 0 ? 'Loading channels…' : 'Select a channel'}</option>
                {channels.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {fieldErrors.channel && <p className="mt-1 text-xs text-red-600">{fieldErrors.channel}</p>}
            </div>

            <div>
              <label htmlFor="new-lead-remarks" className={LABEL_CLASS}>
                Remarks
              </label>
              <textarea
                id="new-lead-remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                disabled={submitting}
                maxLength={2000}
                rows={4}
                placeholder="Additional customer information, requirements or follow-up notes (optional)"
                className={`${INPUT_CLASS} resize-y`}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={submitting || !listsReady}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {submitting ? 'Submitting…' : 'Submit Lead'}
          </button>
        </div>
      </aside>
    </div>
  );
}
