import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getSupabase } from '@/lib/supabase';
import { getPortalUser } from '@/lib/leads-supabase';
import { computeAlerts, todayDhaka } from '@/lib/performance-alert';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user) return Response.json({ ok: false }, { status: 401 });
  const sb = getSupabase();
  const today = todayDhaka();
  const alerts = await computeAlerts();
  let acks: any[] = [];
  if (sb) {
    const { data } = await sb.from('performance_alert_acks')
      .select('advisor_email,level,acknowledged_at').eq('alert_date', today);
    acks = data || [];
  }
  const ackBy = new Map(acks.map((a) => [String(a.advisor_email).toLowerCase(), a]));
  if (user.role === 'advisor') {
    const mine = alerts.find((a) => a.email === email) || null;
    return Response.json({ ok: true, role: user.role, alert: mine, acknowledged: ackBy.has(email) });
  }
  if (user.role === 'team-leader') {
    return Response.json({
      ok: true, role: user.role,
      report: alerts.map((a) => ({
        ...a,
        acknowledged: ackBy.has(a.email),
        acknowledgedAt: ackBy.get(a.email)?.acknowledged_at || null,
      })),
    });
  }
  return Response.json({ ok: true, role: user.role, alert: null, acknowledged: true });
}

export async function POST() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email?.trim().toLowerCase();
  if (!email) return Response.json({ ok: false }, { status: 401 });
  const user = await getPortalUser(email);
  if (!user || user.role !== 'advisor') return Response.json({ ok: false }, { status: 403 });
  const sb = getSupabase();
  if (!sb) return Response.json({ ok: false }, { status: 503 });
  const alerts = await computeAlerts();
  const mine = alerts.find((a) => a.email === email);
  const { error } = await sb.from('performance_alert_acks').upsert({
    alert_date: todayDhaka(),
    advisor_email: email,
    advisor_name: user.advisorName || mine?.name || '',
    level: mine?.level || 'green',
    acknowledged_at: new Date().toISOString(),
  }, { onConflict: 'alert_date,advisor_email' });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
