/**
 * Role Based Access management (2026-12-13). Server-side only.
 *
 * Assigned roles live in Supabase public.portal_roles; the Apps Script
 * auth lookup reads them (60s cache), so a change here takes effect
 * within about a minute. People without an assignment keep the default
 * rules: active employee -> Advisor, company account -> Viewer.
 * Internal role 'team-leader' is labelled Admin in the UI — full
 * access to everything.
 *
 * Guards: an Admin cannot change or remove their own assignment, and
 * the last Admin assignment cannot be removed or demoted — the portal
 * can never be left without an Admin through this screen. (The Team
 * Leader's email is also hardcoded in Apps Script as a final fallback.)
 */

import { getSupabase } from '@/lib/supabase';
import { portalUserCache } from '@/lib/portal-user-cache';

export const PORTAL_ROLES = [
  'team-leader',
  'advisor',
  'qa',
  'trainer',
  'assistant-manager',
  'viewer',
] as const;
export type PortalRoleName = (typeof PORTAL_ROLES)[number];

export interface RolePerson {
  email: string;
  name: string;
  employeeId: string;
  /** Assigned role from portal_roles, '' when none (default rules). */
  assignedRole: string;
  /** Role the person effectively gets today. */
  effectiveRole: string;
  isEmployee: boolean;
  employmentStatus: string;
}

interface EmployeeRow {
  employee_id: string;
  employee_name: string;
  email: string | null;
  employment_status: string | null;
}

interface RoleRow {
  email: string;
  role: string;
  display_name: string;
}

/** Everyone relevant to role management: all employees plus everyone
 *  with an assigned role who is not an employee. */
export async function listRolePeople(): Promise<RolePerson[]> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const [empRes, roleRes] = await Promise.all([
    sb
      .from('employees')
      .select('employee_id,employee_name,email,employment_status')
      .order('employee_name', { ascending: true }),
    sb.from('portal_roles').select('email,role,display_name'),
  ]);
  if (empRes.error) throw new Error('Supabase read failed: ' + empRes.error.message);
  if (roleRes.error) throw new Error('Supabase read failed: ' + roleRes.error.message);
  const roles = new Map<string, RoleRow>();
  ((roleRes.data || []) as RoleRow[]).forEach((r) => roles.set(r.email.toLowerCase(), r));

  const people: RolePerson[] = [];
  const seen = new Set<string>();
  ((empRes.data || []) as EmployeeRow[]).forEach((e) => {
    const email = String(e.email || '').trim().toLowerCase();
    if (!email) return;
    seen.add(email);
    const assigned = roles.get(email)?.role || '';
    const inactive = String(e.employment_status || '').trim().toLowerCase() === 'inactive';
    people.push({
      email,
      name: e.employee_name,
      employeeId: e.employee_id,
      assignedRole: assigned,
      effectiveRole: assigned || (inactive ? 'none' : 'advisor'),
      isEmployee: true,
      employmentStatus: e.employment_status || '',
    });
  });
  roles.forEach((r, email) => {
    if (seen.has(email)) return;
    people.push({
      email,
      name: r.display_name || email,
      employeeId: '',
      assignedRole: r.role,
      effectiveRole: r.role,
      isEmployee: false,
      employmentStatus: '',
    });
  });
  people.sort((a, b) => a.name.localeCompare(b.name));
  return people;
}

async function countAdmins(): Promise<number> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const { data, error } = await sb
    .from('portal_roles')
    .select('email')
    .eq('role', 'team-leader');
  if (error) throw new Error('Supabase read failed: ' + error.message);
  return (data || []).length;
}

/** Assign (or change) a role. Returns an error string, or null. */
export async function assignRole(
  actorEmail: string,
  email: string,
  role: string,
  displayName: string,
): Promise<string | null> {
  const target = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) return 'Enter a valid email address.';
  if (!(PORTAL_ROLES as readonly string[]).includes(role)) return 'Invalid role: ' + role;
  if (target === actorEmail.trim().toLowerCase() && role !== 'team-leader') {
    return 'You cannot change your own Admin role.';
  }
  const sb = getSupabase();
  if (!sb) return 'Supabase is not configured.';
  const { data: current } = await sb
    .from('portal_roles')
    .select('email,role')
    .eq('email', target)
    .maybeSingle();
  if (current?.role === 'team-leader' && role !== 'team-leader' && (await countAdmins()) <= 1) {
    return 'This is the last Admin — assign another Admin first.';
  }
  const { error } = await sb.from('portal_roles').upsert(
    {
      email: target,
      role,
      display_name: displayName.trim(),
      updated_by: actorEmail,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'email' },
  );
  portalUserCache.clear();
  return error ? 'Could not save the role: ' + error.message : null;
}

/** Remove an assignment (back to default rules). Error string or null. */
export async function removeRoleAssignment(
  actorEmail: string,
  email: string,
): Promise<string | null> {
  const target = email.trim().toLowerCase();
  if (target === actorEmail.trim().toLowerCase()) {
    return 'You cannot remove your own Admin role.';
  }
  const sb = getSupabase();
  if (!sb) return 'Supabase is not configured.';
  const { data: current } = await sb
    .from('portal_roles')
    .select('email,role')
    .eq('email', target)
    .maybeSingle();
  if (!current) return 'This person has no assigned role to remove.';
  if (current.role === 'team-leader' && (await countAdmins()) <= 1) {
    return 'This is the last Admin — assign another Admin first.';
  }
  const { error } = await sb.from('portal_roles').delete().eq('email', target);
  portalUserCache.clear();
  return error ? 'Could not remove the role: ' + error.message : null;
}
