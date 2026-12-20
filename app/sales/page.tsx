'use client';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui';


import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import LeadConversionView from '@/components/LeadConversionView';
import TransactionSalesView from '@/components/TransactionSalesView';

// Sales Performance — two views behind one toggle (user decision
// 2026-12-07, Option B):
//   "Transaction Sales" (default) — actual sales transactions from the
//   Raw Sales sheet mirror (Supabase public.sales_transactions).
//   "Lead Conversion" — the original lead-funnel sales view, preserved
//   intact (components/LeadConversionView.tsx).
// The choice persists in localStorage ('sales-view').

const VIEW_KEY = 'sales-view';

type SalesView = 'transaction' | 'lead';

export default function SalesPage() {
  const { status: sessionStatus } = useSession();
  const router = useRouter();
  const [view, setView] = useState<SalesView>('transaction');

  useEffect(() => {
    if (sessionStatus === 'unauthenticated') router.replace('/login');
  }, [sessionStatus, router]);

  // Restore the persisted view choice after hydration.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === 'lead' || saved === 'transaction') setView(saved);
    } catch {
      // Private browsing — default view is fine.
    }
  }, []);

  function choose(v: SalesView) {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Ignore.
    }
  }

  if (sessionStatus !== 'authenticated') {
    return (
      <p className="mt-16 text-center text-sm text-slate-500">
        {sessionStatus === 'loading' ? 'Checking sign-in…' : 'Redirecting to sign-in…'}
      </p>
    );
  }

  return (
    <div>
      <Tabs value={view} onValueChange={(value) => choose(value as SalesView)}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">View</span>
          <TabsList aria-label="Sales view" className="flex flex-wrap items-center gap-2">
            <TabsTab value="transaction" className="rounded-lg px-3 py-1.5 text-sm font-medium data-[selected]:bg-brand-600 data-[selected]:text-white data-[selected]:shadow-sm">
              Transaction Sales
            </TabsTab>
            <TabsTab value="lead" className="rounded-lg px-3 py-1.5 text-sm font-medium data-[selected]:bg-brand-600 data-[selected]:text-white data-[selected]:shadow-sm">
              Lead Conversion
            </TabsTab>
          </TabsList>
          <span className="ml-auto hidden text-xs text-slate-400 sm:inline">
            {view === 'transaction'
              ? 'Actual transactions from the Raw Sales sheet'
              : 'Leads that converted into purchases (cohort-based)'}
          </span>
        </div>

        <TabsPanel value="transaction" className="mt-6">
          <TransactionSalesView />
        </TabsPanel>
        <TabsPanel value="lead" className="mt-6">
          <LeadConversionView />
        </TabsPanel>
      </Tabs>
    </div>
  );
}
