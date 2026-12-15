// Quality Performance — server data layer (quality_evaluations mirror,
// December 2026 onwards, auto-synced every 15 min from the QA form
// responses sheet). Score bands (Ismail 2026-12-15): 95-100% = 40 KPI
// marks, 90-<95% = 20, below 90% = 0.

import { getSupabase } from '@/lib/supabase';

export interface QualityKpis {
  total_evaluations: number;
  avg_score: number | null;
  advisors_evaluated: number;
  evaluators: number;
  critical_errors: number;
  excellent: number;
  good: number;
  below: number;
  min_date: string | null;
  max_date: string | null;
}
export interface QualityDaily { date: string; evals: number; avg_score: number | null }
export interface QualityAdvisor {
  advisor_name: string; evals: number; avg_score: number | null;
  criticals: number; last_date: string | null; kpi_points: number;
}
export interface QualityEvaluator {
  evaluator_name: string | null; evals: number;
  avg_given: number | null; criticals: number; last_date: string | null;
}
export interface QualitySlice { evals: number; avg_score: number | null }
export interface QualityParameter {
  parameter: string; avg_mark: number; max_observed: number;
  full_mark: number; pct: number;
}
export interface QualityReport {
  kpis: QualityKpis;
  daily: QualityDaily[];
  advisors: QualityAdvisor[];
  evaluators: QualityEvaluator[];
  channels: (QualitySlice & { channel: string | null })[];
  wings: (QualitySlice & { wing: string | null })[];
  parameters: QualityParameter[];
  options: {
    advisors: string[]; evaluators: string[];
    channels: string[]; wings: string[];
  };
}

export interface QualityFilters {
  from: string; to: string;
  advisor?: string | null; evaluator?: string | null;
  chatType?: string | null; wing?: string | null;
}

export async function getQualityReport(f: QualityFilters): Promise<QualityReport> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('quality_report', {
    p_from: f.from, p_to: f.to,
    p_advisor: f.advisor || null, p_evaluator: f.evaluator || null,
    p_chat_type: f.chatType || null, p_wing: f.wing || null,
  });
  if (error) throw new Error(error.message);
  return data as QualityReport;
}

export function previousPeriod(from: string, to: string) {
  const ms = 86400000;
  const f = new Date(from + 'T00:00:00Z').getTime();
  const t = new Date(to + 'T00:00:00Z').getTime();
  const len = Math.round((t - f) / ms) + 1;
  const pf = new Date(f - len * ms).toISOString().slice(0, 10);
  const pt = new Date(f - ms).toISOString().slice(0, 10);
  return { from: pf, to: pt };
}

export interface QualityAdvisorDetail {
  kpis: {
    total_evaluations: number; avg_score: number | null;
    kpi_points: number; best_score: number | null;
    worst_score: number | null; excellent: number; good: number;
    below: number; critical_errors: number; last_date: string | null;
  };
  daily: QualityDaily[];
  parameters: QualityParameter[];
  channels: (QualitySlice & { channel: string | null })[];
  evaluators: { evaluator_name: string | null; evals: number; avg_given: number | null }[];
  recent: {
    source_row: number; service_date: string;
    evaluator_name: string | null; chat_type: string | null;
    wing: string | null; qa_mark: number | null;
    critical_errors: string | null; qa_remarks: string | null;
  }[];
}

export async function getQualityAdvisorDetail(
  from: string, to: string, advisor: string,
): Promise<QualityAdvisorDetail> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('quality_advisor_detail', {
    p_from: from, p_to: to, p_advisor: advisor,
  });
  if (error) throw new Error(error.message);
  return data as QualityAdvisorDetail;
}

export interface QualityQaReport {
  evaluators: {
    evaluator_name: string | null; evals: number;
    advisors_covered: number; avg_given: number | null;
    excellent: number; good: number; below: number;
    criticals: number; first_date: string | null;
    last_date: string | null;
  }[];
  daily: {
    date: string; evaluator_name: string | null;
    evals: number; avg_given: number | null;
  }[];
  channels: {
    evaluator_name: string | null; channel: string | null;
    evals: number;
  }[];
  recent: {
    source_row: number; service_date: string; advisor_name: string;
    chat_type: string | null; wing: string | null;
    qa_mark: number | null; critical_errors: string | null;
  }[];
  options: string[];
}

export async function getQualityQaReport(
  from: string, to: string, evaluator?: string | null,
): Promise<QualityQaReport> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('quality_qa_report', {
    p_from: from, p_to: to, p_evaluator: evaluator || null,
  });
  if (error) throw new Error(error.message);
  return data as QualityQaReport;
}
