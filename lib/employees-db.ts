/**
 * Server-side only employee directory storage (Supabase public.employees).
 *
 * Employee Profile moved into the portal 2026-12-13: the Team Leader
 * creates/edits profiles in the portal and Supabase is the source of
 * truth for the directory + profile pages. The Employee Database sheet
 * was imported once as the backup (source = 'sheet-import'); new and
 * edited profiles are source = 'portal'.
 *
 * NOTE: login/role derivation still reads the Employee Database sheet
 * via the Apps Script `auth` action (Phase 3 will switch it). A profile
 * created here shows in the directory immediately but cannot sign in
 * until Phase 3 lands.
 *
 * Uses the service_role key via getSupabase() — RLS is on with no
 * policies. Never import this file from client components.
 */

import { getSupabase } from '@/lib/supabase';
import { portalUserCache } from '@/lib/portal-user-cache';
import { TtlCache } from '@/lib/ttl-cache';
import { DESIGNATIONS, type Employee } from '@/lib/types';

export const EMPLOYEE_PHOTO_BUCKET = 'employee-photos';

interface EmployeeRow {
  employee_id: string;
  employee_name: string;
  photo_url: string;
  designation: string;
  team_name: string;
  contact_number: string;
  email: string;
  joining_date: string;
  employment_status: string;
  reporting_manager: string;
  blood_group: string;
  i_help_id: string;
  source: string;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  'employee_id, employee_name, photo_url, designation, team_name, contact_number, email, joining_date, employment_status, reporting_manager, blood_group, i_help_id, source, created_at, updated_at';

function rowToEmployee(r: EmployeeRow): Employee {
  return {
    employeeId: r.employee_id,
    employeeName: r.employee_name,
    photoUrl: r.photo_url || '',
    designation: r.designation || '',
    teamName: r.team_name || '',
    contactNumber: r.contact_number || '',
    email: r.email || '',
    joiningDate: r.joining_date || '',
    employmentStatus: r.employment_status || '',
    reportingManager: r.reporting_manager || '',
    bloodGroup: r.blood_group || '',
    iHelpId: r.i_help_id || '',
  };
}

export interface EmployeeListResult {
  data: Employee[];
  total: number;
  /** Latest updated_at across all rows (ISO), '' when the table is empty. */
  lastUpdatedAt: string;
}

export type EmployeeSort = 'name_asc' | 'name_desc' | 'id_asc' | 'joining_new' | 'joining_old';

async function fetchAllRows(): Promise<EmployeeRow[]> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.from('employees').select(COLUMNS);
  if (error) throw new Error(`Could not load employees: ${error.message}`);
  return (data || []) as EmployeeRow[];
}

const employeeListCache = new TtlCache<Employee[]>(60_000, 1);

/** Every employee, kept for 60 seconds. For report joins (names, emails,
 *  I-help IDs) — the directory itself always reads fresh rows. */
export function listAllEmployeesCached(): Promise<Employee[]> {
  return employeeListCache.get('all', async () => (await fetchAllRows()).map(rowToEmployee));
}

function clearEmployeeCaches() {
  employeeListCache.clear();
  portalUserCache.clear();
}

function sortEmployees(list: Employee[], sort: EmployeeSort): Employee[] {
  const byName = (a: Employee, b: Employee) => a.employeeName.localeCompare(b.employeeName);
  switch (sort) {
    case 'name_desc':
      return list.sort((a, b) => byName(b, a));
    case 'id_asc':
      return list.sort((a, b) => a.employeeId.localeCompare(b.employeeId, undefined, { numeric: true }));
    case 'joining_new':
      return list.sort((a, b) => (b.joiningDate || '').localeCompare(a.joiningDate || '') || byName(a, b));
    case 'joining_old':
      return list.sort((a, b) => (a.joiningDate || '9999').localeCompare(b.joiningDate || '9999') || byName(a, b));
    case 'name_asc':
    default:
      return list.sort(byName);
  }
}

export async function listEmployees(params: {
  page?: number;
  pageSize?: number;
  sort?: string;
  search?: string;
  designation?: string;
  status?: string;
  team?: string;
}): Promise<EmployeeListResult> {
  const rows = await fetchAllRows();
  const lastUpdatedAt = rows.reduce((max, r) => (r.updated_at > max ? r.updated_at : max), '');

  let list = rows.map(rowToEmployee);
  const q = (params.search || '').trim().toLowerCase();
  if (q) {
    list = list.filter(
      (e) => e.employeeName.toLowerCase().includes(q) || e.employeeId.toLowerCase().includes(q),
    );
  }
  if (params.designation) list = list.filter((e) => e.designation === params.designation);
  if (params.status) list = list.filter((e) => e.employmentStatus === params.status);
  if (params.team) list = list.filter((e) => e.teamName === params.team);

  list = sortEmployees(list, (params.sort as EmployeeSort) || 'name_asc');

  const total = list.length;
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(200, Math.max(1, params.pageSize || 50));
  const data = list.slice((page - 1) * pageSize, page * pageSize);
  return { data, total, lastUpdatedAt };
}

export async function getEmployeeById(id: string): Promise<Employee | null> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('employees')
    .select(COLUMNS)
    .eq('employee_id', id)
    .maybeSingle();
  if (error) throw new Error(`Could not load employee: ${error.message}`);
  return data ? rowToEmployee(data as EmployeeRow) : null;
}

export async function employeesMeta(): Promise<{
  totalEmployees: number;
  designations: string[];
  employmentStatuses: string[];
  teams: string[];
}> {
  const rows = await fetchAllRows();
  const distinct = (vals: string[]) => [...new Set(vals.filter(Boolean))].sort();
  const designations = [
    ...DESIGNATIONS.filter((d) => rows.some((r) => r.designation === d)),
    ...distinct(rows.map((r) => r.designation)).filter(
      (d) => !(DESIGNATIONS as readonly string[]).includes(d),
    ),
  ];
  return {
    totalEmployees: rows.length,
    designations,
    employmentStatuses: distinct(rows.map((r) => r.employment_status)),
    teams: distinct(rows.map((r) => r.team_name)),
  };
}

// ---------------------------------------------------------------------------
// Create / update (Team Leader only — enforced in the API routes)
// ---------------------------------------------------------------------------

export interface EmployeeInput {
  employeeId: string;
  employeeName: string;
  photoUrl: string;
  designation: string;
  teamName: string;
  contactNumber: string;
  email: string;
  joiningDate: string;
  employmentStatus: string;
  reportingManager: string;
  bloodGroup: string;
  iHelpId: string;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const EMPLOYMENT_STATUSES = ['Active', 'Inactive'];

/** Normalize + validate a form payload. Returns the cleaned input or an
 *  error message. `isCreate` also validates the Employee ID format. */
export function validateEmployeeInput(
  raw: Partial<EmployeeInput>,
  isCreate: boolean,
): { input: EmployeeInput } | { error: string } {
  const s = (v: unknown) => String(v ?? '').trim();
  const input: EmployeeInput = {
    employeeId: s(raw.employeeId).toUpperCase(),
    employeeName: s(raw.employeeName),
    photoUrl: s(raw.photoUrl),
    designation: s(raw.designation),
    teamName: s(raw.teamName),
    contactNumber: s(raw.contactNumber),
    email: s(raw.email).toLowerCase(),
    joiningDate: s(raw.joiningDate),
    employmentStatus: s(raw.employmentStatus) || 'Active',
    reportingManager: s(raw.reportingManager),
    bloodGroup: s(raw.bloodGroup).toUpperCase(),
    iHelpId: s(raw.iHelpId),
  };

  if (isCreate && !/^[A-Z]{1,4}\d{1,6}$/.test(input.employeeId)) {
    return { error: 'Employee ID must look like TE225 (letters then numbers).' };
  }
  if (!input.employeeName) return { error: 'Employee name is required.' };
  if (!(DESIGNATIONS as readonly string[]).includes(input.designation)) {
    return { error: `Designation must be one of: ${DESIGNATIONS.join(', ')}.` };
  }
  if (!input.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    return { error: 'A valid email address is required (it is the portal login).' };
  }
  if (input.iHelpId && !/^\d+$/.test(input.iHelpId)) {
    return { error: 'I-help ID must be numbers only.' };
  }
  // Create: ISO date or empty. Update: also accept the untouched original
  // value round-tripping from the sheet import (display falls back to the
  // raw string), so editing another field never wipes an odd-format date.
  if (input.joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.joiningDate) && (isCreate || input.joiningDate.length > 30)) {
    return { error: 'Joining date must be a valid date.' };
  }
  if (!EMPLOYMENT_STATUSES.includes(input.employmentStatus)) {
    return { error: 'Employment status must be Active or Inactive.' };
  }
  if (input.bloodGroup && !BLOOD_GROUPS.includes(input.bloodGroup)) {
    return { error: `Blood group must be one of: ${BLOOD_GROUPS.join(', ')}.` };
  }
  if (input.photoUrl && !/^https?:\/\//i.test(input.photoUrl)) {
    return { error: 'Photo URL must start with http:// or https://.' };
  }
  return { input };
}

function inputToRow(input: EmployeeInput): Record<string, string> {
  return {
    employee_id: input.employeeId,
    employee_name: input.employeeName,
    photo_url: input.photoUrl,
    designation: input.designation,
    team_name: input.teamName,
    contact_number: input.contactNumber,
    email: input.email,
    joining_date: input.joiningDate,
    employment_status: input.employmentStatus,
    reporting_manager: input.reportingManager,
    blood_group: input.bloodGroup,
    i_help_id: input.iHelpId,
    source: 'portal',
    updated_at: new Date().toISOString(),
  };
}

/** Friendly duplicate check before writing (the unique indexes are the
 *  backstop). `excludeId` is the employee being edited. */
async function duplicateError(input: EmployeeInput, excludeId: string): Promise<string | null> {
  const rows = await fetchAllRows();
  const others = rows.filter((r) => r.employee_id !== excludeId);
  if (others.some((r) => r.employee_id === input.employeeId)) {
    return `Employee ID ${input.employeeId} already exists.`;
  }
  const emailOwner = others.find((r) => r.email.toLowerCase() === input.email);
  if (emailOwner) {
    return `Email ${input.email} is already used by ${emailOwner.employee_name} (${emailOwner.employee_id}).`;
  }
  if (input.iHelpId) {
    const iHelpOwner = others.find((r) => r.i_help_id === input.iHelpId);
    if (iHelpOwner) {
      return `I-help ID ${input.iHelpId} is already used by ${iHelpOwner.employee_name} (${iHelpOwner.employee_id}).`;
    }
  }
  return null;
}

export async function createEmployee(
  input: EmployeeInput,
): Promise<{ employee: Employee } | { error: string }> {
  const dup = await duplicateError(input, '');
  if (dup) return { error: dup };
  const supabase = getSupabase();
  if (!supabase) return { error: 'Supabase is not configured.' };
  const { data, error } = await supabase
    .from('employees')
    .insert(inputToRow(input))
    .select(COLUMNS)
    .single();
  clearEmployeeCaches();
  if (error) return { error: `Could not create employee: ${error.message}` };
  return { employee: rowToEmployee(data as EmployeeRow) };
}

export async function updateEmployee(
  id: string,
  input: EmployeeInput,
): Promise<{ employee: Employee } | { error: string }> {
  // Employee ID is the primary key and appears in profile URLs — locked.
  const fixed: EmployeeInput = { ...input, employeeId: id };
  const dup = await duplicateError(fixed, id);
  if (dup) return { error: dup };
  const supabase = getSupabase();
  if (!supabase) return { error: 'Supabase is not configured.' };
  const { data, error } = await supabase
    .from('employees')
    .update(inputToRow(fixed))
    .eq('employee_id', id)
    .select(COLUMNS)
    .maybeSingle();
  clearEmployeeCaches();
  if (error) return { error: `Could not update employee: ${error.message}` };
  if (!data) return { error: `Employee not found: ${id}` };
  return { employee: rowToEmployee(data as EmployeeRow) };
}

/** Permanently remove an employee profile (resigned advisors).
 *  Team Leader only — enforced in the API route. */
export async function deleteEmployee(
  id: string,
): Promise<{ ok: true } | { error: string }> {
  const supabase = getSupabase();
  if (!supabase) return { error: 'Supabase is not configured.' };
  const { data, error } = await supabase
    .from('employees')
    .delete()
    .eq('employee_id', id)
    .select('employee_id');
  clearEmployeeCaches();
  if (error) return { error: `Could not remove employee: ${error.message}` };
  if (!data || data.length === 0) return { error: `Employee not found: ${id}` };
  return { ok: true };
}
