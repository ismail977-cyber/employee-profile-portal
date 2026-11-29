import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/employees?page=&pageSize=&search=&designation=&status=&team=&sort=&refresh=1 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const params: Record<string, string> = { action: 'employees', pageSize: '50' };
  for (const key of ['page', 'pageSize', 'search', 'designation', 'status', 'team', 'sort', 'refresh']) {
    const v = searchParams.get(key);
    if (v) params[key] = v;
  }
  const { status, json } = await callAppsScript(params);
  return Response.json(json, { status });
}
