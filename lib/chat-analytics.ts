// Chat Performance Analytics — server-side data layer.
// Aggregations run in Supabase RPCs (chat_overview / chat_filter_options)
// over public.chat_sessions (raw_data mirror, December 2026 onwards).
// KPI definitions: sessions = distinct source session ids; unique
// visitors = distinct visitor_contact; duration averages over non-null
// seconds (blank in sheet = null, never zero).

import { getSupabase } from '@/lib/supabase';

export interface ChatKpis {
  total_sessions: number;
  unique_visitors: number;
  user_messages: number;
  advisor_messages: number;
  avg_duration_sec: number | null;
  avg_wait_sec: number | null;
  avg_frt_sec: number | null;
  avg_irt_sec: number | null;
  total_duration_sec: number;
  active_channels: number;
  active_advisors: number;
}

export interface ChatDaily {
  date: string;
  sessions: number;
  unique_visitors: number;
  user_messages: number;
  advisor_messages: number;
  avg_duration_sec: number | null;
  avg_wait_sec: number | null;
  avg_frt_sec: number | null;
}

export interface ChatChannel {
  channel: string;
  sessions: number;
  unique_visitors: number;
  user_messages: number;
  advisor_messages: number;
  avg_duration_sec: number | null;
  avg_wait_sec: number | null;
  avg_frt_sec: number | null;
}

export interface ChatAgent {
  agent: string;
  sessions: number;
  unique_visitors: number;
  user_messages: number;
  advisor_messages: number;
  avg_duration_sec: number | null;
  avg_wait_sec: number | null;
  avg_frt_sec: number | null;
  avg_irt_sec: number | null;
  total_snooze_sec: number;
  total_duration_sec: number;
}

export interface ChatOverview {
  kpis: ChatKpis;
  daily: ChatDaily[];
  channels: ChatChannel[];
  departments: { department: string; sessions: number }[];
  hourly: { hour: number; sessions: number }[];
  agents: ChatAgent[];
}

export interface ChatFilterOptions {
  agents: string[];
  departments: string[];
  channels: string[];
  sub_channels: string[];
  min_date: string | null;
  max_date: string | null;
  last_synced_at: string | null;
  sync_status: string | null;
}

export interface ChatFilters {
  from: string;
  to: string;
  agent?: string | null;
  department?: string | null;
  channel?: string | null;
  subChannel?: string | null;
}

export async function getChatOverview(f: ChatFilters): Promise<ChatOverview> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('chat_overview', {
    p_from: f.from,
    p_to: f.to,
    p_agent: f.agent || null,
    p_department: f.department || null,
    p_channel: f.channel || null,
    p_sub_channel: f.subChannel || null,
  });
  if (error) throw new Error(error.message);
  return data as ChatOverview;
}

export async function getChatFilterOptions(): Promise<ChatFilterOptions> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('chat_filter_options');
  if (error) throw new Error(error.message);
  return data as ChatFilterOptions;
}

/** Previous equivalent period (same length, immediately before). */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const f = new Date(from + 'T00:00:00Z').getTime();
  const t = new Date(to + 'T00:00:00Z').getTime();
  const len = t - f;
  const prevTo = new Date(f - 86400000);
  const prevFrom = new Date(prevTo.getTime() - len);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(prevFrom), to: iso(prevTo) };
}
