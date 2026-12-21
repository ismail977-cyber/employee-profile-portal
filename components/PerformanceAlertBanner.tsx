'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

interface Alert { name: string; level: 'red' | 'green'; red: string[]; green: string[] }

export default function PerformanceAlertBanner() {
  const pathname = usePathname();
  const [alert, setAlert] = useState<Alert | null>(null);
  const [done, setDone] = useState(true);
  useEffect(() => {
    fetch('/api/performance-alert').then((r) => r.json()).then((j) => {
      if (j.ok && j.alert && !j.acknowledged) { setAlert(j.alert); setDone(false); }
    }).catch(() => {});
  }, [pathname]);
  if (done || !alert) return null;
  const red = alert.level === 'red';
  const items = red ? [...alert.red, ...alert.green] : alert.green;
  return (
    <div className={`mb-4 rounded-2xl border p-4 shadow-sm ${red ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
      <p className={`font-bold ${red ? 'text-red-700' : 'text-emerald-700'}`}>
        {red ? '⚠️ Performance Alert' : '🎉 Great Job'} — {alert.name}
      </p>
      <ul className={`mt-2 list-disc space-y-1 pl-5 text-sm ${red ? 'text-red-900' : 'text-emerald-900'}`}>
        {items.map((t) => <li key={t}>{t}</li>)}
      </ul>
      <button
        onClick={async () => { setDone(true); await fetch('/api/performance-alert', { method: 'POST' }); }}
        className={`mt-3 rounded-lg px-4 py-1.5 text-sm font-semibold text-white ${red ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
        {red ? 'Understood, starting now ✓' : 'Thank you! ✓'}
      </button>
    </div>
  );
}
