'use client';

import { clientFetch } from '@/lib/client-fetch-cache';
import { DatePicker, Input, Select } from '@/components/ui';
// Add / Edit Employee Profile slide-out form (Team Leader only — the
// button that opens it is TL-only and the API re-checks server-side).
// Employee Profile moved into the portal 2026-12-13: profiles live in
// Supabase, photos upload from here to Supabase Storage. On failure the
// entered values stay in the form.
import { useEffect, useRef, useState } from 'react';
import Avatar from '@/components/Avatar';
import { DESIGNATIONS, type Employee } from '@/lib/types';

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 disabled:opacity-60';
const LABEL_CLASS = 'text-xs font-medium text-slate-500';
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

interface Props {
  /** null = create a new profile; otherwise the profile being edited. */
  employee: Employee | null;
  /** Existing team names, offered as suggestions. */
  teams: string[];
  onClose: () => void;
  onSaved: (employee: Employee, created: boolean) => void;
}

export default function EmployeeForm({ employee, teams, onClose, onSaved }: Props) {
  const isCreate = employee === null;
  const [employeeId, setEmployeeId] = useState(employee?.employeeId || '');
  const [employeeName, setEmployeeName] = useState(employee?.employeeName || '');
  const [designation, setDesignation] = useState(employee?.designation || DESIGNATIONS[0]);
  const [teamName, setTeamName] = useState(employee?.teamName || '');
  const [contactNumber, setContactNumber] = useState(employee?.contactNumber || '');
  const [email, setEmail] = useState(employee?.email || '');
  // Date input needs YYYY-MM-DD; an odd-format imported value is kept
  // untouched unless the Team Leader picks a new date.
  const originalJoiningDate = employee?.joiningDate || '';
  const [joiningDate, setJoiningDate] = useState(
    /^\d{4}-\d{2}-\d{2}$/.test(originalJoiningDate) ? originalJoiningDate : '',
  );
  const [employmentStatus, setEmploymentStatus] = useState(employee?.employmentStatus || 'Active');
  const [reportingManager, setReportingManager] = useState(employee?.reportingManager || '');
  const [bloodGroup, setBloodGroup] = useState(employee?.bloodGroup || '');
  const [iHelpId, setIHelpId] = useState(employee?.iHelpId || '');

  const [photoUrl, setPhotoUrl] = useState(employee?.photoUrl || '');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview('');
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  function pickPhoto(file: File | null) {
    setError('');
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Photo must be a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Photo must be 5 MB or smaller.');
      return;
    }
    setPhotoFile(file);
  }

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (isCreate && !/^[A-Za-z]{1,4}\d{1,6}$/.test(employeeId.trim())) {
      errs.employeeId = 'Employee ID must look like TE225 (letters then numbers).';
    }
    if (!employeeName.trim()) errs.employeeName = 'Employee name is required.';
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'A valid email address is required (it is the portal login).';
    }
    if (iHelpId.trim() && !/^\d+$/.test(iHelpId.trim())) {
      errs.iHelpId = 'I-help ID must be numbers only.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function submit() {
    if (!validate()) return;
    setSubmitting(true);
    setError('');
    try {
      // Upload the new photo first (only on save, so cancelling the form
      // never leaves orphan files in storage).
      let finalPhotoUrl = photoUrl;
      if (photoFile) {
        const form = new FormData();
        form.set('file', photoFile);
        form.set('employeeId', employeeId.trim().toUpperCase());
        const upRes = await clientFetch('/api/employees/photo', { method: 'POST', body: form });
        const upJson = (await upRes.json()) as { ok?: boolean; photoUrl?: string; error?: string };
        if (!upRes.ok || !upJson.ok || !upJson.photoUrl) {
          throw new Error(upJson.error || `Photo upload failed (HTTP ${upRes.status}).`);
        }
        finalPhotoUrl = upJson.photoUrl;
      }

      const payload = {
        employeeId: employeeId.trim().toUpperCase(),
        employeeName: employeeName.trim(),
        photoUrl: finalPhotoUrl,
        designation,
        teamName: teamName.trim(),
        contactNumber: contactNumber.trim(),
        email: email.trim().toLowerCase(),
        joiningDate: joiningDate || originalJoiningDate,
        employmentStatus,
        reportingManager: reportingManager.trim(),
        bloodGroup,
        iHelpId: iHelpId.trim(),
      };
      const res = await clientFetch(isCreate ? '/api/employees' : `/api/employees/${employee!.employeeId}`, {
        method: isCreate ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; data?: Employee; error?: string };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || `Save failed (HTTP ${res.status}).`);
      }
      onSaved(json.data, isCreate);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not reach the server. Your entries are still here — please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const field = (
    label: string,
    node: React.ReactNode,
    errorKey?: string,
    hint?: string,
  ) => (
    <div>
      <span className={LABEL_CLASS}>{label}</span>
      {node}
      {hint && !fieldErrors[errorKey || ''] && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
      {errorKey && fieldErrors[errorKey] && (
        <p className="mt-1 text-xs text-red-600">{fieldErrors[errorKey]}</p>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-label={isCreate ? 'Add employee' : 'Edit employee'}>
      <button
        aria-label="Close employee form"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40"
      />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isCreate ? 'Add Employee' : `Edit Profile — ${employee!.employeeName}`}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Saved in the portal (Supabase). No Google Sheet editing needed.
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
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div className="space-y-4">
            {/* Photo */}
            <div className="flex items-center gap-4">
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoPreview}
                  alt="New photo preview"
                  className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-white"
                />
              ) : (
                <Avatar name={employeeName || 'New Employee'} photoUrl={photoUrl} />
              )}
              <div>
                <span className={LABEL_CLASS}>Photo</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {photoFile || photoUrl ? 'Change photo' : 'Upload photo'}
                  </button>
                  {(photoFile || photoUrl) && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setPhotoFile(null);
                        setPhotoUrl('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-400">JPG, PNG or WebP, up to 5 MB.</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => pickPhoto(e.target.files?.[0] || null)}
                />
              </div>
            </div>

            {field(
              'Employee ID *',
              <Input
                type="text"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value.toUpperCase())}
                disabled={submitting || !isCreate}
                maxLength={12}
                placeholder="e.g. TE225"
                className={INPUT_CLASS}
              />,
              'employeeId',
              isCreate ? undefined : 'Employee ID cannot be changed.',
            )}

            {field(
              'Full name *',
              <Input
                type="text"
                value={employeeName}
                onChange={(e) => setEmployeeName(e.target.value)}
                disabled={submitting}
                maxLength={200}
                placeholder="e.g. Tanvir Ahmed Shawon"
                className={INPUT_CLASS}
              />,
              'employeeName',
            )}

            <div className="grid grid-cols-2 gap-3">
              {field(
                'Designation *',
                <Select
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  disabled={submitting}
                  className={INPUT_CLASS}
                >
                  {DESIGNATIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>,
              )}
              {field(
                'Employment status *',
                <Select
                  value={employmentStatus}
                  onChange={(e) => setEmploymentStatus(e.target.value)}
                  disabled={submitting}
                  className={INPUT_CLASS}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </Select>,
              )}
            </div>

            {field(
              'Email address *',
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                maxLength={200}
                placeholder="name.10ms@gmail.com"
                className={INPUT_CLASS}
              />,
              'email',
              'The Gmail the advisor signs in to the portal with.',
            )}

            <div className="grid grid-cols-2 gap-3">
              {field(
                'Contact number',
                <Input
                  type="tel"
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  disabled={submitting}
                  maxLength={20}
                  placeholder="01XXXXXXXXX"
                  className={INPUT_CLASS}
                />,
              )}
              {field(
                'I-help ID',
                <Input
                  type="text"
                  inputMode="numeric"
                  value={iHelpId}
                  onChange={(e) => setIHelpId(e.target.value)}
                  disabled={submitting}
                  maxLength={10}
                  placeholder="e.g. 2086"
                  className={INPUT_CLASS}
                />,
                'iHelpId',
                'Links roster, KPI and performance.',
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {field(
                'Team',
                <>
                  <Input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    disabled={submitting}
                    maxLength={100}
                    placeholder="Team name"
                    list="employee-form-teams"
                    className={INPUT_CLASS}
                  />
                  <datalist id="employee-form-teams">
                    {teams.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </>,
              )}
              {field(
                'Blood group',
                <Select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  disabled={submitting}
                  className={INPUT_CLASS}
                >
                  <option value="">Select</option>
                  {BLOOD_GROUPS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </Select>,
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {field(
                'Joining date',
                <DatePicker
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  disabled={submitting}
                  className={INPUT_CLASS}
                />,
                undefined,
                originalJoiningDate && !joiningDate
                  ? `Current: ${originalJoiningDate} (pick a date to change)`
                  : undefined,
              )}
              {field(
                'Reporting manager',
                <Input
                  type="text"
                  value={reportingManager}
                  onChange={(e) => setReportingManager(e.target.value)}
                  disabled={submitting}
                  maxLength={200}
                  placeholder="Manager name"
                  className={INPUT_CLASS}
                />,
              )}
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
            disabled={submitting}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : isCreate ? 'Create Employee' : 'Save Changes'}
          </button>
        </div>
      </aside>
    </div>
  );
}
