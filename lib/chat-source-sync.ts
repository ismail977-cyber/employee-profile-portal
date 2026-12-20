/**
 * Chat source sync — revechat_chats_breakdown (self-hosted Supabase at
 * supabase.indiehive.xyz) -> public.chat_sessions.
 * Ismail 2026-12-20: Chat Performance no longer comes from the Google
 * Sheet; this table is the source. December 2026 onwards only.
 * Env (server .env, set by Arafat — never in code/chat):
 *   REVE_SUPABASE_URL, REVE_SUPABASE_API_KEY, REVE_SUPABASE_JWT_TOKEN
 * chat_message transcripts are NOT copied (privacy + size).
 */
import { getSupabase } from '@/lib/supabase';

const SELECT =
  'id,date,agent_name,visitor_name,department,channel_type,sub_channel,visitor_contact,' +
  'chat_request_time,chat_assigned_time,last_conversation_start_time,last_conversation_end_time,' +
  'last_chat_duration,chat_info_id,chat_count,chat_first_response_time,agent_message_count,' +
  'visitor_message_count,first_response_time,wait_time,initial_response_time,snooze_duration,' +
  'chat_tag_dtos,visitor_url,visitor_referral,updated_at';

let running = false;

function ts(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  // Source timestamps are Asia/Dhaka wall-clock without offset.
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(s) ? s : `${s}+06:00`;
}
function int(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function isReveSourceConfigured(): boolean {
  return Boolean(
    process.env.REVE_SUPABASE_URL &&
      process.env.REVE_SUPABASE_API_KEY &&
      process.env.REVE_SUPABASE_JWT_TOKEN,
  );
}

export async function syncChatFromReveTable(full = false): Promise<{
  ok: boolean; rows?: number; error?: string;
}> {
  if (running) return { ok: false, error: 'Sync already running.' };
  if (!isReveSourceConfigured()) return { ok: false, error: 'REVE source env not set on server.' };
  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: 'Portal Supabase not configured.' };
  running = true;
  const base = (process.env.REVE_SUPABASE_URL || '').replace(/\/$/, '');
  const headers = {
    apikey: process.env.REVE_SUPABASE_API_KEY || '',
    Authorization: `Bearer ${process.env.REVE_SUPABASE_JWT_TOKEN || ''}`,
  };
  try {
    let since = '';
    if (!full) {
      const { data } = await supabase
        .from('chat_sync_state').select('last_synced_at').eq('id', 1).maybeSingle();
      if (data?.last_synced_at) {
        since = new Date(new Date(data.last_synced_at).getTime() - 3600_000).toISOString();
      }
    }
    let offset = 0;
    let total = 0;
    for (;;) {
      const q = new URLSearchParams({
        select: SELECT,
        date: 'gte.2026-12-01',
        order: 'id.asc',
        limit: '1000',
        offset: String(offset),
      });
      if (since) q.set('updated_at', `gte.${since}`);
      const res = await fetch(`${base}/rest/v1/revechat_chats_breakdown?${q}`, {
        headers, cache: 'no-store',
      });
      if (!res.ok) throw new Error(`Source API HTTP ${res.status}`);
      const rows = (await res.json()) as Record<string, unknown>[];
      if (!rows.length) break;
      const mapped = rows.map((r) => ({
        source_session_id: r.id,
        session_date: String(r.date).slice(0, 10),
        session_datetime: ts(r.chat_request_time),
        agent_name: r.agent_name ?? null,
        visitor_name: r.visitor_name ?? null,
        department: r.department ?? null,
        channel_type: r.channel_type ?? null,
        sub_channel: r.sub_channel ?? null,
        visitor_contact: r.visitor_contact != null ? String(r.visitor_contact) : null,
        chat_request_time: ts(r.chat_request_time),
        chat_assigned_time: ts(r.chat_assigned_time),
        chat_request_hour: r.chat_request_time
          ? Number(String(r.chat_request_time).slice(11, 13)) : null,
        last_conversation_start_time: ts(r.last_conversation_start_time),
        last_conversation_end_time: ts(r.last_conversation_end_time),
        last_chat_duration_seconds: int(r.last_chat_duration),
        chat_info_id: int(r.chat_info_id),
        chat_count: int(r.chat_count),
        chat_first_response_seconds: int(r.chat_first_response_time),
        agent_message_count: int(r.agent_message_count),
        visitor_message_count: int(r.visitor_message_count),
        first_response_seconds: int(r.first_response_time),
        wait_seconds: int(r.wait_time),
        initial_response_seconds: int(r.initial_response_time),
        snooze_seconds: int(r.snooze_duration),
        chat_tag_raw: r.chat_tag_dtos ?? null,
        visitor_url: r.visitor_url ?? null,
        visitor_referral: r.visitor_referral ?? null,
        synced_at: new Date().toISOString(),
      }));
      const { error } = await supabase
        .from('chat_sessions')
        .upsert(mapped, { onConflict: 'source_session_id' });
      if (error) throw new Error(error.message);
      total += rows.length;
      offset += rows.length;
      if (rows.length < 1000) break;
    }
    await supabase.from('chat_sync_state').upsert({
      id: 1, last_synced_at: new Date().toISOString(), last_row_count: total,
      last_status: 'ok', last_error: null, updated_at: new Date().toISOString(),
    });
    await supabase.from('chat_sync_logs').insert({
      finished_at: new Date().toISOString(), mode: full ? 'full' : 'incremental',
      status: 'ok', rows_read: total, rows_synced: total,
    });
    return { ok: true, rows: total };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Sync failed.';
    await supabase.from('chat_sync_state').upsert({
      id: 1, last_status: 'error', last_error: msg, updated_at: new Date().toISOString(),
    });
    return { ok: false, error: msg };
  } finally {
    running = false;
  }
}

/** Fire-and-forget: sync if last success is older than 15 minutes. */
export async function maybeSyncChat(): Promise<void> {
  if (!isReveSourceConfigured() || running) return;
  const supabase = getSupabase();
  if (!supabase) return;
  const { data } = await supabase
    .from('chat_sync_state').select('last_synced_at').eq('id', 1).maybeSingle();
  const last = data?.last_synced_at ? new Date(data.last_synced_at).getTime() : 0;
  if (Date.now() - last > 15 * 60_000) {
    void syncChatFromReveTable(false);
  }
}
