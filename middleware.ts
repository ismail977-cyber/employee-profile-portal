export { default } from 'next-auth/middleware';

export const config = {
  matcher: ['/leads', '/analytics', '/api/leads', '/api/leadstats', '/api/lead/:path*', '/api/advisor-stats', '/api/dashboard', '/api/submit-lead'],
};
