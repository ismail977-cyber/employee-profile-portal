'use client';
import { Button as UiSdkButton } from '@/components/ui/button';


import { useEffect } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

function LoginForm() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const error = searchParams.get('error');

  useEffect(() => {
    // Viewers (@10minuteschool.com, analytics only) land on /analytics;
    // Team Leader and advisors land on /leads.
    if (status === 'authenticated') router.replace(session?.user?.role === 'viewer' ? '/analytics' : '/leads');
  }, [status, session, router]);

  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-2xl font-bold text-slate-900">Potential Lead Management</h1>
      <p className="mt-2 text-sm text-slate-500">
        Sign in with Google to continue. Anyone with a @10minuteschool.com account can view Lead
        Analytics Performance.
      </p>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error === 'AccessDenied'
            ? 'This Google account is not authorized. Please sign in with your @10minuteschool.com account, or an authorized advisor, QA, trainer, or assistant manager account.'
            : 'Sign-in failed. Please try again.'}
        </div>
      )}

      <UiSdkButton variant="unstyled" size="unstyled"
        onClick={() => signIn('google', { callbackUrl: '/leads' })}
        disabled={status === 'loading'}
        className="mt-6 w-full rounded-lg bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {status === 'loading' ? 'Checking…' : 'Sign in with Google'}
      </UiSdkButton>

      {session && (
        <p className="mt-4 text-sm text-slate-500">Signed in as {session.user?.email} — redirecting…</p>
      )}

      <p className="mt-6 text-xs text-slate-400">
        Lead management is limited to authorized Customer Experience Digital Team accounts. Anyone with a
        @10minuteschool.com account can view Lead Analytics Performance.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
