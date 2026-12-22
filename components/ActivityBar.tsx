'use client';
// Global activity bar (Ismail 2026-12-21): when an advisor has a running
// activity, show it on top of every page with a live timer + Stop.
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

interface Session { activityName: string; icon?: string; startTime: string }

function fmt(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

export default function ActivityBar() {
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [stopping, setStopping] = useState(false);
  const offsetRef = useRef(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/activity/current');
      const json = await res.json();
      if (json.ok && json.data?.session) {
        offsetRef.current = Date.parse(json.data.serverNow) - Date.now();
        setSession(json.data.session);
      } else {
        setSession(null);
      }
    } catch { /* not advisor / offline: hide */ }
  }, []);

  useEffect(() => { load(); }, [load, pathname]);
  // Egress fix 2026-12-22: poll 60s (was 30s) and never while the tab
  // is hidden; the pathname effect above refetches on navigation.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      load();
    }, 60000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!session) return;
    const tick = () => setElapsed(Math.max(0, Math.floor(
      (Date.now() + offsetRef.current - Date.parse(session.startTime)) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [session]);

  if (!session || pathname === '/activity') return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-teal-700 px-4 py-2.5 text-white shadow-sm">
      <p className="text-sm font-semibold">
        ⏱️ {session.activityName}{' '}
        <span className="tabular-nums">{fmt(elapsed)}</span>{' '}
        <span className="font-normal opacity-85">running…</span>
      </p>
      <button
        disabled={stopping}
        onClick={async () => {
          setStopping(true);
          await fetch('/api/activity/stop', { method: 'POST' }).catch(() => {});
          setSession(null);
          setStopping(false);
        }}
        className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
        {stopping ? 'Stopping…' : '⏹ Stop'}
      </button>
    </div>
  );
}
