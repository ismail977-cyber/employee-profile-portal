export { default } from 'next-auth/middleware';

export const config = {
  matcher: ['/leads', '/leads/trash', '/kpi', '/kpi/overview', '/analytics', '/sales', '/activity', '/activity/live', '/activity/reconciliation', '/activity/reports', '/activity/settings', '/api/leads', '/api/leads/trash/:path*', '/api/kpi', '/api/performance-overview', '/api/performance-sync', '/api/leadstats', '/api/lead/:path*', '/api/advisor-stats', '/api/dashboard', '/api/sales-dashboard', '/api/sales-sync', '/api/submit-lead', '/api/activity/:path*', '/settings/roles', '/api/roles'],
};
