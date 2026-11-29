import { callAppsScript, isConfigured } from '@/lib/appscript';

export const dynamic = 'force-dynamic';

/** GET /api/health — local health check; does not expose the API key. */
export async function GET() {
  if (!isConfigured()) {
    return Response.json({ ok: false, configured: false, error: 'API_BASE_URL / API_KEY not set.' }, { status: 503 });
  }
  const { status, json } = await callAppsScript({ action: 'health' });
  return Response.json({ ...(json as Record<string, unknown>), configured: true }, { status });
}
