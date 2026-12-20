// Welcome Page — the portal's public entry point.
//
// Rendered at `/` for signed-out visitors (see app/page.tsx). It is a
// standalone full-screen landing page — deliberately NOT inside the
// portal shell (no sidebar, no header): the shell only renders for
// signed-in users (see app/layout.tsx). It shows NO employee data at
// all — no names, photos, contact details, counts, or lists — only the
// 10 Minute School brand, a short line about the portal, and the
// Google sign-in button. After sign-in the user returns to `/`
// (or to the ?callbackUrl= deep link they came from, e.g. an
// /employee/[id] link).
'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { Suspense, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';

function GoogleMark() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.57.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.98 11.98 0 0 0 12 0 11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

function WelcomeContent() {
  const searchParams = useSearchParams();
  const [signingIn, setSigningIn] = useState(false);
  const error = searchParams.get('error');
  // Only same-site deep links are honoured — anything else falls back
  // to the directory, so a crafted ?callbackUrl= can never send a
  // signed-in user to an external site.
  const rawCallback = searchParams.get('callbackUrl') || '';
  const callbackUrl = rawCallback.startsWith('/') ? rawCallback : '/';

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-white">
      <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
        <div className="w-full max-w-lg text-center">
          <img
            src="/10ms-logo.png"
            alt="10 Minute School"
            className="mx-auto h-16 w-16"
          />
          <p className="mt-6 text-sm font-semibold uppercase tracking-[0.2em] text-slate-400">
            10 Minute School
          </p>
          <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">
            Digital Team Employee Portal
          </h1>
          <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-slate-300">
            The internal portal for the Customer Experience Digital Team —
            employee directory, performance, leads, roster and activity,
            in one place. Sign in with your Google account to continue.
          </p>

          {error && (
            <div
              role="alert"
              className="mx-auto mt-6 max-w-md rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
            >
              {error === 'AccessDenied'
                ? 'This Google account is not authorized. Please sign in with your @10minuteschool.com account, or an authorized advisor, QA, trainer, or assistant manager account.'
                : 'Sign-in failed. Please try again.'}
            </div>
          )}

          <UiSdkButton variant="unstyled" size="unstyled"
            onClick={() => {
              setSigningIn(true);
              signIn('google', { callbackUrl });
            }}
            disabled={signingIn}
            className="mx-auto mt-8 flex items-center justify-center gap-3 rounded-lg bg-white px-6 py-3.5 text-sm font-semibold text-slate-900 shadow-lg transition hover:bg-slate-100 disabled:opacity-60"
          >
            <GoogleMark />
            {signingIn ? 'Signing in…' : 'Sign in with Google'}
          </UiSdkButton>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-2">
            {['Employee Directory', 'KPI Performance', 'Lead Management', 'Team Roster', 'Activity Tracker'].map(
              (item) => (
                <span
                  key={item}
                  className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300"
                >
                  {item}
                </span>
              ),
            )}
          </div>

          <p className="mt-10 text-xs leading-relaxed text-slate-500">
            For authorized Customer Experience Digital Team accounts only.
            Advisors sign in with their personal Gmail; @10minuteschool.com
            accounts can view Lead Analytics Performance.
          </p>
        </div>
      </div>
      <footer className="pb-8 text-center text-xs text-slate-500">
        Employee Profile · Customer Experience Digital Team · 10 Minute School
      </footer>
    </div>
  );
}

export default function WelcomePage() {
  return (
    <Suspense>
      <WelcomeContent />
    </Suspense>
  );
}
