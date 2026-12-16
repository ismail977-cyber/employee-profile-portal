'use client';

import TransactionSalesView from '@/components/TransactionSalesView';

// Advisor Wise Sales Performance — the existing transaction sales view
// with the advisor-wise table; advisor names open the individual
// dashboard (/sales/advisor). Full Team view stays at /sales.

export default function AdvisorWiseSalesPage() {
  return (
    <div>
      <h1 className="mb-4 text-xl font-bold text-slate-900">
        Advisor Wise Sales Performance
      </h1>
      <TransactionSalesView />
    </div>
  );
}
