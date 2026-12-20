import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getPortalUser } from '@/lib/leads-supabase';
import { isReveSourceConfigured, syncChatFromReveTable } from '@/lib/chat-source-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** POST /api/chat-sync[?full=1] — Team Leader only. Pulls Chat data
 *  from revechat_chats_breakdown (supabase.indiehive.xyz) into
 *  chat_sessions. Replaces the old Google Sheet sync (2026-12-20). */
async function handle(request: Request) {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false, error: 'Sign-in required.' }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user || user.role !== 'team-leader') {
    return Response.json({ ok: false, error: 'Team Leader only.' }, { status: 403 });
  }
  if (!isReveSourceConfigured()) {
    return Response.json(
      { ok: false, error: 'REVE_SUPABASE_URL / API_KEY / JWT_TOKEN env not set on server yet.' },
      { status: 503 },
    );
  }
  const full = new URL(request.url).searchParams.get('full') === '1';
  const result = await syncChatFromReveTable(full);
  return Response.json(result, { status: result.ok ? 200 : 500 });
}

export async function POST(request: Request) { return handle(request); }
// GET allowed so Team Leader can trigger from browser address bar.
export async function GET(request: Request) { return handle(request); }
