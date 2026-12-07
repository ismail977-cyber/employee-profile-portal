// Roster Swap — SERVER ONLY data layer.
// All functions take the service_role Supabase client and the caller's
// VERIFIED identity (from lib/activity-auth.ts — never from the request
// body). This file must never be imported by a client component.
//
// Tables (migration 002, public.roster_swap_requests /
// public.roster_swap_audit_logs) have RLS enabled with no policies —
// only the service_role key may read/write them.
//
// Spelling note: the sheet value is "Regine".

import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { callAppsScript } from '@/lib/appscript';
import { notifySwapEvent } from '@/lib/notifications';
import { getRosterMonth, isValidDateStr } from '@/lib/roster';
import { ActivityError } from '@/lib/activity';
import { ActivityAuthError } from '@/lib/activity-auth';
import { isReviewerRole } from '@/lib/roles';
import { dhakaDayBounds, dhakaTodayIso, type RosterMonthResponse } from '@/lib/activity-format';
import type { PortalUser } from '@/lib/leads-supabase';
import {
  SWAP_STATUSES,
  type SwapAuditEntry,
  type SwapRequest,
  type SwapStats,
  type SwapStatus,
} from '@/lib/swap';

/** The statuses that block a second swap for the same advisor + date. */
const CONFLICT_STATUSES: SwapStatus[] = [
  'pending_partner',
  'pending_tl',
  'approved',
  'processing',
  'completed',
];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "December 2026" for a yyyy-MM-dd date (used in roster error messages). */
export function monthYearLabel(effectiveDate: string): string {
  const year = +effectiveDate.slice(0, 4);
  const month = +effectiveDate.slice(5, 7);
  return `${MONTH_NAMES[month - 1] || ''} ${year}`.trim();
}

/** "SWAP-20261206" prefix for today's Asia/Dhaka date. */
function requestCodePrefixToday(): string {
  return `SWAP-${dhakaTodayIso().replace(/-/g, '')}`;
}

// ---------------------------------------------------------------------------
// Row mapping (snake_case Supabase row -> camelCase SwapRequest)
// ---------------------------------------------------------------------------

interface SwapRow {
  id: string;
  request_code: string;
  requester_i_help_id: string;
  requester_name: string;
  requester_designation: string;
  partner_i_help_id: string;
  partner_name: string;
  partner_designation: string;
  effective_date: string;
  requester_current_raw: string;
  requester_current_label: string;
  requester_current_status: string;
  partner_current_raw: string;
  partner_current_label: string;
  partner_current_status: string;
  requester_proposed_raw: string;
  partner_proposed_raw: string;
  reason: string;
  remarks: string;
  status: string;
  partner_decision: string | null;
  partner_decision_at: string | null;
  partner_remarks: string;
  tl_decision: string | null;
  tl_decided_by: string | null;
  tl_decided_at: string | null;
  tl_remarks: string;
  sync_status: string;
  sync_attempts: number;
  sync_error: string | null;
  sync_completed_at: string | null;
  created_by_email: string;
  requester_email: string | null;
  partner_email: string | null;
  created_at: string;
  updated_at: string;
}

export function toSwapRequest(row: SwapRow): SwapRequest {
  return {
    id: row.id,
    requestCode: row.request_code,
    requesterIHelpId: row.requester_i_help_id,
    requesterName: row.requester_name,
    requesterDesignation: row.requester_designation,
    partnerIHelpId: row.partner_i_help_id,
    partnerName: row.partner_name,
    partnerDesignation: row.partner_designation,
    effectiveDate: String(row.effective_date || '').slice(0, 10),
    requesterCurrentRaw: row.requester_current_raw ?? '',
    requesterCurrentLabel: row.requester_current_label ?? '',
    requesterCurrentStatus: row.requester_current_status ?? '',
    partnerCurrentRaw: row.partner_current_raw ?? '',
    partnerCurrentLabel: row.partner_current_label ?? '',
    partnerCurrentStatus: row.partner_current_status ?? '',
    requesterProposedRaw: row.requester_proposed_raw ?? '',
    partnerProposedRaw: row.partner_proposed_raw ?? '',
    reason: row.reason ?? '',
    remarks: row.remarks ?? '',
    status: row.status as SwapStatus,
    partnerDecision: (row.partner_decision as SwapRequest['partnerDecision']) ?? null,
    partnerDecisionAt: row.partner_decision_at,
    partnerRemarks: row.partner_remarks ?? '',
    tlDecision: (row.tl_decision as SwapRequest['tlDecision']) ?? null,
    tlDecidedBy: row.tl_decided_by,
    tlDecidedAt: row.tl_decided_at,
    tlRemarks: row.tl_remarks ?? '',
    syncStatus: (row.sync_status as SwapRequest['syncStatus']) || 'pending',
    syncAttempts: row.sync_attempts ?? 0,
    syncError: row.sync_error,
    syncCompletedAt: row.sync_completed_at,
    createdByEmail: row.created_by_email ?? '',
    requesterEmail: row.requester_email ?? '',
    partnerEmail: row.partner_email ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface AuditRow {
  id: string;
  actor_email: string;
  actor_role: string;
  event: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

function toAuditEntry(row: AuditRow): SwapAuditEntry {
  return {
    id: row.id,
    actorEmail: row.actor_email ?? '',
    actorRole: row.actor_role ?? '',
    event: row.event ?? '',
    details: row.details ?? null,
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------------
// Auth helper for mutations
// ---------------------------------------------------------------------------

/** Reviewer accounts (QA, trainers, Assistant Manager) are read-only:
 *  every swap mutation 403s for reviewers. */
export function assertSwapWritable(user: PortalUser): void {
  if (isReviewerRole(user.role)) {
    throw new ActivityAuthError(403, 'Reviewer accounts are read-only.');
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getSwapRequest(
  supabase: SupabaseClient,
  id: string,
): Promise<SwapRequest | null> {
  const { data, error } = await supabase
    .from('roster_swap_requests')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return toSwapRequest(data as unknown as SwapRow);
}

export async function getSwapAudit(
  supabase: SupabaseClient,
  requestId: string,
): Promise<SwapAuditEntry[]> {
  const { data, error } = await supabase
    .from('roster_swap_audit_logs')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as AuditRow[]).map(toAuditEntry);
}

export async function listSwapRequests(
  supabase: SupabaseClient,
  opts: { user: PortalUser; status?: string; from?: string; to?: string; q?: string },
): Promise<SwapRequest[]> {
  const { user } = opts;
  // Advisors without a roster I-help ID can never be a party to a swap.
  if (user.role === 'advisor' && !user.iHelpId) return [];
  let query = supabase.from('roster_swap_requests').select('*');
  if (user.role === 'advisor') {
    const id = user.iHelpId;
    query = query.or(`requester_i_help_id.eq.${id},partner_i_help_id.eq.${id}`);
  }
  if (opts.status) {
    if (!SWAP_STATUSES.includes(opts.status as SwapStatus)) {
      throw new ActivityError(400, `Invalid status: ${opts.status}.`);
    }
    query = query.eq('status', opts.status);
  }
  if (opts.from) query = query.gte('effective_date', opts.from);
  if (opts.to) query = query.lte('effective_date', opts.to);
  const q = String(opts.q || '').trim();
  if (q) {
    const clean = q.replace(/[%_\\]/g, '');
    query = query.or(`requester_name.ilike.%${clean}%,partner_name.ilike.%${clean}%`);
  }
  const { data, error } = await query.order('created_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as SwapRow[]).map(toSwapRequest);
}

export async function getSwapStats(supabase: SupabaseClient): Promise<SwapStats> {
  const statuses: SwapStatus[] = [
    'pending_partner',
    'pending_tl',
    'approved',
    'rejected',
    'completed',
    'sync_failed',
  ];
  const counts = await Promise.all(
    statuses.map(async (status) => {
      const { count, error } = await supabase
        .from('roster_swap_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', status);
      if (error) throw new Error(error.message);
      return count ?? 0;
    }),
  );
  const { count: total, error: totalError } = await supabase
    .from('roster_swap_requests')
    .select('id', { count: 'exact', head: true });
  if (totalError) throw new Error(totalError.message);
  return {
    total: total ?? 0,
    pendingPartner: counts[0],
    pendingTl: counts[1],
    approved: counts[2],
    rejected: counts[3],
    completed: counts[4],
    syncFailed: counts[5],
  };
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Best-effort audit insert — an audit failure must never fail the action,
 *  but it must not disappear silently either (same pattern as lib/activity). */
export async function insertSwapAudit(
  supabase: SupabaseClient,
  requestId: string,
  actorEmail: string,
  actorRole: string,
  event: string,
  details: Record<string, unknown>,
): Promise<void> {
  try {
    const { error } = await supabase.from('roster_swap_audit_logs').insert({
      request_id: requestId,
      actor_email: actorEmail,
      actor_role: actorRole,
      event,
      details,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error('roster swap audit log failed', err);
  }
}

export async function updateSwapRequest(
  supabase: SupabaseClient,
  id: string,
  patch: Record<string, unknown>,
): Promise<SwapRequest> {
  const { data, error } = await supabase
    .from('roster_swap_requests')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return toSwapRequest(data as unknown as SwapRow);
}

export interface CreateSwapInsert {
  requester_i_help_id: string;
  requester_name: string;
  requester_designation: string;
  partner_i_help_id: string;
  partner_name: string;
  partner_designation: string;
  effective_date: string;
  requester_current_raw: string;
  requester_current_label: string;
  requester_current_status: string;
  partner_current_raw: string;
  partner_current_label: string;
  partner_current_status: string;
  requester_proposed_raw: string;
  partner_proposed_raw: string;
  reason: string;
  remarks: string;
  status: SwapStatus;
  sync_status: 'pending';
  created_by_email: string;
  requester_email?: string;
  partner_email?: string;
}

/** 'SWAP-YYYYMMDD-XXXX' — YYYYMMDD is today (Asia/Dhaka); XXXX is the
 *  zero-padded count of requests created today + 1. */
export async function generateRequestCode(supabase: SupabaseClient): Promise<string> {
  const today = dhakaTodayIso();
  const bounds = dhakaDayBounds(today);
  const { count, error } = await supabase
    .from('roster_swap_requests')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', bounds.from)
    .lt('created_at', bounds.to);
  if (error) throw new Error(error.message);
  return `${requestCodePrefixToday()}-${String((count ?? 0) + 1).padStart(4, '0')}`;
}

/** Insert a swap request. If the generated request code collides with the
 *  unique constraint (two requests created at the same moment), retry
 *  ONCE with a random 4-digit suffix. */
export async function createSwapRequest(
  supabase: SupabaseClient,
  insert: CreateSwapInsert,
): Promise<SwapRequest> {
  const code = await generateRequestCode(supabase);
  const { data, error } = await supabase
    .from('roster_swap_requests')
    .insert({ ...insert, request_code: code })
    .select('*')
    .single();
  if (!error) return toSwapRequest(data as unknown as SwapRow);
  if ((error as { code?: string }).code === '23505') {
    const retryCode = `${requestCodePrefixToday()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
    const retry = await supabase
      .from('roster_swap_requests')
      .insert({ ...insert, request_code: retryCode })
      .select('*')
      .single();
    if (retry.error) throw new Error(retry.error.message);
    return toSwapRequest(retry.data as unknown as SwapRow);
  }
  throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Shared validation (create + submit)
// ---------------------------------------------------------------------------

export interface SwapCurrentShift {
  iHelpId: string;
  name: string;
  designation: string;
  raw: string;
  label: string;
  status: 'on-shift' | 'off';
}

export interface ValidatedSwap {
  requester: SwapCurrentShift;
  partner: SwapCurrentShift;
  /** Proposed shifts, normalized to a known grid label (or 'OFF'). */
  requesterProposedRaw: string;
  partnerProposedRaw: string;
}

/** Collapse whitespace so '14:00 - 23:00' and '14:00-23:00' compare equal. */
function normShift_(s: string): string {
  return String(s || '').trim().replace(/\s+/g, '');
}

/** Load the month grid for a date. Throws ActivityError(400) when the
 *  month has no roster, (503) when the roster cannot be reached. */
export async function loadSwapGrid(effectiveDate: string): Promise<RosterMonthResponse> {
  const year = +effectiveDate.slice(0, 4);
  const month = +effectiveDate.slice(5, 7);
  let grid: RosterMonthResponse;
  try {
    grid = await getRosterMonth(year, month);
  } catch (e) {
    throw new ActivityError(503, String((e as Error)?.message || e));
  }
  if (!grid.title || !grid.advisors || grid.advisors.length === 0) {
    throw new ActivityError(400, `No roster found for ${monthYearLabel(effectiveDate)}.`);
  }
  return grid;
}

function currentShift_(
  grid: RosterMonthResponse,
  iHelpId: string,
  effectiveDate: string,
): SwapCurrentShift {
  const monthYear = monthYearLabel(effectiveDate);
  const advisor = grid.advisors.find((a) => a.iHelpId === iHelpId);
  if (!advisor) {
    throw new ActivityError(400, `Advisor with I-help ID ${iHelpId} is not in the ${monthYear} roster.`);
  }
  const dateIndex = grid.dates.findIndex((d) => d.date === effectiveDate);
  if (dateIndex < 0) {
    throw new ActivityError(400, `No roster entry for ${effectiveDate} in the ${monthYear} roster.`);
  }
  const cell = advisor.cells[dateIndex];
  if (!cell || !cell.raw || cell.status === 'no-roster') {
    throw new ActivityError(400, `${advisor.name} has no roster entry on ${effectiveDate}.`);
  }
  if (cell.status === 'regine') {
    throw new ActivityError(
      400,
      `${advisor.name} is on Regine on ${effectiveDate} — swaps are not allowed for Regine days.`,
    );
  }
  if (cell.status !== 'on-shift' && cell.status !== 'off') {
    throw new ActivityError(400, `${advisor.name} has no roster entry on ${effectiveDate}.`);
  }
  return {
    iHelpId,
    name: advisor.name,
    designation: advisor.designation || '',
    raw: cell.raw,
    label: cell.status === 'off' ? 'OFF' : cell.label,
    status: cell.status,
  };
}

/** Shared create-time validation, used by POST create and POST submit.
 *  Loads nothing itself — the caller passes the month grid. Returns both
 *  advisors' CURRENT shifts (exactly as fetched from the grid) plus the
 *  normalized proposed shifts, or throws ActivityError(400) with a plain
 *  message naming who/what is wrong. */
export async function validateSwapRequest(
  supabase: SupabaseClient,
  grid: RosterMonthResponse,
  requesterIHelpId: string,
  partnerIHelpId: string,
  effectiveDate: string,
  requesterProposedRaw: string,
  partnerProposedRaw: string,
  excludeRequestId?: string,
): Promise<ValidatedSwap> {
  if (!isValidDateStr(effectiveDate)) {
    throw new ActivityError(400, 'Invalid effective date: use yyyy-MM-dd.');
  }
  if (!partnerIHelpId || typeof partnerIHelpId !== 'string') {
    throw new ActivityError(400, 'Choose a swap partner first.');
  }
  if (requesterIHelpId === partnerIHelpId) {
    throw new ActivityError(400, 'You cannot swap shifts with yourself.');
  }
  const requester = currentShift_(grid, requesterIHelpId, effectiveDate);
  const partner = currentShift_(grid, partnerIHelpId, effectiveDate);

  // Known shift labels: every distinct on-shift label in this month's
  // grid, plus each on-shift cell's raw form (e.g. '14:00 - 23:00').
  const known = new Map<string, string>(); // normalized -> canonical label
  for (const advisor of grid.advisors) {
    for (const cell of advisor.cells) {
      if (cell.status !== 'on-shift') continue;
      if (cell.label) known.set(normShift_(cell.label), cell.label);
      if (cell.raw) known.set(normShift_(cell.raw), cell.label || cell.raw);
    }
  }
  const normalizeProposed = (proposed: string, whoName: string): string => {
    const trimmed = String(proposed || '').trim();
    if (!trimmed) throw new ActivityError(400, `A proposed shift is required for ${whoName}.`);
    if (normShift_(trimmed).toUpperCase() === 'REGINE') {
      throw new ActivityError(400, 'Regine cannot be proposed as a swap shift.');
    }
    if (normShift_(trimmed).toUpperCase() === 'OFF') return 'OFF';
    const canonical = known.get(normShift_(trimmed));
    if (!canonical) {
      throw new ActivityError(
        400,
        `"${trimmed}" is not a known shift in the ${monthYearLabel(effectiveDate)} roster.`,
      );
    }
    return canonical;
  };
  const requesterProposed = normalizeProposed(requesterProposedRaw, requester.name);
  const partnerProposed = normalizeProposed(partnerProposedRaw, partner.name);

  // At least one proposed shift must differ from that person's current raw.
  if (
    normShift_(requesterProposed) === normShift_(requester.raw) &&
    normShift_(partnerProposed) === normShift_(partner.raw)
  ) {
    throw new ActivityError(400, 'Nothing would change — the proposed shifts are the same as the current shifts.');
  }

  // Conflict: any live request for the same date involving either advisor
  // in either role. The caller's own request is excluded on re-submit.
  let conflictQuery = supabase
    .from('roster_swap_requests')
    .select('id')
    .eq('effective_date', effectiveDate)
    .in('status', CONFLICT_STATUSES)
    .or(
      `requester_i_help_id.eq.${requesterIHelpId},partner_i_help_id.eq.${requesterIHelpId},` +
        `requester_i_help_id.eq.${partnerIHelpId},partner_i_help_id.eq.${partnerIHelpId}`,
    );
  if (excludeRequestId) conflictQuery = conflictQuery.neq('id', excludeRequestId);
  const { data: conflicts, error: conflictError } = await conflictQuery.limit(1);
  if (conflictError) throw new Error(conflictError.message);
  if (conflicts && conflicts.length > 0) {
    throw new ActivityError(
      400,
      'A conflicting swap request already exists for one of these advisors on this date.',
    );
  }

  return { requester, partner, requesterProposedRaw: requesterProposed, partnerProposedRaw: partnerProposed };
}

// ---------------------------------------------------------------------------
// Shared sheet sync (decide-approved + retry-sync)
// ---------------------------------------------------------------------------

interface ApplySwapResponse {
  ok?: boolean;
  error?: string;
  code?: string;
  verified?: unknown;
  expected?: unknown;
  actual?: unknown;
}

/** Run the sheet sync for an approved request: set status 'processing'
 *  (audit `startEvent`), call the Apps Script `applyswap` action, then
 *  map the outcome to 'completed' or 'sync_failed' with the matching
 *  audit row — and notify both advisors of the outcome (plus the TL on
 *  failure). Notification failures never change the outcome. */
export async function runSwapSync(
  supabase: SupabaseClient,
  request: SwapRequest,
  actorEmail: string,
  startEvent: 'sync_started' | 'sync_retried' = 'sync_started',
): Promise<SwapRequest> {
  const nowIso = new Date().toISOString();
  const attempt = request.syncAttempts + 1;
  await updateSwapRequest(supabase, request.id, {
    status: 'processing',
    sync_attempts: attempt,
    sync_status: 'pending',
  });
  await insertSwapAudit(supabase, request.id, actorEmail, 'team-leader', startEvent, {
    request_code: request.requestCode,
    attempt,
  });

  let json: unknown = null;
  let callError: string | null = null;
  try {
    const res = await callAppsScript({
      action: 'applyswap',
      requestCode: request.requestCode,
      requesterIHelpId: request.requesterIHelpId,
      partnerIHelpId: request.partnerIHelpId,
      date: request.effectiveDate,
      requesterCurrentRaw: request.requesterCurrentRaw,
      partnerCurrentRaw: request.partnerCurrentRaw,
      requesterNewRaw: request.requesterProposedRaw,
      partnerNewRaw: request.partnerProposedRaw,
    });
    json = res.json;
  } catch (e) {
    callError = String((e as Error)?.message || e);
  }
  const data = (json ?? {}) as ApplySwapResponse;
  if (callError || !data || data.ok !== true) {
    const rawError =
      callError || (typeof data.error === 'string' && data.error ? data.error : 'The roster sync failed.');
    let syncError = rawError;
    if (data.code === 'roster_changed' || /roster_changed/i.test(rawError)) {
      const expected = data.expected !== undefined ? JSON.stringify(data.expected) : '';
      const actual = data.actual !== undefined ? JSON.stringify(data.actual) : '';
      const detail = [expected ? `expected ${expected}` : '', actual ? `found ${actual}` : '']
        .filter(Boolean)
        .join(', ');
      syncError = `The roster changed since submission — the sheet no longer matches the requested swap${detail ? ` (${detail})` : ''}. Please review before retrying.`;
    }
    const failed = await updateSwapRequest(supabase, request.id, {
      status: 'sync_failed',
      sync_status: 'failed',
      sync_error: syncError,
    });
    await insertSwapAudit(supabase, request.id, actorEmail, 'team-leader', 'sync_failed', {
      request_code: request.requestCode,
      attempt,
      error: syncError,
    });
    // Notify both advisors + the TL — never changes the outcome.
    await notifySwapEvent('swap_sync_failed', failed);
    return failed;
  }

  const completed = await updateSwapRequest(supabase, request.id, {
    status: 'completed',
    sync_status: 'completed',
    sync_completed_at: nowIso,
    sync_error: null,
  });
  await insertSwapAudit(supabase, request.id, actorEmail, 'team-leader', 'sync_completed', {
    request_code: request.requestCode,
    attempt,
    verified: (data.verified ?? null) as Record<string, unknown> | null,
  });
  // Notify both advisors of their new shift — never changes the outcome.
  await notifySwapEvent('swap_completed', completed);
  return completed;
}

/** Require a configured Supabase client (routes call this first). */
export function requireSwapDb(): SupabaseClient {
  const supabase = getSupabase();
  if (!supabase) throw new ActivityError(503, 'Supabase is not configured.');
  return supabase;
}
