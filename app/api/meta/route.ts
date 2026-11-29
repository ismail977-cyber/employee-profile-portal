import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/meta */
export async function GET() {
  const { status, json } = await callAppsScript({ action: 'meta' });
  return Response.json(json, { status });
}
