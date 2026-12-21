// Performance Alert (Ismail 2026-12-21): daily red/green banner for
// advisors from portal data — Sales, Lead follow-up, Call Back,
// Quality, KPI. Free/rule-based, no AI API.
import { getSupabase } from '@/lib/supabase';
import { getKpi } from '@/lib/kpi';
import { canonicalSalesEmail } from '@/lib/sales-email-alias';
import { targetFromUnits } from '@/lib/sales-dashboard';

export interface AdvisorAlert {
  name: string;
  email: string;
  level: 'red' | 'green';
  red: string[];
  green: string[];
}

function norm(s: string): string {
  let out = String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  out = out.replace(/^(mst|md|mr)\s+/, '');
  out = out.replace(/\bmuntaha\b/g, 'munthana');
  return out;
}
export function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}

export async function computeAlerts(): Promise<AdvisorAlert[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const today = todayDhaka();
  const monthStart = today.slice(0, 8) + '01';

  const [empRes, salesRes, leadsRes, cbRes, qRes, kpiRes] = await Promise.allSettled([
    sb.from('employees').select('employee_name,email,employment_status').limit(200),
    sb.from('sales_transactions').select('agent_email').gte('sale_date', monthStart).lte('sale_date', today).limit(5000),
    sb.from('leads').select('advisor_name,lead_status,calling_status,next_follow_up_expiry').limit(10000),
    sb.from('callback_requests').select('digital_advisor,call_status,portal_call_status').limit(2000),
    sb.from('quality_evaluations').select('advisor_name,qa_mark').gte('service_date', monthStart).limit(5000),
    getKpi(),
  ]);

  const employees = empRes.status === 'fulfilled' ? (empRes.value.data || []) : [];
  const advisors = employees.filter((e: any) =>
    String(e.employment_status || '').toLowerCase() === 'active' && e.email);
  const byNorm = new Map<string, any>();
  advisors.forEach((e: any) => byNorm.set(norm(e.employee_name), e));

  // Sales units by canonical email + team target
  const unitsByEmail = new Map<string, number>();
  if (salesRes.status === 'fulfilled') {
    (salesRes.value.data || []).forEach((r: any) => {
      const k = canonicalSalesEmail(r.agent_email);
      if (k) unitsByEmail.set(k, (unitsByEmail.get(k) || 0) + 1);
    });
  }
  const target = targetFromUnits(advisors.map((e: any) =>
    unitsByEmail.get(canonicalSalesEmail(e.email)) || 0));

  // Leads per advisor
  const leadAgg = new Map<string, { overdue: number; due: number; notCalled: number }>();
  if (leadsRes.status === 'fulfilled') {
    (leadsRes.value.data || []).forEach((r: any) => {
      const k = norm(r.advisor_name || '');
      if (!k || !byNorm.has(k)) return;
      const closed = ['Purchased', 'Not Interested'].includes(r.lead_status) || r.calling_status === 'Purchased';
      const cur = leadAgg.get(k) || { overdue: 0, due: 0, notCalled: 0 };
      if (!closed && r.next_follow_up_expiry) {
        if (r.next_follow_up_expiry < today) cur.overdue += 1;
        else if (r.next_follow_up_expiry === today) cur.due += 1;
      }
      if (!closed && (r.calling_status === 'Not Called' || !r.calling_status)) cur.notCalled += 1;
      leadAgg.set(k, cur);
    });
  }

  // Call Back pending per advisor
  const cbPending = new Map<string, number>();
  if (cbRes.status === 'fulfilled') {
    (cbRes.value.data || []).forEach((r: any) => {
      const st = r.portal_call_status || r.call_status || 'Pending';
      if (st !== 'Pending') return;
      const k = norm(r.digital_advisor || '');
      if (k) cbPending.set(k, (cbPending.get(k) || 0) + 1);
    });
  }

  // Quality avg per advisor (qa_mark is %)
  const qAgg = new Map<string, { sum: number; n: number }>();
  if (qRes.status === 'fulfilled') {
    (qRes.value.data || []).forEach((r: any) => {
      const k = norm(r.advisor_name || '');
      const v = Number(r.qa_mark);
      if (!k || !Number.isFinite(v)) return;
      const cur = qAgg.get(k) || { sum: 0, n: 0 };
      cur.sum += v; cur.n += 1; qAgg.set(k, cur);
    });
  }

  // KPI per advisor
  const kpiByNorm = new Map<string, any>();
  if (kpiRes.status === 'fulfilled') {
    (kpiRes.value.advisors || []).forEach((a: any) => kpiByNorm.set(norm(a.name), a));
  }

  return advisors.map((e: any) => {
    const k = norm(e.employee_name);
    const red: string[] = [];
    const green: string[] = [];
    const units = unitsByEmail.get(canonicalSalesEmail(e.email)) || 0;
    if (target > 0) {
      if (units >= target) green.push(`Sales Safe Zone: ${units}/${target} units ✅`);
      else red.push(`Sales Red Zone: ${units}/${target} units — ${target - units} more units needed for Safe Zone`);
    }
    const la = leadAgg.get(k);
    if (la) {
      if (la.overdue > 0) red.push(`${la.overdue} lead follow-ups are overdue`);
      else green.push('Overdue follow-ups: 0 — perfect!');
      if (la.due > 0) red.push(`${la.due} follow-ups due today`);
      if (la.notCalled >= 20) red.push(`${la.notCalled} leads not called yet`);
    }
    const cb = cbPending.get(k) || 0;
    if (cb > 0) red.push(`${cb} Call Back requests pending`);
    const q = qAgg.get(k);
    if (q && q.n >= 3) {
      const avg = q.sum / q.n;
      if (avg >= 95) green.push(`Quality score ${avg.toFixed(1)}% — excellent!`);
      else if (avg < 90) red.push(`Quality score ${avg.toFixed(1)}% — below 90%`);
    }
    const kpi = kpiByNorm.get(k);
    if (kpi && typeof kpi.totalScore === 'number') {
      const cat = String(kpi.category || '').trim();
      if (kpi.totalScore >= 80) green.push(`KPI Score: ${kpi.totalScore}${cat ? ` (${cat})` : ''} — great job!`);
      else if (kpi.totalScore < 60) {
        const weak: string[] = [];
        if (typeof kpi.lagScore === 'number' && kpi.lagScore < 15) weak.push('Lag');
        if (typeof kpi.qualityScore === 'number' && kpi.qualityScore < 20) weak.push('Quality');
        if (typeof kpi.loginScore === 'number' && kpi.loginScore < 5) weak.push('Login');
        if (typeof kpi.logoutScore === 'number' && kpi.logoutScore < 5) weak.push('Logout');
        red.push(`KPI Score: ${kpi.totalScore}${cat ? ` (${cat})` : ''}${weak.length ? ` — check ${weak.join(', ')}` : ''}`);
      }
    }
    return {
      name: e.employee_name,
      email: String(e.email).toLowerCase(),
      level: red.length ? 'red' as const : 'green' as const,
      red, green,
    };
  }).filter((a) => a.red.length || a.green.length);
}
