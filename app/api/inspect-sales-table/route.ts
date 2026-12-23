import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { isReveSourceConfigured } from '@/lib/chat-source-sync';

export const dynamic = 'force-dynamic';

/**
 * TEMPORARY (2026-12-23): GET /api/inspect-sales-table — Team Leader only.
 * Inspect schema of inbound_sales_v3 on supabase.indiehive.xyz before
 * switching Sales source (Ismail asked to see columns first).
 * Returns column names + inferred types + row count + date range.
 * Sample values are MASKED (type/length only). Remove after inspection.
 */
function mask(v: unknown): { type: string; sample: string } {
  if (v === null || v === undefined) return { type: 'null', sample: '—' };
  if (typeof v === 'number') return { type: Number.isInteger(v) ? 'integer' : 'number', sample: String(v) };
  if (typeof v === 'boolean') return { type: 'boolean', sample: String(v) };
  if (typeof v === 'object') return { type: Array.isArray(v) ? 'array' : 'json', sample: `(${Array.isArray(v) ? v.length : Object.keys(v as object).length} items)` };
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return { type: s.length > 10 ? 'timestamp' : 'date', sample: s.slice(0, 19) };
  return { type: 'text', sample: `(text, ${s.length} chars)` };
}

export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user || user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Team Leader only.' }, { status: 403 });
  }
  if (!isReveSourceConfigured()) {
    return Response.json({ ok: false, error: 'REVE env not set on server.' }, { status: 503 });
  }
  const base = (process.env.REVE_SUPABASE_URL || '').replace(/\/$/, '');
  const headers = {
    apikey: process.env.REVE_SUPABASE_API_KEY || '',
    Authorization: `Bearer ${process.env.REVE_SUPABASE_JWT_TOKEN || ''}`,
  };
  try {
    // 1) OpenAPI definitions (column types/formats) if exposed.
    let openApiColumns: Record<string, { type?: string; format?: string }> | null = null;
    try {
      const spec = await fetch(`${base}/rest/v1/`, {
        headers: { ...headers, Accept: 'application/openapi+json' }, cache: 'no-store',
      });
      if (spec.ok) {
        const json = await spec.json();
        const def = json?.definitions?.inbound_sales_v3
          ?? json?.components?.schemas?.inbound_sales_v3;
        if (def?.properties) {
          openApiColumns = {};
          for (const [k, v] of Object.entries(def.properties as Record<string, { type?: string; format?: string }>)) {
            openApiColumns[k] = { type: v.type, format: v.format };
          }
        }
      }
    } catch { /* optional */ }

    // 2) One sample row (masked) + exact count.
    const res = await fetch(`${base}/rest/v1/inbound_sales_v3?select=*&limit=1`, {
      headers: { ...headers, Prefer: 'count=exact' }, cache: 'no-store',
    });
    if (!res.ok) {
      return Response.json({ ok: false, error: `Source API HTTP ${res.status}` }, { status: 502 });
    }
    const range = res.headers.get('content-range') || '';
    const total = range.includes('/') ? Number(range.split('/')[1]) : null;
    const rows = (await res.json()) as Record<string, unknown>[];
    const sample = rows[0] ?? {};
    const names = Object.keys(sample).length ? Object.keys(sample) : Object.keys(openApiColumns ?? {});
    const columns = names.map((name) => ({
      name,
      dbType: openApiColumns?.[name]?.format ?? openApiColumns?.[name]?.type ?? null,
      ...mask(sample[name]),
    }));

    // 3) Date range on first date-like column present.
    const dateCol = ['sale_date', 'created_at', 'date', 'order_date', 'transaction_date', 'updated_at']
      .find((c) => names.includes(c));
    let dateRange: { column: string; min: string | null; max: string | null } | null = null;
    if (dateCol) {
      const get = async (dir: string) => {
        const r = await fetch(
          `${base}/rest/v1/inbound_sales_v3?select=${dateCol}&order=${dateCol}.${dir}.nullslast&limit=1`,
          { headers, cache: 'no-store' });
        if (!r.ok) return null;
        const j = (await r.json()) as Record<string, unknown>[];
        return j[0]?.[dateCol] != null ? String(j[0][dateCol]).slice(0, 19) : null;
      };
      dateRange = { column: dateCol, min: await get('asc'), max: await get('desc') };
    }

    return Response.json({
      ok: true, table: 'inbound_sales_v3', totalRows: total,
      columnCount: columns.length, columns, dateRange,
      note: 'Temporary inspection endpoint — remove after use. Sample values masked.',
    });
  } catch (e) {
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : 'Inspection failed.' },
      { status: 500 });
  }
}
