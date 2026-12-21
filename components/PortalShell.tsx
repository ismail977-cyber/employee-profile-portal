// Portal shell: owns the sidebar state (collapsed, persisted in
// localStorage; mobile drawer open/closed with body scroll lock) and
// composes Sidebar + AppHeader + the page content. The content column
// shifts right with the sidebar width on desktop and transitions
// smoothly. The sign-in page (/login) renders without the sidebar —
// standard SaaS behaviour for an auth screen.
'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import AppHeader from '@/components/AppHeader';
import PerformanceAlertBanner from '@/components/PerformanceAlertBanner';
import ActivityBar from '@/components/ActivityBar';

const COLLAPSED_KEY = 'portal-sidebar-collapsed';

export default function PortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Restore the persisted collapsed choice after hydration (server
  // renders expanded, so there is no hydration mismatch).
  useEffect(() => {
    try {
      if (localStorage.getItem(COLLAPSED_KEY) === '1') setCollapsed(true);
    } catch {
      // Private browsing — expanded is the safe default.
    }
  }, []);

  // Persist the choice.
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      // Ignore.
    }
  }, [collapsed]);

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  // Close the mobile drawer on navigation.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Sign-in page: no sidebar, just the centred content.
  if (pathname === '/login') {
    return (
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {children}
        <footer className="pb-8 pt-10 text-center text-xs text-slate-400">
          Employee Profile · Customer Experience Digital Team · 10 Minute School
        </footer>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div
        className={`flex min-h-screen flex-col transition-[margin] duration-300 ease-in-out ${
          collapsed ? 'lg:ml-16' : 'lg:ml-64'
        }`}
      >
        <AppHeader onMenuClick={() => setMobileOpen(true)} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6"><ActivityBar /><PerformanceAlertBanner />{children}</main>
        <footer className="px-4 pb-8 pt-2 text-center text-xs text-slate-400 sm:px-6">
          Employee Profile · Customer Experience Digital Team · 10 Minute School
        </footer>
      </div>
    </div>
  );
}
