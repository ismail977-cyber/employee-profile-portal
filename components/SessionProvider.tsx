'use client';

import type { Session } from 'next-auth';
import { SessionProvider, useSession } from 'next-auth/react';
import { setClientFetchCacheScope } from '@/lib/client-fetch-cache';

function SessionCacheScope() {
  const { data, status } = useSession();
  const scope =
    status === 'authenticated'
      ? `${data?.user?.email || ''}:${String(data?.user?.role || '')}`
      : '';
  setClientFetchCacheScope(scope);
  return null;
}

export default function AuthSessionProvider({
  children,
  session,
}: {
  children: React.ReactNode;
  session?: Session | null;
}) {
  setClientFetchCacheScope(
    session?.user?.email ? `${session.user.email}:${String(session.user.role || '')}` : '',
  );
  return (
    <SessionProvider session={session}>
      <SessionCacheScope />
      {children}
    </SessionProvider>
  );
}
