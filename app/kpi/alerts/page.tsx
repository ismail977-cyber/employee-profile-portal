'use client';
import { useEffect, useState } from 'react';

interface Row { name: string; level: string; red: string[]; green: string[]; acknowledged: boolean; acknowledgedAt: string | null }

export default function PerformanceAlertsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch('/api/performance-alert').then((r) => r.json()).then((j) => {
      if (j.ok && j.report) setRows(j.report);
      else setError('Only the Team Leader can see this report.');
    }).catch(() => setError('Failed to load.'));
  }, []);
  const red = rows.filter((r) => r.level === 'red');
  const green = rows.filter((r) => r.level === 'green');
  const acked = rows.filter((r) => r.acknowledged).length;
  return (
    <div>
      <h1 className="text-lg font-bold text-slate-900">Performance Alerts — Today</h1>
      <p className="mt-1 text-xs text-slate-500">
        🔴 Red: {red.length} · 🟢 Green: {green.length} · Acknowledged: {acked}/{rows.length}
      </p>
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full table-fixed text-left text-xs">
          <thead><tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <th className="w-[18%] px-2 py-1.5 font-medium">Advisor</th>
            <th className="w-[8%] px-2 py-1.5 font-medium">Alert</th>
            <th className="w-[56%] px-2 py-1.5 font-medium">Points</th>
            <th className="w-[18%] px-2 py-1.5 font-medium">Acknowledged</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-slate-100 align-top last:border-0">
                <td className="break-words px-2 py-1.5 font-medium text-slate-800">{r.name}</td>
                <td className="px-2 py-1.5">{r.level === 'red' ? '🔴 Red' : '🟢 Green'}</td>
                <td className="break-words px-2 py-1.5 text-slate-600">{[...r.red, ...r.green].join(' · ')}</td>
                <td className="px-2 py-1.5">{r.acknowledged
                  ? `✓ ${r.acknowledgedAt ? new Date(r.acknowledgedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' }) : ''}`
                  : '✗ Not yet'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
