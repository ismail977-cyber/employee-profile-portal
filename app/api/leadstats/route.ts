import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/leadstats — dashboard counts for Potential Lead Management. */
export async function GET() {
  const { status, json } = await callAppsScript({ action: 'leadstats' });
  return Response.json(json, { status });
}
