'use client';

import { useState } from 'react';
import { clearClientFetchCache } from '@/lib/client-fetch-cache';
import type { SubmitLeadResponse } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const LABEL_CLASS = 'mb-1 block text-xs font-medium text-slate-500';

interface Props {
  request: {
    source_row: number;
    student_name: string;
    student_phone: string;
    digital_advisor: string;
    reason: string;
    preferred_time: string;
    remark: string;
    lead_id: string | null;
  };
  onClose: () => void;
  onAdded: (leadId: string) => void;
}

/** Add a call back request to Potential Leads, pre-filled from the request. */
export default function CallbackLeadDialog({ request, onClose, onAdded }: Props) {
  const [studentName, setStudentName] = useState(request.student_name || '');
  const [phone, setPhone] = useState(request.student_phone || '');
  const [course, setCourse] = useState('');
  const [remarks, setRemarks] = useState(
    [
      request.reason && `Reason: ${request.reason}`,
      request.preferred_time && `Preferred time: ${request.preferred_time}`,
      request.remark,
    ].filter(Boolean).join('\n').slice(0, 2000),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (saving) return;
    if (!studentName.trim()) { setError('Student name is required.'); return; }
    if (!course.trim()) { setError('Course name is required.'); return; }
    setSaving(true); setError('');
    try {
      const res = await fetch('/api/callback-requests/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_row: request.source_row, studentName, phone, course, remarks }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<SubmitLeadResponse>;
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error || `Could not add the lead (HTTP ${res.status}). Please try again.`);
      clearClientFetchCache();
      onAdded(json.data.leadId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the lead. Please try again.');
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogBackdrop />
      <DialogContent className="w-[min(96vw,30rem)]">
        <DialogTitle>Add to Potential Leads</DialogTitle>
        <DialogDescription className="mt-1">
          Assigned to {request.digital_advisor || 'the request’s advisor'}. Source: Call Back Request.
        </DialogDescription>
        {request.lead_id && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            This number is already in Potential Leads as {request.lead_id}. Add it again only for a different course.
          </p>
        )}
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cb-lead-name" className={LABEL_CLASS}>Student Name <span className="text-red-600">*</span></label>
              <Input id="cb-lead-name" value={studentName} maxLength={200} disabled={saving} onChange={(e) => setStudentName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="cb-lead-phone" className={LABEL_CLASS}>Mobile Number</label>
              <Input id="cb-lead-phone" type="tel" inputMode="numeric" value={phone} disabled={saving} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="cb-lead-course" className={LABEL_CLASS}>Interested Course Name <span className="text-red-600">*</span></label>
            <Input id="cb-lead-course" value={course} maxLength={200} disabled={saving} placeholder="Type the course name" onChange={(e) => setCourse(e.target.value)} />
          </div>
          <div>
            <label htmlFor="cb-lead-remarks" className={LABEL_CLASS}>Remarks</label>
            <Textarea id="cb-lead-remarks" value={remarks} maxLength={2000} rows={4} disabled={saving} onChange={(e) => setRemarks(e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose disabled={saving} className="h-9 border border-[var(--border-strong)] px-4">Cancel</DialogClose>
          <Button type="button" disabled={saving} onClick={save}>{saving ? 'Adding…' : 'Add Lead'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
