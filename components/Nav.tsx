'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import NotificationBell from '@/components/NotificationBell';
import ThemeSwitcher from '@/components/ThemeSwitcher';

const items = [
  { label: 'Dashboard', href: '#', soon: true },
  { label: 'Employee Profile', href: '/', soon: false },
  { label: 'KPI Performance', href: '/kpi', soon: false },
  { label: 'Sales Performance', href: '#', soon: true },
  { label: 'Potential Lead Management', href: '/leads', soon: false },
  { label: 'Lead Analytics Performance', href: '/analytics', soon: false },
  { label: 'Activity Tracker', href: '/activity', soon: false },
  { label: 'Live Activity Dashboard', href: '/activity/live', soon: false },
  { label: 'Time Reconciliation', href: '/activity/reconciliation', soon: false },
  { label: 'Activity Reports', href: '/activity/reports', soon: false },
  { label: 'Activity Settings', href: '/activity/settings', soon: false },
  { label: 'Team Roster', href: '/roster', soon: false },
  { label: 'Settings', href: '#', soon: true },
];

export default function Nav() {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  // Viewers (@10minuteschool.com, analytics only) never see the
  // Potential Lead Management link — they have no access to leads — nor
  // the KPI Performance link, nor any Activity Tracker page, which they
  // cannot use either. Advisors
  // see everything except Activity Settings (Team Leader + QA only) and
  // Time Reconciliation (Team Leader only). QA sees everything except
  // Time Reconciliation (Team Leader only).
  const visibleItems = (() => {
    const role = session?.user?.role;
    if (role === 'viewer') {
      return items.filter(
        (item) =>
          item.href !== '/leads' &&
          item.href !== '/kpi' &&
          item.href !== '/activity' &&
          item.href !== '/activity/live' &&
          item.href !== '/activity/reconciliation' &&
          item.href !== '/activity/reports' &&
          item.href !== '/activity/settings' &&
          item.href !== '/roster',
      );
    }
    if (role === 'advisor') {
      return items.filter(
        (item) => item.href !== '/activity/settings' && item.href !== '/activity/reconciliation',
      );
    }
    if (role === 'qa') {
      return items.filter((item) => item.href !== '/activity/reconciliation');
    }
    return items;
  })();

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 sm:px-6">
        <Link href="/" className="text-lg font-bold text-slate-900">
          10 Minute School <span className="text-brand-600">· Employee Portal</span>
        </Link>
        <nav className="flex flex-wrap gap-1 text-sm">
          {visibleItems.map((item) => (
            <span key={item.label}>
              {item.soon ? (
                <span className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-full px-3 py-1.5 text-slate-400">
                  {item.label}
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Coming Soon
                  </span>
                </span>
              ) : (
                <Link
                  href={item.href}
                  aria-current={pathname === item.href ? 'page' : undefined}
                  className={
                    pathname === item.href
                      ? 'rounded-full bg-brand-50 px-3 py-1.5 font-semibold text-brand-700'
                      : 'rounded-full px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }
                >
                  {item.label}
                </Link>
              )}
            </span>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <ThemeSwitcher />
          <NotificationBell />
          {status === 'authenticated' && session?.user ? (
            <>
              <span className="hidden text-slate-600 sm:inline">
                {session.user.name || session.user.email}
                {session.user.role === 'team-leader' && (
                  <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                    Team Leader
                  </span>
                )}
                {session.user.role === 'viewer' && (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    Viewer
                  </span>
                )}
                {session.user.role === 'qa' && (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    QA
                  </span>
                )}
              </span>
              <button
                onClick={() => signOut({ callbackUrl: '/' })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Sign out
              </button>
            </>
          ) : (
            status !== 'loading' && (
              <Link
                href="/login"
                className="rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700"
              >
                Sign in
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
