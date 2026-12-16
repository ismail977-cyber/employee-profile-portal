'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import IndividualSalesDashboard from '@/components/IndividualSalesDashboard';

// Individual Advisor Sales Performance — opened by clicking an advisor
// name in Advisor-wise Sales Performance. Authorization is enforced
// server-side in /api/sales-individual (advisor = own email only).

function AdvisorSalesInner() {
  const params = useSearchParams();
  const email = params.get('email') || '';
  const name = params.get('name') || undefined;
  return (
    <div className="mx-auto max-w-7xl p-4">
      <Link href="/sales"
        className="mb-3 inline-block text-sm font-medium text-brand-700 hover:underline">
        ← Back to Advisor Wise Sales Performance
      </Link>
      <IndividualSalesDashboard email={email} titleName={name} />
    </div>
  );
}

export default function AdvisorSalesPage() {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-slate-500">Loading…</p>}>
      <AdvisorSalesInner />
    </Suspense>
  );
}
