// Server-only authorization helpers for the Activity Tracker module
// (Phase 1). Every Activity Tracker API route must resolve its caller
// through these helpers — NEVER trust the role or employee id the frontend
// sends, and NEVER trust the JWT role alone.
//
// Role model (same philosophy as the leads module):
// - The role is re-derived from the Apps Script `auth` action on EVERY
//   request via getPortalUser() (Employee Database sheet is the allowlist).
// - team-leader: full access (view team, stop activities, manage
//   reconciliation, manage categories).
// - qa / trainer / assistant-manager: read-only team access, like the
//   Team Leader (no writes). The three reviewer roles share one
//   permission set — see isReviewerRole in lib/roles.ts.
// - advisor: own records only; must have a verified Employee Database
//   record (employeeId + advisorName) to start/stop activities.
// - viewer: NO access to the Activity Tracker (same as /leads — viewers
//   are analytics-only for the lead module).
//
// This file must never be imported by a client component.

import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser, type PortalUser } from '@/lib/leads-supabase';
import { isReviewerRole } from '@/lib/roles';

export class ActivityAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Resolve the signed-in portal user, re-deriving the role server-side.
 *  Throws ActivityAuthError(401) when there is no usable session. */
export async function requireActivityUser(): Promise<PortalUser> {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) throw new ActivityAuthError(401, 'Sign-in required.');
  const user = await getPortalUser(email);
  if (!user) {
    throw new ActivityAuthError(401, 'Unauthorized: this account is not allowed on the portal.');
  }
  return user;
}

/** Viewers are analytics-only for leads and have no Activity Tracker access. */
export function assertActivityAccess(user: PortalUser): void {
  if (user.role === 'viewer') {
    throw new ActivityAuthError(403, 'View-only access: viewers cannot use the Activity Tracker.');
  }
}

export function isTeamLeader(user: PortalUser): boolean {
  return user.role === 'team-leader';
}

/** Reviewers (QA, trainers, Assistant Manager) read everything like
 *  the Team Leader but change nothing. */
export function isReadOnlyTeamViewer(user: PortalUser): boolean {
  return isReviewerRole(user.role);
}

/** Only the Team Leader manages categories, reconciliation and force-stops. */
export function canManageActivity(user: PortalUser): boolean {
  return user.role === 'team-leader';
}

/** Team-wide read access (Live Dashboard, team reports): TL + reviewers only. */
export function canViewTeamActivity(user: PortalUser): boolean {
  return user.role === 'team-leader' || isReviewerRole(user.role);
}

/** Advisors act only on their own records. Returns their verified TE id
 *  and name from the Employee Database (never from the request body). */
export function requireAdvisorIdentity(user: PortalUser): { employeeId: string; advisorName: string } {
  if (user.role !== 'advisor' || !user.employeeId || !user.advisorName) {
    throw new ActivityAuthError(403, 'Only advisors can perform this action.');
  }
  return { employeeId: user.employeeId, advisorName: user.advisorName };
}
