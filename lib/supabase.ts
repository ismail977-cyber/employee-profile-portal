/**
 * Server-side only Supabase client for the portal's lead reads.
 * Uses the service_role key (server-side only, never in frontend code)
 * because the leads tables have RLS enabled with no policies — only the
 * service_role key may read them. This file must never be imported by
 * client components. Frontend calls only /api/... routes.
 *
 * The Supabase URL + key come from Vercel env vars (SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY), set 2026-12-02 for Production + Preview.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (client) return client;
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export function isSupabaseConfigured(): boolean {
  return Boolean((process.env.SUPABASE_URL || '').trim() && (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim());
}
