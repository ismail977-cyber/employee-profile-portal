/**
 * Lead WRITES direct to Supabase (full Supabase migration, Phase 2,
 * 2026-12-13). Server-side only — service_role client from
 * lib/supabase.ts.
 *
 * Replaces the Apps Script `updateLead` / `submitLead` /
 * `deleteTrashedLead` / `deleteAllTrashedLeads` actions: the portal no
 * longer reads or writes the Digital Potential Users sheet. Every rule
 * from those actions is reproduced exactly:
 * - Role scoping re-derived per request (getPortalUser); advisors only
 *   update their own leads; viewers/reviewers cannot change anything;
 *   permanent delete is Team Leader only, trashed leads only.
 * - A save that changes an OPEN lead renews Next Follow-up Expiry to
 *   save date + 4 (Asia/Dhaka); a closed save (Purchased / Not
 *   Interested status, or Purchased calling status) never renews.
 * - Both statuses Not Interested (with at least one set in this save)
 *   trashes the lead (soft delete into the TL trash bin).
 * - A no-change save extends nothing, trashes nothing, writes no
 *   history.
 * - Every change appends one follow_up_history row (append-only).
 * - Lead numbers come from the leads_sheet_row_seq sequence (Phase 1),
 *   so LEAD-<n> ids are stable forever — deletes never renumber.
 * - Submit duplicate guard: same mobile + course within 24 hours.
 */

import { getSupabase } from '@/lib/supabase';
import { isReviewerRole } from '@/lib/roles';
import {
  LEAD_COLUMNS,
  addDaysStr,
  normName_,
  normalizeCallingStatus_,
  normalizeLeadStatus_,
  parseLeadId_,
  toLead,
  todayDhaka,
  type PortalUser,
  type SupabaseLeadRow,
} from '@/lib/leads-supabase';

const VALID_LEAD_STATUSES = [
  'Pending',
  'Interested',
  'Highly Interested',
  'Payment Pending',
  'Purchased',
  'Not Interested',
  'Busy',
];
const VALID_CALLING_STATUSES = [
  'Not Called',
  '1st Call Done',
  '2nd Call Done',
  'Not Reachable',
  'Not Interested',
  'Switched Off',
  'Purchased',
];
const LEAD_CLOSED_STATUSES = ['Purchased', 'Not Interested'];
const MAX_NOTE_LENGTH = 2000;

interface HistoryEntry {
  leadId: string;
  rowNumber: number;
  updatedByEmail: string;
  updatedByName: string;
  role: string;
  oldStatus: string;
  newStatus: string;
  oldCallingStatus: string;
  newCallingStatus: string;
  oldRemarks: string;
  newRemarks: string;
  oldFollowUpNote: string;
  newFollowUpNote: string;
  newExpiry: string;
}

async function appendHistory(entries: HistoryEntry[]): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return 'Supabase is not configured.';
  const now = new Date().toISOString();
  const rows = entries.map((h) => ({
    changed_at: now,
    lead_code: h.leadId,
    sheet_row: h.rowNumber,
    updated_by_email: h.updatedByEmail,
    updated_by_name: h.updatedByName,
    role: h.role,
    old_lead_status: h.oldStatus,
    new_lead_status: h.newStatus,
    old_calling_status: h.oldCallingStatus,
    new_calling_status: h.newCallingStatus,
    old_remarks: h.oldRemarks,
    new_remarks: h.newRemarks,
    old_follow_up_note: h.oldFollowUpNote,
    new_follow_up_note: h.newFollowUpNote,
    new_expiry_date: h.newExpiry || '',
  }));
  const { error } = await sb.from('follow_up_history').insert(rows);
  return error ? error.message : null;
}

async function fetchLeadRow(rowNumber: number): Promise<SupabaseLeadRow | null> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const { data, error } = await sb
    .from('leads')
    .select(LEAD_COLUMNS + ',updated_at')
    .eq('sheet_row', rowNumber)
    .maybeSingle();
  if (error) throw new Error('Supabase read failed: ' + error.message);
  return (data as SupabaseLeadRow | null) || null;
}

export interface LeadUpdateFields {
  status?: string;
  callingStatus?: string;
  remarks?: string;
  followUpNote?: string;
  expectedPhoneDigits?: string;
  expectedUserName?: string;
  expectedSubmittedDate?: string;
}

/** Update one lead's Status / Calling Status / Remarks / Follow-up Note
 *  in Supabase. Same contract as the old Apps Script updateLead. */
export async function updateLeadInSupabase(
  user: PortalUser,
  userName: string,
  id: string,
  fields: LeadUpdateFields,
) {
  if (user.role === 'viewer') return { ok: false, error: 'View-only access: viewers cannot update leads' };
  if (isReviewerRole(user.role)) return { ok: false, error: 'View-only access: reviewers cannot update leads' };
  const rowNumber = parseLeadId_(id);
  if (!rowNumber) return { ok: false, error: 'Invalid lead id: ' + id };

  const hasStatus = fields.status !== undefined;
  const hasCalling = fields.callingStatus !== undefined;
  const hasRemarks = fields.remarks !== undefined;
  const hasNote = fields.followUpNote !== undefined;
  if (!hasStatus && !hasCalling && !hasRemarks && !hasNote) {
    return { ok: false, error: 'Nothing to update: pass status, callingStatus, remarks or followUpNote' };
  }
  const newStatus = hasStatus ? String(fields.status).trim() : '';
  const newCalling = hasCalling ? String(fields.callingStatus).trim() : '';
  const newRemarks = hasRemarks ? String(fields.remarks).trim() : '';
  const newNote = hasNote ? String(fields.followUpNote).trim() : '';
  if (hasStatus && VALID_LEAD_STATUSES.indexOf(newStatus) === -1) {
    return { ok: false, error: 'Invalid status: ' + newStatus };
  }
  if (hasCalling && VALID_CALLING_STATUSES.indexOf(newCalling) === -1) {
    return { ok: false, error: 'Invalid calling status: ' + newCalling };
  }
  if (newRemarks.length > MAX_NOTE_LENGTH || newNote.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: 'Remarks / follow-up note must be ' + MAX_NOTE_LENGTH + ' characters or fewer' };
  }

  const row = await fetchLeadRow(rowNumber);
  if (!row) return { ok: false, error: 'Lead not found: ' + id };
  const lead = toLead(row);

  // Identity fingerprint: prove this is still the lead the advisor
  // opened (ids are stable now, so a mismatch means stale UI data).
  const expPhone = String(fields.expectedPhoneDigits || '').replace(/\D/g, '');
  if (expPhone && expPhone !== lead.phoneDigits.replace(/\D/g, '')) {
    return { ok: false, error: 'This lead has changed since you opened it. Please refresh and try again.' };
  }
  if (fields.expectedUserName && normName_(fields.expectedUserName) !== normName_(lead.userName)) {
    return { ok: false, error: 'This lead has changed since you opened it. Please refresh and try again.' };
  }
  if (fields.expectedSubmittedDate && fields.expectedSubmittedDate !== lead.submittedDate) {
    return { ok: false, error: 'This lead has changed since you opened it. Please refresh and try again.' };
  }

  if (user.role === 'advisor' && normName_(lead.advisorName) !== normName_(user.advisorName)) {
    return { ok: false, error: 'Not authorized to update this lead' };
  }

  const oldStatus = normalizeLeadStatus_(row.lead_status);
  const oldCalling = normalizeCallingStatus_(row.calling_status);
  const oldRemarks = String(row.remarks ?? '').trim();
  const oldNote = String(row.follow_up_note ?? '').trim();
  const effStatus = hasStatus ? newStatus : oldStatus;
  const effCalling = hasCalling ? newCalling : oldCalling;
  const effRemarks = hasRemarks ? newRemarks : oldRemarks;
  const effNote = hasNote ? newNote : oldNote;
  const changed =
    effStatus !== oldStatus || effCalling !== oldCalling || effRemarks !== oldRemarks || effNote !== oldNote;
  const willTrash =
    effStatus === 'Not Interested' && effCalling === 'Not Interested' && (hasStatus || hasCalling);

  if (!changed && !willTrash) {
    return { ok: true, changed: false, data: lead, lastSyncedAt: new Date().toISOString() };
  }

  const isClosedSave = LEAD_CLOSED_STATUSES.indexOf(effStatus) !== -1 || effCalling === 'Purchased';
  const patch: Record<string, unknown> = {
    lead_status: effStatus,
    calling_status: effCalling,
    remarks: effRemarks,
    follow_up_note: effNote,
    updated_at: new Date().toISOString(),
  };
  let historyExpiry = '';
  if (willTrash) {
    historyExpiry = 'Removed';
  } else if (isClosedSave) {
    historyExpiry = String(row.next_follow_up_expiry || '').trim();
  } else {
    const newExpiry = addDaysStr(todayDhaka(), 4);
    patch.next_follow_up_expiry = newExpiry;
    historyExpiry = newExpiry;
  }

  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { error: updateError } = await sb.from('leads').update(patch).eq('sheet_row', rowNumber);
  if (updateError) return { ok: false, error: 'Could not save the lead: ' + updateError.message };

  const historyError = await appendHistory([
    {
      leadId: id,
      rowNumber,
      updatedByEmail: user.email,
      updatedByName: userName.trim() || user.advisorName || user.email,
      role: user.role,
      oldStatus,
      newStatus: effStatus,
      oldCallingStatus: oldCalling,
      newCallingStatus: effCalling,
      oldRemarks,
      newRemarks: effRemarks,
      oldFollowUpNote: oldNote,
      newFollowUpNote: effNote,
      newExpiry: historyExpiry,
    },
  ]);
  if (historyError) {
    return {
      ok: false,
      error: 'The lead was saved, but its follow-up history could not be recorded. Please tell the Team Leader.',
    };
  }

  if (willTrash) {
    return { ok: true, trashed: true, leadId: id, lastSyncedAt: new Date().toISOString() };
  }
  const fresh = await fetchLeadRow(rowNumber);
  if (!fresh) return { ok: false, error: 'Lead not found after update: ' + id };
  return { ok: true, changed, data: toLead(fresh), lastSyncedAt: new Date().toISOString() };
}

export interface SubmitLeadFields {
  studentName?: string;
  phone?: string;
  course?: string;
  channel?: string;
  remarks?: string;
}

/** Submit a new lead from the portal, straight into Supabase. Advisor
 *  identity is derived server-side; a Team Leader submission lands
 *  Unassigned. Same validation + duplicate guard as the old action. */
export async function submitLeadToSupabase(user: PortalUser, fields: SubmitLeadFields, options?: { assignTo?: string }) {
  if (user.role === 'viewer') return { ok: false, error: 'View-only access: viewers cannot submit leads' };
  if (isReviewerRole(user.role)) return { ok: false, error: 'View-only access: reviewers cannot submit leads' };

  const studentName = String(fields.studentName || '').trim();
  const phoneRaw = String(fields.phone || '').trim();
  const course = String(fields.course || '').trim();
  const channel = String(fields.channel || '').trim();
  const remarks = String(fields.remarks || '').trim();
  if (!studentName) return { ok: false, error: 'Student name is required.' };
  if (studentName.length > 200) return { ok: false, error: 'Student name must be 200 characters or fewer.' };
  // Mobile number is optional (Ismail 2026-12-21); validate only if given.
  let digits = phoneRaw.replace(/\D/g, '');
  if (/^1[3-9]\d{8}$/.test(digits)) digits = '0' + digits;
  if (digits && !/^01[3-9]\d{8}$/.test(digits)) {
    return { ok: false, error: 'Enter a valid Bangladeshi mobile number (01XXXXXXXXX).' };
  }
  const phone = digits;
  if (!course) return { ok: false, error: 'Course name is required.' };
  if (course.length > 200) return { ok: false, error: 'Course name must be 200 characters or fewer.' };
  if (!channel) return { ok: false, error: 'Lead source channel is required.' };
  if (remarks.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: 'Remarks must be ' + MAX_NOTE_LENGTH + ' characters or fewer.' };
  }

  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };

  // Channel must be one the data already knows (Messenger / WhatsApp /
  // Live chat today) — guards against a forged request.
  if (['Messenger', 'WhatsApp', 'Live chat'].indexOf(channel) === -1) {
    const { data: known } = await sb.from('leads').select('sheet_row').eq('channel', channel).limit(1);
    if (!known || known.length === 0) {
      return { ok: false, error: 'Invalid lead source channel: ' + channel };
    }
  }

  // Duplicate guard: same mobile + same course in the last 24 hours.
  // submitted_at is Dhaka wall-clock stored as +00, so the cutoff is
  // rendered the same way (Dhaka = UTC+6, no DST).
  const cutoffWall = new Date(Date.now() - 24 * 60 * 60 * 1000 + 6 * 60 * 60 * 1000).toISOString();
  const { data: dupes, error: dupeError } = phone ? await sb
    .from('leads')
    .select('sheet_row')
    .eq('phone_digits', phone)
    .eq('course_name', course)
    .gte('submitted_at', cutoffWall)
    .limit(1) : { data: null, error: null };
  if (dupeError) return { ok: false, error: 'Could not check for duplicates: ' + dupeError.message };
  if (dupes && dupes.length > 0) {
    return {
      ok: false,
      duplicate: true,
      error: 'A lead with this mobile number and course was already submitted in the last 24 hours.',
    };
  }

  const submittedWall = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 19) + '+00:00';
  const advisorName = user.role === 'advisor' ? user.advisorName : (user.role === 'team-leader' && options?.assignTo ? options.assignTo : '');
  const { data: inserted, error: insertError } = await sb
    .from('leads')
    .insert({
      submitted_at: submittedWall,
      advisor_name: advisorName,
      course_name: course,
      user_name: studentName,
      phone_number: phone,
      phone_digits: phone,
      channel,
      lead_status: 'Pending',
      calling_status: 'Not Called',
      remarks,
      follow_up_note: '',
      next_follow_up_expiry: null,
    })
    .select(LEAD_COLUMNS + ',updated_at')
    .single();
  if (insertError || !inserted) {
    return { ok: false, error: 'Could not save the lead: ' + (insertError?.message || 'unknown error') };
  }
  return { ok: true, data: toLead(inserted as unknown as SupabaseLeadRow), lastSyncedAt: new Date().toISOString() };
}

/** Permanently delete ONE trashed lead (Team Leader only). A live lead
 *  can never be deleted through here. Lead numbers never renumber. */
export async function deleteTrashedLeadInSupabase(user: PortalUser, userName: string, id: string) {
  if (user.role !== 'team-leader') {
    return { ok: false, error: 'Only the Team Leader can permanently delete trashed leads.' };
  }
  const rowNumber = parseLeadId_(id);
  if (!rowNumber) return { ok: false, error: 'Invalid lead id: ' + id };
  const row = await fetchLeadRow(rowNumber);
  if (!row) return { ok: false, error: 'Lead not found: ' + id };
  if (
    normalizeLeadStatus_(row.lead_status) !== 'Not Interested' ||
    normalizeCallingStatus_(row.calling_status) !== 'Not Interested'
  ) {
    return {
      ok: false,
      error: 'This lead is not in the Not Interested trash bin — only trashed leads can be permanently deleted.',
    };
  }
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await sb.from('leads').delete().eq('sheet_row', rowNumber);
  if (error) return { ok: false, error: 'Could not delete the lead: ' + error.message };
  const historyError = await appendHistory([
    {
      leadId: id,
      rowNumber,
      updatedByEmail: user.email,
      updatedByName: userName.trim() || user.advisorName || user.email,
      role: user.role,
      oldStatus: 'Not Interested',
      newStatus: 'Not Interested',
      oldCallingStatus: 'Not Interested',
      newCallingStatus: 'Not Interested',
      oldRemarks: String(row.remarks ?? '').trim(),
      newRemarks: String(row.remarks ?? '').trim(),
      oldFollowUpNote: String(row.follow_up_note ?? '').trim(),
      newFollowUpNote: String(row.follow_up_note ?? '').trim(),
      newExpiry: 'Permanently deleted',
    },
  ]);
  if (historyError) {
    return {
      ok: false,
      error: 'The lead was permanently deleted, but its history entry could not be recorded. Please tell the Team Leader.',
    };
  }
  return { ok: true, deleted: true, leadId: id, lastSyncedAt: new Date().toISOString() };
}

/** Permanently delete ALL trashed leads (Team Leader only). */
export async function deleteAllTrashedLeadsInSupabase(user: PortalUser, userName: string) {
  if (user.role !== 'team-leader') {
    return { ok: false, error: 'Only the Team Leader can permanently delete trashed leads.' };
  }
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { data: rows, error: readError } = await sb
    .from('leads')
    .select('sheet_row,remarks,follow_up_note')
    .eq('lead_status', 'Not Interested')
    .eq('calling_status', 'Not Interested');
  if (readError) return { ok: false, error: 'Supabase read failed: ' + readError.message };
  const trashed = (rows || []) as { sheet_row: number; remarks: string | null; follow_up_note: string | null }[];
  if (trashed.length === 0) {
    return { ok: true, deleted: 0, leadIds: [] as string[], lastSyncedAt: new Date().toISOString() };
  }
  const { error: deleteError } = await sb
    .from('leads')
    .delete()
    .eq('lead_status', 'Not Interested')
    .eq('calling_status', 'Not Interested');
  if (deleteError) return { ok: false, error: 'Could not delete the trashed leads: ' + deleteError.message };
  const historyError = await appendHistory(
    trashed.map((r) => ({
      leadId: 'LEAD-' + r.sheet_row,
      rowNumber: r.sheet_row,
      updatedByEmail: user.email,
      updatedByName: userName.trim() || user.advisorName || user.email,
      role: user.role,
      oldStatus: 'Not Interested',
      newStatus: 'Not Interested',
      oldCallingStatus: 'Not Interested',
      newCallingStatus: 'Not Interested',
      oldRemarks: String(r.remarks ?? '').trim(),
      newRemarks: String(r.remarks ?? '').trim(),
      oldFollowUpNote: String(r.follow_up_note ?? '').trim(),
      newFollowUpNote: String(r.follow_up_note ?? '').trim(),
      newExpiry: 'Permanently deleted',
    })),
  );
  if (historyError) {
    return {
      ok: false,
      error: 'The trashed leads were permanently deleted, but their history entries could not be recorded. Please tell the Team Leader.',
    };
  }
  return {
    ok: true,
    deleted: trashed.length,
    leadIds: trashed.map((r) => 'LEAD-' + r.sheet_row),
    lastSyncedAt: new Date().toISOString(),
  };
}

/** Reassign ONE trashed lead back to an advisor (Team Leader only,
 *  Ismail 2026-12-30). Trash is not a flag: a lead is trashed when
 *  BOTH statuses are Not Interested, so un-trashing resets them to the
 *  new-lead starting pair (Pending / Not Called, same as submitLead).
 *  Assignment is the advisor_name column (advisors are matched by
 *  normalized name everywhere). Validity renews like a changed open
 *  save: today (Asia/Dhaka) + 4 days. Remarks are kept; a short
 *  reassignment line is appended to the follow-up note so the new
 *  advisor sees where the lead came from. */
export async function reassignTrashedLead(
  user: PortalUser,
  userName: string,
  id: string,
  advisorEmail: string,
) {
  if (user.role !== 'team-leader') {
    return { ok: false, error: 'Only the Team Leader can reassign trashed leads.' };
  }
  const rowNumber = parseLeadId_(id);
  if (!rowNumber) return { ok: false, error: 'Invalid lead id: ' + id };
  const email = String(advisorEmail || '').trim().toLowerCase();
  if (!email) return { ok: false, error: 'Select an advisor to assign this lead to.' };

  const row = await fetchLeadRow(rowNumber);
  if (!row) return { ok: false, error: 'Lead not found: ' + id };
  if (
    normalizeLeadStatus_(row.lead_status) !== 'Not Interested' ||
    normalizeCallingStatus_(row.calling_status) !== 'Not Interested'
  ) {
    return {
      ok: false,
      error: 'This lead is not in the Not Interested trash bin — only trashed leads can be reassigned from here.',
    };
  }

  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase is not configured.' };
  const { data: emp, error: empError } = await sb
    .from('employees')
    .select('employee_name,email,employment_status')
    .ilike('email', email)
    .maybeSingle();
  if (empError) return { ok: false, error: 'Could not look up the advisor: ' + empError.message };
  if (!emp || !emp.employee_name) return { ok: false, error: 'Advisor not found.' };
  if (String(emp.employment_status || '').toLowerCase() === 'inactive') {
    return { ok: false, error: 'That advisor is inactive — select an active advisor.' };
  }

  const oldRemarks = String(row.remarks ?? '').trim();
  const oldNote = String(row.follow_up_note ?? '').trim();
  const today = todayDhaka();
  const reassignLine = `Reassigned by Team Leader to ${emp.employee_name} on ${today}.`;
  const newNote = (oldNote ? oldNote + '\n' + reassignLine : reassignLine).slice(0, MAX_NOTE_LENGTH);
  const newExpiry = addDaysStr(today, 4);

  const { data: updatedRows, error: updateError } = await sb
    .from('leads')
    .update({
      advisor_name: emp.employee_name,
      lead_status: 'Pending',
      calling_status: 'Not Called',
      follow_up_note: newNote,
      next_follow_up_expiry: newExpiry,
      updated_at: new Date().toISOString(),
    })
    .eq('sheet_row', rowNumber)
    // Guard against a race: only un-trash if it is still trashed.
    .eq('lead_status', row.lead_status)
    .eq('calling_status', row.calling_status)
    .select('sheet_row');
  if (updateError) return { ok: false, error: 'Could not reassign the lead: ' + updateError.message };
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'This lead changed just now. Please refresh and try again.' };
  }

  const historyError = await appendHistory([
    {
      leadId: id,
      rowNumber,
      updatedByEmail: user.email,
      updatedByName: userName.trim() || user.advisorName || user.email,
      role: user.role,
      oldStatus: 'Not Interested',
      newStatus: 'Pending',
      oldCallingStatus: 'Not Interested',
      newCallingStatus: 'Not Called',
      oldRemarks,
      newRemarks: oldRemarks,
      oldFollowUpNote: oldNote,
      newFollowUpNote: newNote,
      newExpiry,
    },
  ]);
  if (historyError) {
    return {
      ok: false,
      error: 'The lead was reassigned, but its history entry could not be recorded. Please tell the Team Leader.',
    };
  }
  const fresh = await fetchLeadRow(rowNumber);
  return {
    ok: true,
    reassigned: true,
    leadId: id,
    advisorName: emp.employee_name,
    advisorEmail: String(emp.email || email).toLowerCase(),
    data: fresh ? toLead(fresh) : undefined,
    lastSyncedAt: new Date().toISOString(),
  };
}
