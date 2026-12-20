// Compact top header for the main content area: hamburger (mobile),
// breadcrumb / current page title, theme switcher, notification bell,
// user chip (photo or initials, name, role) and sign in / sign out.
//
// The header follows the active portal theme (Light / Dark / Blue /
// Brand) via the remapped surface/text classes in globals.css. The
// sidebar intentionally stays dark navy in all themes.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import { ChevronRight, LogIn, LogOut, Menu } from 'lucide-react';
import NotificationBell from '@/components/NotificationBell';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { roleLabel, titleForPath } from '@/lib/nav';
import { initials } from '@/lib/types';

function UserAvatar({ name, imageUrl }: { name: string; imageUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!imageUrl || failed) {
    return (
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-xs font-semibold text-white"
      >
        {initials(name)}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src={imageUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-slate-200"
    />
  );
}

export default function AppHeader({ onMenuClick }: { onMenuClick: () => void }) {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const { section, page } = titleForPath(pathname);
  const displayName = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';
  const role = session?.user?.role;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <UiSdkButton variant="unstyled" size="unstyled"
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </UiSdkButton>

        {/* Breadcrumb / page title */}
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
            {section && (
              <>
                <span className="hidden truncate text-slate-500 sm:inline">{section}</span>
                <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-400 sm:inline" aria-hidden="true" />
              </>
            )}
            <span className="truncate font-semibold text-slate-900">{page}</span>
          </nav>
        </div>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <ThemeSwitcher />
          <NotificationBell />
          {status === 'authenticated' && session?.user ? (
            <>
              <span className="hidden items-center gap-2 md:flex">
                <UserAvatar name={displayName} imageUrl={session.user.image} />
                <span className="min-w-0 leading-tight">
                  <span className="block max-w-40 truncate text-sm font-semibold text-slate-900">
                    {displayName}
                  </span>
                  {role && (
                    <span className="mt-0.5 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                      {roleLabel(role)}
                    </span>
                  )}
                </span>
              </span>
              <UiSdkButton variant="unstyled" size="unstyled"
                type="button"
                onClick={() => signOut({ callbackUrl: '/' })}
                aria-label="Sign out"
                title="Sign out"
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </UiSdkButton>
            </>
          ) : (
            status !== 'loading' && (
              <Link
                href="/login"
                className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
