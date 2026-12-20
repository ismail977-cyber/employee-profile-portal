// Settings hub — the portal has no global settings page yet, only
// /activity/settings (under Activity Tracker). This hub links only to
// settings that really exist: appearance (theme), account, and Activity
// Settings for the roles that may manage it. No fake controls, no
// placeholder toggles.
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { Activity, CalendarDays, LogOut, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react';
import ThemeSwitcher from '@/components/ThemeSwitcher';
import { roleLabel } from '@/lib/nav';
import { isReviewerRole } from '@/lib/roles';

export default function SettingsPage() {
  const { data: session, status } = useSession();
  const role = session?.user?.role;
  const canManageActivity = role === 'team-leader' || isReviewerRole(role);
  const name = session?.user?.advisorName || session?.user?.name || session?.user?.email || '';

  if (status === 'loading') {
    return <p className="text-sm text-slate-500">Loading settings…</p>;
  }

  if (!session?.user) {
    return (
      <div className="max-w-2xl">
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="mt-2 text-sm text-slate-600">
          Sign in to manage your appearance and account settings.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Appearance, account and the settings you are allowed to manage.
        </p>
      </div>

      {/* Appearance */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Appearance</h2>
        <p className="mt-1 text-sm text-slate-500">
          Choose the portal theme. Your choice is saved on this device.
        </p>
        <div className="mt-4">
          <ThemeSwitcher />
        </div>
      </section>

      {/* Account */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Account</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex gap-3">
            <dt className="w-28 shrink-0 font-medium text-slate-500">Name</dt>
            <dd className="text-slate-900">{name}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-28 shrink-0 font-medium text-slate-500">Email</dt>
            <dd className="break-all text-slate-900">{session.user.email}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-28 shrink-0 font-medium text-slate-500">Role</dt>
            <dd className="text-slate-900">{role ? roleLabel(role) : '—'}</dd>
          </div>
          {session.user.employeeId && (
            <div className="flex gap-3">
              <dt className="w-28 shrink-0 font-medium text-slate-500">Employee ID</dt>
              <dd className="text-slate-900">{session.user.employeeId}</dd>
            </div>
          )}
        </dl>
        <UiSdkButton variant="unstyled" size="unstyled"
          type="button"
          onClick={() => signOut({ callbackUrl: '/' })}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </UiSdkButton>
      </section>

      {/* Manage */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Manage</h2>
        <div className="mt-3 space-y-2">
          {role === 'team-leader' && (
            <Link
              href="/settings/roles"
              className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              Role Management
              <span className="ml-auto text-xs text-slate-500">Admin, Advisor, QA…</span>
            </Link>
          )}
          {canManageActivity ? (
            <Link
              href="/activity/settings"
              className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              Activity Settings
              <span className="ml-auto text-xs text-slate-500">Categories &amp; budgets</span>
            </Link>
          ) : (
            <p className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-500">
              Activity Settings is available to the Team Leader and reviewers only.
            </p>
          )}
          <Link
            href="/activity"
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
          >
            <Activity className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            My Activity
            <span className="ml-auto text-xs text-slate-500">Timer &amp; history</span>
          </Link>
          <Link
            href="/roster/my"
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            My Individual Roster
            <span className="ml-auto text-xs text-slate-500">Monthly shifts</span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
          >
            <UserRound className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            Employee Directory
            <span className="ml-auto text-xs text-slate-500">All team members</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
