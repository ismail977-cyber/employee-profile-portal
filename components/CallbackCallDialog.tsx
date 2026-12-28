'use client';

import { useState } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface CallbackCall { at: string; by: string }
type ApiReply = { ok?: boolean; message?: string; error?: string; call?: CallbackCall | null };

export function formatCallTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

async function post(url: string, body?: unknown): Promise<ApiReply> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const json = (await res.json().catch(() => ({}))) as ApiReply;
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `The server sent an unexpected reply (HTTP ${res.status}). Please try again.`);
  }
  return json;
}

interface Props {
  request: { source_row: number; student_name: string; student_phone: string };
  /** Calls already placed to this request, newest first. */
  calls: CallbackCall[];
  onCalled: (call: CallbackCall) => void;
  /** A call to this request was placed and not hung up from the portal yet. */
  inCall: boolean;
  onInCallChange: (inCall: boolean) => void;
  onClose: () => void;
}

/** Confirm, place and hang up a click-to-call call for one request. */
export default function CallbackCallDialog({ request, calls, onCalled, inCall, onInCallChange, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function run(action: () => Promise<ApiReply>, nextInCall: boolean) {
    setBusy(true); setMessage(''); setError('');
    try {
      const json = await action();
      setMessage(json.message || '');
      onInCallChange(nextInCall);
      if (json.call) onCalled(json.call);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogBackdrop />
      <DialogContent className="w-[min(96vw,24rem)]">
        <DialogTitle>{inCall ? 'Call in progress' : 'Call this student?'}</DialogTitle>
        <DialogDescription className="mt-1">
          {inCall ? 'Talk through i-help. You can close this and hang up later from the same row.' : 'The call is placed through i-help, so stay logged in there.'}
        </DialogDescription>
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-sm font-medium text-slate-900">{request.student_name || 'Unnamed student'}</p>
          <p className="text-lg font-semibold tabular-nums text-slate-900">{request.student_phone}</p>
        </div>
        <div className="mt-3 text-xs text-slate-600">
          <p className="font-medium text-slate-900">Previous calls</p>
          {calls.length === 0 ? <p className="mt-1">No calls recorded from the portal yet.</p> : (
            <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
              {calls.map((c) => (
                <li key={c.at} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{c.by || 'Unknown'}</span>
                  <span className="shrink-0 tabular-nums">{formatCallTime(c.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{message}</p>}
        {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose className="h-9 border border-[var(--border-strong)] px-4">{inCall || message ? 'Close' : 'Cancel'}</DialogClose>
          {inCall ? (
            <Button type="button" variant="destructive" disabled={busy}
              onClick={() => run(() => post('/api/leads/call/hangup'), false)}>
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
              {busy ? 'Hanging up…' : 'Hang Up'}
            </Button>
          ) : (
            <Button type="button" variant="success" disabled={busy}
              onClick={() => run(() => post('/api/callback-requests/call', { source_row: request.source_row }), true)}>
              <Phone className="h-4 w-4" aria-hidden="true" />
              {busy ? 'Calling…' : message ? 'Call Again' : 'Yes, Call'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
