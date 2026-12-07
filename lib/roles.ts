// Reviewer roles: read-only all-access accounts, like QA.
//
// The portal has three "reviewer" roles with IDENTICAL permissions —
// they read everything like the Team Leader but cannot change anything:
//   qa                 — Quality Analysis staff (explicit allowlist).
//   trainer            — Trainers (explicit allowlist).
//   assistant-manager  — Assistant Manager (explicit allowlist).
// The role strings are distinct so the UI can show the right label
// (see roleLabel in lib/nav.ts), but every permission check must use
// isReviewerRole() so all three roles always get exactly the same
// access. Never write `role === 'qa'` in a permission check —
// use this helper instead. (The helper itself is the one place that
// lists the three role strings.)

import type { PortalRole } from '@/lib/auth';

export const REVIEWER_ROLES: PortalRole[] = ['qa', 'trainer', 'assistant-manager'];

/** True for qa, trainer and assistant-manager — all read-only reviewers. */
export function isReviewerRole(role: PortalRole | string | null | undefined): boolean {
  return role === 'qa' || role === 'trainer' || role === 'assistant-manager';
}
