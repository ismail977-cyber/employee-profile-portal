export { default } from 'next-auth/middleware';

export const config = {
  matcher: ['/leads', '/analytics', '/activity', '/activity/live', '/activity/reconciliation', '/activity/reports', '/activity/settings', '/api/leads', '/api/leadstats', '/api/lead/:path*', '/api/advisor-stats', '/api/dashboard', '/api/submit-lead', '/api/activity/:path*'],
};
