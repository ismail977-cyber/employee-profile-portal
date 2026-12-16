'use client';

import IndividualSalesDashboard from '@/components/IndividualSalesDashboard';

// My Sales Report — the signed-in advisor's own sales only. No advisor
// selector; identity comes from the authenticated session and the API
// enforces own-email-only server-side.

export default function MySalesReportPage() {
  return (
    <div className="mx-auto max-w-7xl p-4">
      <IndividualSalesDashboard email="" titleName="My Sales Report" />
    </div>
  );
}
