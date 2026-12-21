/**
 * Individual Advisor Sales — server-side only.
 * Reads public.sales_transactions filtered by agent_email (the verified
 * advisor identifier; names have spelling variants in the sheet).
 * Authorization is enforced in the API route before calling this:
 * TL/reviewers may view any advisor; an advisor only their own email;
 * viewers are blocked (raw table carries customer contact/email).
 */

import { getSupabase } from '@/lib/supabase';
import { canonicalSalesEmail, salesEmailsFor } from '@/lib/sales-email-alias';
import { targetFromUnits } from '@/lib/sales-dashboard';

export interface SalesTxDetail {
  transaction_id: string;
  sale_date: string;
  item_name: string | null;
  reference_id: string | null;
  renew_type: string | null;
  user_name: string | null;
  user_contact: string | null;
  user_email: string | null;
  discount_code: string | null;
  agent_name: string | null;
  agent_email: string | null;
  price: number;
}

const COLUMNS =
  'transaction_id,sale_date,item_name,reference_id,renew_type,user_name,user_contact,user_email,discount_code,agent_name,agent_email,price';

async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const out: T[] = [];
  const PAGE = 1000;
  let from = 0;
  for (;;) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error('Supabase read failed: ' + error.message);
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
    from += PAGE;
  }
  return out;
}

export interface IndividualSales {
  agentEmail: string;
  agentName: string;
  from: string;
  to: string;
  kpis: {
    totalRevenue: number;
    totalTransactions: number;
    totalUnits: number;
    avgTransactionValue: number;
    renewalSales: number;
    renewalRevenue: number;
    uniqueCustomers: number;
    discountUsage: number;
    dailyAvgSales: number;
    monthlyRevenue: number;
    target: number;
    targetAchievementPct: number | null;
    zone: 'safe' | 'red';
  };
  daily: { date: string; revenue: number; transactions: number }[];
  monthly: { month: string; revenue: number; transactions: number }[];
  byItem: { label: string; units: number; revenue: number }[];
  byRenewType: { label: string; units: number; revenue: number }[];
  byDiscount: { label: string; units: number; revenue: number }[];
  transactions: SalesTxDetail[];
}

function isRenewal(renewType: string | null): boolean {
  const v = String(renewType || '').trim().toLowerCase();
  return v === 'renewal';
}

export async function getIndividualSales(
  agentEmail: string,
  from: string,
  to: string,
): Promise<IndividualSales> {
  const sb = getSupabase();
  if (!sb) throw new Error('Supabase is not configured.');
  const email = canonicalSalesEmail(agentEmail);
  const emails = salesEmailsFor(email);

  const [rows, teamRows] = await Promise.all([
    fetchAll<SalesTxDetail & { price: number | string }>(async (f, t) => {
      const { data, error } = await sb
        .from('sales_transactions')
        .select(COLUMNS)
        .in('agent_email', emails)
        .gte('sale_date', from)
        .lte('sale_date', to)
        .order('sale_date', { ascending: false })
        .range(f, t);
      return {
        data: data as (SalesTxDetail & { price: number | string })[] | null,
        error: error as { message: string } | null,
      };
    }),
    // Team units in range for the existing target formula.
    fetchAll<{ agent_email: string | null }>(async (f, t) => {
      const { data, error } = await sb
        .from('sales_transactions')
        .select('agent_email')
        .gte('sale_date', from)
        .lte('sale_date', to)
        .range(f, t);
      return {
        data: data as { agent_email: string | null }[] | null,
        error: error as { message: string } | null,
      };
    }),
  ]);

  const tx: SalesTxDetail[] = rows.map((r) => ({
    ...r,
    price: Number(r.price) || 0,
  }));

  const unitsByAgent = new Map<string, number>();
  for (const r of teamRows) {
    const k = canonicalSalesEmail(r.agent_email);
    if (k) unitsByAgent.set(k, (unitsByAgent.get(k) || 0) + 1);
  }
  const target = targetFromUnits(Array.from(unitsByAgent.values()));

  const totalRevenue = tx.reduce((s, r) => s + r.price, 0);
  const rangeDays =
    Math.round(
      (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) /
        86400000,
    ) + 1;
  const renewals = tx.filter((r) => isRenewal(r.renew_type));
  const customers = new Set(
    tx
      .map((r) =>
        String(r.user_contact || r.user_email || '').trim().toLowerCase(),
      )
      .filter(Boolean),
  );
  const thisMonth = to.slice(0, 7);
  const monthlyRevenue = tx
    .filter((r) => r.sale_date.slice(0, 7) === thisMonth)
    .reduce((s, r) => s + r.price, 0);

  const group = (
    key: (r: SalesTxDetail) => string,
  ): { label: string; units: number; revenue: number }[] => {
    const m = new Map<string, { label: string; units: number; revenue: number }>();
    for (const r of tx) {
      const label = key(r) || '—';
      const cur = m.get(label) || { label, units: 0, revenue: 0 };
      cur.units += 1;
      cur.revenue += r.price;
      m.set(label, cur);
    }
    return Array.from(m.values()).sort((a, b) => b.revenue - a.revenue);
  };

  const dailyMap = new Map<string, { date: string; revenue: number; transactions: number }>();
  const monthlyMap = new Map<string, { month: string; revenue: number; transactions: number }>();
  for (const r of tx) {
    const d = dailyMap.get(r.sale_date) || {
      date: r.sale_date, revenue: 0, transactions: 0,
    };
    d.revenue += r.price;
    d.transactions += 1;
    dailyMap.set(r.sale_date, d);
    const mk = r.sale_date.slice(0, 7);
    const mo = monthlyMap.get(mk) || { month: mk, revenue: 0, transactions: 0 };
    mo.revenue += r.price;
    mo.transactions += 1;
    monthlyMap.set(mk, mo);
  }

  return {
    agentEmail: email,
    agentName: tx.find((r) => r.agent_name)?.agent_name || email,
    from,
    to,
    kpis: {
      totalRevenue,
      totalTransactions: tx.length,
      totalUnits: tx.length,
      avgTransactionValue: tx.length ? totalRevenue / tx.length : 0,
      renewalSales: renewals.length,
      renewalRevenue: renewals.reduce((s, r) => s + r.price, 0),
      uniqueCustomers: customers.size,
      discountUsage: tx.filter(
        (r) => String(r.discount_code || '').trim() !== '',
      ).length,
      dailyAvgSales: rangeDays > 0 ? totalRevenue / rangeDays : 0,
      monthlyRevenue,
      target,
      targetAchievementPct:
        target > 0 ? Math.round((tx.length / target) * 1000) / 10 : null,
      zone: tx.length >= target ? 'safe' : 'red',
    },
    daily: Array.from(dailyMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    monthly: Array.from(monthlyMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    ),
    byItem: group((r) => String(r.item_name || '').trim()),
    byRenewType: group((r) => String(r.renew_type || '').trim()),
    byDiscount: group((r) => String(r.discount_code || '').trim() || 'No code'),
    transactions: tx,
  };
}
