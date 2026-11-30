import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/leads?page=&pageSize=&search=&advisor=&status=&channel=&course=&callingStatus=&overdue=1&due=1&sort=newest|oldest */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const params: Record<string, string> = { action: 'leads', pageSize: '50' };
  for (const key of ['page', 'pageSize', 'search', 'advisor', 'status', 'channel', 'course', 'callingStatus', 'overdue', 'due', 'sort']) {
    const v = searchParams.get(key);
    if (v) params[key] = v;
  }
  const { status, json } = await callAppsScript(params);
  return Response.json(json, { status });
}
