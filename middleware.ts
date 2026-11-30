export { default } from 'next-auth/middleware';

export const config = {
  matcher: ['/leads', '/api/leads', '/api/leadstats', '/api/lead/:path*'],
};
