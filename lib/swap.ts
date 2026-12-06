// Roster Swap — shared (isomorphic) types + client fetch helper.
// This file has NO server imports: it is safe to import from client
// components, server code and API routes alike. Never import
// lib/swap-db.ts or lib/supabase.ts from a client component; import
// from here instead.
//
// Spelling note: the sheet value is "Regine".

// ---------------------------------------------------------------------------
// Statuses (exact strings, everywhere)
// ---------------------------------------------------------------------------

export type SwapStatus =
  | 'draft'
  | 'pending_partner'
  | 'partner_rejected'
  | 'pending_tl'
  | 'approved'
  | 'rejected'
  | 'processing'
  | 'completed'
  | 'sync_failed'
  | 'cancelled';

export const SWAP_STATUSES: SwapStatus[] = [
  'draft',
  'pending_partner',
  'partner_rejected',
  'pending_tl',
  'approved',
  'rejected',
  'processing',
  'completed',
  'sync_failed',
  'cancelled',
];

export const SWAP_STATUS_LABELS: Record<SwapStatus, string> = {
  draft: 'Draft',
  pending_partner: 'Pending Partner Confirmation',
  partner_rejected: 'Partner Rejected',
  pending_tl: 'Pending Team Leader Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  processing: 'Processing',
  completed: 'Completed',
  sync_failed: 'Sync Failed',
  cancelled: 'Cancelled',
};

/** Pill classes reusing the Live board style: sky for pending, amber for
 *  pending_tl, emerald for completed, red for rejected/sync_failed,
 *  slate for draft/cancelled. */
export const SWAP_STATUS_TONE: Record<SwapStatus, { pill: string }> = {
  draft: {
    pill: 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600',
  },
  pending_partner: {
    pill: 'inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800',
  },
  partner_rejected: {
    pill: 'inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800',
  },
  pending_tl: {
    pill: 'inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800',
  },
  approved: {
    pill: 'inline-flex items-center rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-800',
  },
  rejected: {
    pill: 'inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800',
  },
  processing: {
    pill: 'inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800',
  },
  completed: {
    pill: 'inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800',
  },
  sync_failed: {
    pill: 'inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800',
  },
  cancelled: {
    pill: 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600',
  },
};

// ---------------------------------------------------------------------------
// DTOs (the JSON shapes the /api/roster/swap/* routes return)
// ---------------------------------------------------------------------------

export interface SwapRequest {
  id: string;
  requestCode: string;
  requesterIHelpId: string;
  requesterName: string;
  requesterDesignation: string;
  partnerIHelpId: string;
  partnerName: string;
  partnerDesignation: string;
  /** yyyy-MM-dd (Asia/Dhaka) — the date the swap applies to. */
  effectiveDate: string;
  requesterCurrentRaw: string;
  requesterCurrentLabel: string;
  requesterCurrentStatus: string;
  partnerCurrentRaw: string;
  partnerCurrentLabel: string;
  partnerCurrentStatus: string;
  requesterProposedRaw: string;
  partnerProposedRaw: string;
  reason: string;
  remarks: string;
  status: SwapStatus;
  partnerDecision: 'accepted' | 'rejected' | null;
  partnerDecisionAt: string | null;
  partnerRemarks: string;
  tlDecision: 'approved' | 'rejected' | null;
  tlDecidedBy: string | null;
  tlDecidedAt: string | null;
  tlRemarks: string;
  syncStatus: 'pending' | 'completed' | 'failed';
  syncAttempts: number;
  syncError: string | null;
  syncCompletedAt: string | null;
  createdByEmail: string;
  /** Verified session email of the requester (fallback for notifications). */
  requesterEmail: string;
  /** Partner email from the Employee Database (resolved at creation). */
  partnerEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface SwapAuditEntry {
  id: string;
  actorEmail: string;
  actorRole: string;
  event: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface SwapStats {
  total: number;
  pendingPartner: number;
  pendingTl: number;
  approved: number;
  rejected: number;
  completed: number;
  syncFailed: number;
}

// ---------------------------------------------------------------------------
// Client fetch helper (mirrors the `api` helper in app/roster/page.tsx)
// ---------------------------------------------------------------------------

/** Swap fetches time out after 15s: a hung request shows a clear
 *  on-screen message instead of spinning forever. */
const SWAP_FETCH_TIMEOUT_MS = 15000;

export async function swapApi<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SWAP_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !json || json.ok === false) {
      throw new Error((json && json.error) || `Request failed (HTTP ${res.status}).`);
    }
    return json as unknown as T;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error('Request took too long — please try again.');
    }
    throw e;
  } finally {
    clearTimeout(timeout);
  }
}
