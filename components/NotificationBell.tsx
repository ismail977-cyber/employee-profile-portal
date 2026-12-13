'use client';

import { clientFetch } from '@/lib/client-fetch-cache';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { formatDhakaDate } from '@/lib/activity-format';
import { isReviewerRole } from '@/lib/roles';

// In-portal notification bell (header). Roster Swap events land here —
// there is no email/SMS in this portal. Rendered for Team Leader, reviewers
// and advisors only; viewers never receive notifications and see nothing.

const FETCH_TIMEOUT_MS = 15000;
const POLL_MS = 5 * 60 * 1000;
const DROPDOWN_LIMIT = 10;

export interface BellNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string;
  requestCode: string;
  isRead: boolean;
  createdAt: string;
}

async function notifApi<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await clientFetch(url, { ...init, signal: controller.signal });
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

/** 'just now' / '5m ago' / '2h ago' / '3d ago', else '4 Dec 2026'. */
function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDhakaDate(iso);
}

export default function NotificationBell() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const role = session?.user?.role;
  const canView = status === 'authenticated' && (role === 'team-leader' || isReviewerRole(role) || role === 'advisor');

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BellNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const json = await notifApi<{ data?: { notifications?: BellNotification[]; unreadCount?: number } }>(
        `/api/notifications?limit=${DROPDOWN_LIMIT}`,
      );
      setItems(json.data?.notifications ?? []);
      setUnreadCount(json.data?.unreadCount ?? 0);
      setError('');
    } catch (e) {
      // Quiet failure: the bell keeps its last state; the error only
      // shows when the dropdown is open.
      setError(String((e as Error)?.message || e));
    }
  }, []);

  // Initial load.
  useEffect(() => {
    if (canView) {
      setLoading(true);
      load().finally(() => setLoading(false));
    }
  }, [canView, load]);

  // Auto-poll every 5 minutes while the tab is visible. (Was 60s; stretched
  // to 5 min in Dec 2026 to cut Vercel Fluid Active CPU usage — the bell
  // also refetches on focus / visibility regain, so new alerts still
  // arrive promptly when the user comes back to the tab.)
  useEffect(() => {
    if (!canView) return;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [canView, load]);

  // Refetch on focus / visibility regain.
  useEffect(() => {
    if (!canView) return;
    const onFocus = () => load();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') load();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canView, load]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open ]);

  if (!canView) return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };

  const markAllRead = async () => {
    try {
      await notifApi('/api/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Leave the list as is; the next poll retries.
    }
  };

  const openNotification = async (n: BellNotification) => {
    setOpen(false);
    if (!n.isRead) {
      try {
        await notifApi(`/api/notifications/${n.id}/read`, { method: 'POST' });
      } catch {
        // Navigation still happens; the next poll corrects the badge.
      }
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (n.link) router.push(n.link);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="true"
        className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={1.5}
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
          />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(92vw,22rem)] rounded-2xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-semibold text-brand-700 hover:text-brand-800"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">Loading notifications…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">No notifications yet.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openNotification(n)}
                  className="flex w-full gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50"
                >
                  <span
                    aria-hidden="true"
                    className={
                      n.isRead
                        ? 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-200'
                        : 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sky-500'
                    }
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">
                      {n.title}
                      {n.requestCode && (
                        <span className="ml-2 font-mono text-xs font-medium text-slate-500">{n.requestCode}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-sm leading-snug text-slate-600">{n.message}</span>
                    <span className="mt-1 block text-xs text-slate-400">{timeAgo(n.createdAt)}</span>
                  </span>
                </button>
              ))
            )}
            {error && items.length > 0 && (
              <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-700">
                Could not refresh notifications — showing the last loaded list.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
