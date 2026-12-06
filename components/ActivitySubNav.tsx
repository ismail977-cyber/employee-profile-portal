// Sub-navigation for the Activity Tracker section. Role-filtered links
// with the same pill style as the main Nav (active link highlighted).
// Mirrors components/RosterSubNav.tsx. Viewers never see Activity
// Tracker pages at all, so they get nothing here.
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

const ALL_LINKS = [
  { label: 'My Activity', href: '/activity', roles: ['team-leader', 'qa', 'advisor'] },
  { label: 'Live Activity Dashboard', href: '/activity/live', roles: ['team-leader', 'qa', 'advisor'] },
  { label: 'Activity Reports', href: '/activity/reports', roles: ['team-leader', 'qa', 'advisor'] },
  { label: 'Time Reconciliation', href: '/activity/reconciliation', roles: ['team-leader'] },
  { label: 'Activity Settings', href: '/activity/settings', roles: ['team-leader', 'qa'] },
] as const;

export default function ActivitySubNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = session?.user?.role;
  if (!role || role === 'viewer') return null;

  const links = ALL_LINKS.filter((l) => (l.roles as readonly string[]).includes(role));
  if (links.length === 0) return null;

  return (
    <nav aria-label="Activity Tracker sections" className="mb-6 flex flex-wrap gap-1 text-sm">
      {links.map((link) => {
        // /activity matches exactly; every other link matches its own page
        // and anything below it.
        const active =
          link.href === '/activity' ? pathname === '/activity' : pathname === link.href || pathname.startsWith(`${link.href}/`);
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
