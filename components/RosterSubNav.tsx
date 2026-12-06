// Sub-navigation for the Team Roster section. Role-filtered links with
// the same pill style as the main Nav (active link highlighted).
// Viewers never see roster pages at all, so they get nothing here.
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

const ALL_LINKS = [
  { label: 'Monthly Team Roster', href: '/roster', roles: ['team-leader', 'qa', 'advisor'] },
  { label: 'My Individual Roster', href: '/roster/my', roles: ['team-leader', 'qa', 'advisor'] },
  { label: 'Submit Roster Swap Request', href: '/roster/swap/new', roles: ['advisor'] },
  { label: 'My Swap Requests', href: '/roster/swap/requests', roles: ['advisor'] },
  { label: 'Swap Approval Management', href: '/roster/swap/approvals', roles: ['team-leader', 'qa'] },
  { label: 'Swap History', href: '/roster/swap/history', roles: ['team-leader', 'qa', 'advisor'] },
] as const;

export default function RosterSubNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = session?.user?.role;
  if (!role || role === 'viewer') return null;

  const links = ALL_LINKS.filter((l) => (l.roles as readonly string[]).includes(role));
  if (links.length === 0) return null;

  return (
    <nav aria-label="Team Roster sections" className="mb-6 flex flex-wrap gap-1 text-sm">
      {links.map((link) => {
        // /roster matches exactly; every other link matches its own page
        // and anything below it.
        const active =
          link.href === '/roster' ? pathname === '/roster' : pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? 'page' : undefined}
            className={
              active
                ? 'rounded-full bg-brand-50 px-3 py-1.5 font-semibold text-brand-700'
                : 'rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
