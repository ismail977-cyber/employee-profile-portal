import { callAppsScript } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/employees/TE225?refresh=1 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const { searchParams } = new URL(request.url);
  const p: Record<string, string> = { action: 'employee', id: params.id };
  const refresh = searchParams.get('refresh');
  if (refresh) p.refresh = refresh;
  const { status, json } = await callAppsScript(p);
  return Response.json(json, { status });
}
