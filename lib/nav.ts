// Shared navigation configuration for the portal sidebar.
//
// This is the SINGLE source of truth for the left sidebar: the menu
// structure, the route each item opens, which roles may see each item,
// and the page title / breadcrumb shown in the AppHeader.
//
// ROLE VISIBILITY MIRRORS THE EXISTING PAGE/API GUARDS — it does not
// replace them. Hiding a menu item is not security: every protected
// page and API route enforces its own server-side authorization (see
// the guards in each page.tsx and lib/auth.ts / lib/activity-auth.ts).
// The roles below only decide what the sidebar SHOWS, using exactly
// the same rules the pages already enforce:
//
//   team-leader — ismail@10minuteschool.com, sees everything.
//   qa          — Quality Analysis (mamunur@, bipasha@, amin@,
//                 all @10minuteschool.com): reads everything like the
//                 Team Leader, cannot change anything.
//   trainer     — Trainers (nabid@, nasrin@): exactly the same
//                 read-only all-access as QA.
//   assistant-manager — Assistant Manager (sourav@): exactly the same
//                 read-only all-access as QA.
//                 The three reviewer roles share one permission set
//                 (see isReviewerRole in lib/roles.ts); only the
//                 displayed label differs. Time Reconciliation is
//                 hidden even for reviewers (TL-only).
//   advisor     — Employee Database email match: own leads, own
//                 activity, own KPI row, own roster. No Activity
//                 Settings, no Time Reconciliation, no swap approvals.
//   viewer      — any other @10minuteschool.com account: Lead Team
//                 Analytics ONLY (plus the public directory).
// Unauthenticated visitors see only Dashboard + Employee Profile
// (both public) and a Sign in entry. The public home (/) and
// /employee/[id] keep working for anonymous visitors.
//
// There is NO Admin role in this portal; the top role is team-leader.

import type { PortalRole } from '@/lib/auth';

export type NavRole = PortalRole;

export interface NavChild {
  label: string;
  href: string;
  /** Roles that may see this item. */
  roles: NavRole[];
  /** Match this exact path only (default: this path and anything below it). */
  exact?: boolean;
}

export interface NavItem {
  label: string;
  /** Lucide icon key — resolved in components/Sidebar.tsx. */
  icon: string;
  /** Leaf items navigate here. Group items have no href (click toggles). */
  href?: string;
  /** Roles that may see this item (or its group). */
  roles: NavRole[];
  /** Match this exact path only (default: this path and anything below it). */
  exact?: boolean;
  /** Shown as a disabled "Coming soon" entry — no real page exists yet. */
  soon?: boolean;
  children?: NavChild[];
}

export const ALL_ROLES: NavRole[] = ['team-leader', 'qa', 'trainer', 'assistant-manager', 'advisor', 'viewer'];
export const TEAM_AND_REVIEWERS: NavRole[] = ['team-leader', 'qa', 'trainer', 'assistant-manager'];
export const TEAM_ONLY: NavRole[] = ['team-leader'];
export const TEAM_REVIEWERS_ADVISOR: NavRole[] = ['team-leader', 'qa', 'trainer', 'assistant-manager', 'advisor'];

export const NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    icon: 'dashboard',
    href: '/dashboard',
    roles: ALL_ROLES,
    exact: true,
  },
  {
    label: 'Employee Profile',
    icon: 'users',
    // Resolved at render time in the Sidebar: advisors link to their own
    // profile (/employee/[employeeId] from the session); everyone else
    // links to the public directory (/), which is the same target as
    // Dashboard for those users (see the report — flagged duplication).
    href: '/',
    roles: ALL_ROLES,
  },
  {
    label: 'KPI Performance',
    icon: 'gauge',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      // Exact: /kpi/overview starts with /kpi, so without exact both
      // children would highlight on the overview page.
      { label: 'KPI Performance', href: '/kpi', roles: TEAM_REVIEWERS_ADVISOR, exact: true },
      // Performance Overview (2026-12-10): the Raw Data report,
      // advisor-wise — same roles as KPI Performance (viewer blocked).
      { label: 'Performance Overview', href: '/kpi/overview', roles: TEAM_REVIEWERS_ADVISOR },
    ],
  },
  {
    label: 'Sales Performance',
    icon: 'trending',
    // Real page (built 2026-12-07): /sales is a focused sales view
    // reusing the /analytics data layer (/api/dashboard +
    // /api/advisor-stats). Same role visibility as Lead Analytics
    // — viewers see the full-team sales view read-only, mirroring
    // /analytics (the APIs scope server-side; advisors see only
    // their own row).
    roles: ALL_ROLES,
    children: [
      { label: 'Team Sales Performance', href: '/sales', roles: ALL_ROLES, exact: true },
      // My Sales Report: Advisor role ONLY (2026-12-17 spec).
      { label: 'My Sales Report', href: '/sales/my', roles: ['advisor'] },
    ],
  },
  {
    label: 'Lead Management',
    icon: 'target',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      { label: 'Potential Lead Track', href: '/leads', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Call Back Request', href: '/leads/callback', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Follow-Up Schedule', href: '/leads/followup-schedule', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Lead Analytics', href: '/analytics', roles: ALL_ROLES },
      // Not Interested Leads trash bin — Team Leader ONLY (advisors,
      // reviewers, viewers never see it; the page + APIs enforce it too).
      { label: 'Not Interested Leads', href: '/leads/trash', roles: TEAM_ONLY },
    ],
  },
  {
    label: 'Activity Tracker',
    icon: 'activity',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      { label: 'My Activity', href: '/activity', roles: TEAM_REVIEWERS_ADVISOR, exact: true },
      { label: 'Live Team Activity Dashboard', href: '/activity/live', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Activity Reports', href: '/activity/reports', roles: TEAM_REVIEWERS_ADVISOR },
      // Time Reconciliation is Team Leader ONLY — hidden even for reviewers,
      // matching the existing nav rule (verified 2026-12-05).
      { label: 'Time Reconciliation', href: '/activity/reconciliation', roles: TEAM_ONLY },
      // Activity Settings is Team Leader + reviewers (hidden for advisors).
      { label: 'Activity Settings', href: '/activity/settings', roles: TEAM_AND_REVIEWERS },
    ],
  },
  {
    label: 'Team Roster',
    icon: 'calendar',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      { label: 'Monthly Roster', href: '/roster', roles: TEAM_REVIEWERS_ADVISOR, exact: true },
      { label: 'My Individual Roster', href: '/roster/my', roles: TEAM_REVIEWERS_ADVISOR },
      // DEVIATION FROM THE SPEC (flagged in the report): the spec's
      // Team Roster list omits these two EXISTING advisor pages. They
      // are kept — dropping them would break existing functionality.
      // The submit route is /roster/swap/new (not /roster/swap/submit).
      { label: 'Submit Swap Request', href: '/roster/swap/new', roles: ['advisor'] },
      { label: 'My Swap Requests', href: '/roster/swap/requests', roles: ['advisor'] },
      // Swap Approval Management is TL-only with a reviewer read-only view;
      // the page itself enforces who may approve.
      { label: 'Swap Approval Management', href: '/roster/swap/approvals', roles: TEAM_AND_REVIEWERS },
      { label: 'Swap History', href: '/roster/swap/history', roles: TEAM_REVIEWERS_ADVISOR },
    ],
  },
  {
    label: 'Chat Performance',
    icon: 'chat',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      { label: 'Overall Chat Overview', href: '/chat', roles: TEAM_REVIEWERS_ADVISOR, exact: true },
      { label: 'Advisor Performance', href: '/chat/advisors', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Channel Analytics', href: '/chat/channels', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Daily Chat Reports', href: '/chat/daily', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'Query Analytics', href: '/chat/queries', roles: TEAM_REVIEWERS_ADVISOR },
    ],
  },
  {
    label: 'Quality Performance',
    icon: 'quality',
    roles: TEAM_REVIEWERS_ADVISOR,
    children: [
      { label: 'Team Wise Quality', href: '/quality', roles: TEAM_REVIEWERS_ADVISOR, exact: true },
      { label: 'All Advisors Quality', href: '/quality/advisors', roles: TEAM_REVIEWERS_ADVISOR },
      { label: 'QA Wise Quality', href: '/quality/qa', roles: TEAM_AND_REVIEWERS },
    ],
  },
  {
    // Advisor Feedback (Ismail 2026-12-30): TL gives improvement
    // feedback; advisors see their own as Team Leader Feedback.
    label: 'Advisor Feedback',
    icon: 'feedback',
    href: '/feedback',
    roles: TEAM_REVIEWERS_ADVISOR,
  },
  {
    label: 'Settings',
    icon: 'settings',
    href: '/settings',
    roles: TEAM_REVIEWERS_ADVISOR,
  },
];

/** Items visible for a role (null = unauthenticated visitor). */
export function visibleItems(role: NavRole | null | undefined): NavItem[] {
  return NAV_ITEMS.map((item) => {
    if (!item.children) {
      if (!role) {
        // Anonymous visitors: public items only.
        return item.label === 'Dashboard' || item.label === 'Employee Profile' ? item : null;
      }
      return item.roles.includes(role) ? item : null;
    }
    if (!role) return null;
    // A group is visible iff it has at least one visible child — the
    // group's own roles list is NOT an extra gate (e.g. viewers must
    // still see "Lead Management" containing only "Lead Analytics",
    // even though the group itself is not viewer-listed).
    const children = item.children.filter((c) => c.roles.includes(role));
    if (children.length === 0) return null;
    return { ...item, children };
  }).filter((i): i is NavItem => i !== null);
}

/** Does this path activate the given href? */
export function pathMatches(href: string, pathname: string, exact?: boolean): boolean {
  if (exact || href === '/') return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The nav label for a pathname (used for the header title/breadcrumb). */
export function titleForPath(pathname: string): { section: string; page: string } {
  if (pathname === '/login') return { section: '', page: 'Sign in' };
  if (pathname === '/settings') return { section: '', page: 'Settings' };
  for (const item of NAV_ITEMS) {
    if (item.children) {
      for (const child of item.children) {
        if (pathMatches(child.href, pathname, child.exact)) {
          return { section: item.label, page: child.label };
        }
      }
    } else if (item.href && pathMatches(item.href, pathname, item.exact)) {
      return { section: '', page: item.label };
    }
  }
  if (pathname.startsWith('/employee/')) return { section: '', page: 'Employee Profile' };
  return { section: '', page: 'Dashboard' };
}

/** Role badge label shown in the header. */
export function roleLabel(role: NavRole | null | undefined): string {
  switch (role) {
    case 'team-leader':
      return 'Team Leader';
    case 'qa':
      return 'QA';
    case 'trainer':
      return 'Trainer';
    case 'assistant-manager':
      return 'Assistant Manager';
    case 'advisor':
      return 'Advisor';
    case 'viewer':
      return 'Viewer';
    default:
      return '';
  }
}
