-- Lead query performance — migration 004.
-- Apply in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Source parity check before this migration: Apps Script and Supabase each
-- returned 32 unique employee names; normalized name sets matched exactly.
-- Leads currently use submitted_at timestamptz as Dhaka wall-clock in UTC
-- and next_follow_up_expiry date, matching the existing application rules.

-- One normalization rule shared by lead and employee name indexes/joins.
create or replace function public.portal_normalize_name(value text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select lower(btrim(regexp_replace(coalesce(value, ''), '[[:space:]]+', ' ', 'g')))
$$;

-- These stored fields make current-day lead filters indexable and let the
-- unassigned filter use a normalized indexed join to public.employees.
alter table public.leads
  add column if not exists follow_up_deadline date
    generated always as (
      coalesce(next_follow_up_expiry, (submitted_at at time zone 'UTC')::date + 4)
    ) stored,
  add column if not exists advisor_name_normalized text
    generated always as (public.portal_normalize_name(advisor_name)) stored;

alter table public.employees
  add column if not exists employee_name_normalized text
    generated always as (public.portal_normalize_name(employee_name)) stored;

create index if not exists leads_follow_up_deadline_idx
  on public.leads (follow_up_deadline, sheet_row);
create index if not exists leads_advisor_name_normalized_idx
  on public.leads (advisor_name_normalized);
create index if not exists employees_employee_name_normalized_idx
  on public.employees (employee_name_normalized);
create index if not exists leads_submitted_at_idx
  on public.leads (submitted_at, sheet_row);
create index if not exists leads_status_calling_status_idx
  on public.leads (lead_status, calling_status);

revoke all on function public.portal_normalize_name(text) from public, anon, authenticated;
grant execute on function public.portal_normalize_name(text) to service_role;

-- Server-side paginated lead query. All filtering, count and page selection
-- run in Postgres. The function receives role/name only from the API after
-- the role has been re-derived from the server-side auth source.
create or replace function public.lead_list_page(
  p_role text,
  p_advisor_name text,
  p_page integer,
  p_page_size integer,
  p_search text,
  p_advisor text,
  p_status text,
  p_channel text,
  p_course text,
  p_calling_status text,
  p_overdue boolean,
  p_due boolean,
  p_unassigned boolean,
  p_date_from date,
  p_date_to date,
  p_sort_oldest boolean
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_page_size integer := least(greatest(coalesce(p_page_size, 50), 1), 200);
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_result jsonb;
begin
  if coalesce(p_unassigned, false)
     and p_role not in ('team-leader', 'qa', 'trainer', 'assistant-manager') then
    return jsonb_build_object('ok', false, 'error', 'Unauthorized: Team Leader only');
  end if;

  with scoped as materialized (
    select
      l.sheet_row,
      l.submitted_at,
      l.advisor_name,
      l.course_name,
      l.user_name,
      l.phone_number,
      l.phone_digits,
      l.channel,
      l.lead_status,
      l.calling_status,
      l.remarks,
      l.follow_up_note,
      l.next_follow_up_expiry,
      l.follow_up_deadline,
      l.advisor_name_normalized,
      case
        when btrim(coalesce(l.lead_status, '')) in ('', 'Status') then 'Not Set'
        else btrim(l.lead_status)
      end as normalized_status,
      case
        when btrim(coalesce(l.calling_status, '')) = '' then 'Not Set'
        else btrim(l.calling_status)
      end as normalized_calling_status
    from public.leads l
    where (p_role <> 'advisor'
           or l.advisor_name_normalized = public.portal_normalize_name(p_advisor_name))
      and not (
        btrim(coalesce(l.lead_status, '')) = 'Not Interested'
        and btrim(coalesce(l.calling_status, '')) = 'Not Interested'
      )
  ),
  filtered as materialized (
    select s.*
    from scoped s
    where (p_advisor is null or s.advisor_name = p_advisor)
      and (nullif(p_status, '') is null or s.normalized_status = p_status)
      and (nullif(p_channel, '') is null or s.channel = p_channel)
      and (nullif(p_course, '') is null or s.course_name = p_course)
      and (nullif(p_calling_status, '') is null or s.normalized_calling_status = p_calling_status)
      and (p_date_from is null or (s.submitted_at at time zone 'UTC')::date >= p_date_from)
      and (p_date_to is null or (s.submitted_at at time zone 'UTC')::date <= p_date_to)
      and (
        nullif(btrim(coalesce(p_search, '')), '') is null
        or strpos(lower(coalesce(s.advisor_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.user_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.course_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.phone_number, '')), lower(btrim(p_search))) > 0
        or (
          regexp_replace(btrim(p_search), '[^0-9]', '', 'g') <> ''
          and strpos(
            coalesce(s.phone_digits, regexp_replace(coalesce(s.phone_number, ''), '[^0-9]', '', 'g')),
            regexp_replace(btrim(p_search), '[^0-9]', '', 'g')
          ) > 0
        )
      )
      and (
        not coalesce(p_unassigned, false)
        or s.advisor_name_normalized = ''
        or not exists (
          select 1
          from public.employees e
          where e.employee_name_normalized = s.advisor_name_normalized
        )
      )
      and (
        not coalesce(p_overdue, false)
        or (
          s.follow_up_deadline < v_today
          and s.normalized_status not in ('Purchased', 'Not Interested')
          and s.normalized_calling_status <> 'Purchased'
        )
      )
      and (
        not coalesce(p_due, false)
        or (
          s.follow_up_deadline = v_today
          and s.normalized_status not in ('Purchased', 'Not Interested')
          and s.normalized_calling_status <> 'Purchased'
        )
      )
  ),
  page_info as (
    select
      count(*)::integer as total,
      greatest(1, ceil(count(*)::numeric / v_page_size)::integer) as total_pages
    from filtered
  ),
  page_rows as (
    select
      row_number() over (
        order by
          case when coalesce(p_sort_oldest, false) then f.submitted_at end asc nulls first,
          case when not coalesce(p_sort_oldest, false) then f.submitted_at end desc nulls last,
          case when coalesce(p_sort_oldest, false) then f.sheet_row end asc,
          case when not coalesce(p_sort_oldest, false) then f.sheet_row end desc
      ) as sort_order,
      f.sheet_row,
      f.submitted_at,
      f.advisor_name,
      f.course_name,
      f.user_name,
      f.phone_number,
      f.phone_digits,
      f.channel,
      f.lead_status,
      f.calling_status,
      f.remarks,
      f.follow_up_note,
      f.next_follow_up_expiry
    from filtered f
    cross join page_info i
    order by
      case when coalesce(p_sort_oldest, false) then f.submitted_at end asc nulls first,
      case when not coalesce(p_sort_oldest, false) then f.submitted_at end desc nulls last,
      case when coalesce(p_sort_oldest, false) then f.sheet_row end asc,
      case when not coalesce(p_sort_oldest, false) then f.sheet_row end desc
    offset (least(v_page, i.total_pages) - 1) * v_page_size
    limit v_page_size
  )
  select jsonb_build_object(
    'ok', true,
    'data', coalesce((select jsonb_agg(to_jsonb(r) - 'sort_order' order by r.sort_order) from page_rows r), '[]'::jsonb),
    'pagination', jsonb_build_object(
      'page', least(v_page, i.total_pages),
      'pageSize', v_page_size,
      'total', i.total,
      'totalPages', i.total_pages
    ),
    'lastSyncedAt', now()
  )
  into v_result
  from page_info i;

  return v_result;
end;
$$;

-- Compact lead stats: aggregate counts, distributions, dropdown options,
-- overdue/due totals and unassigned count in Postgres instead of sending
-- the whole leads table to the Node process.
create or replace function public.lead_stats_summary(
  p_role text,
  p_advisor_name text,
  p_search text,
  p_advisor text,
  p_status text,
  p_channel text,
  p_course text,
  p_calling_status text,
  p_overdue boolean,
  p_due boolean,
  p_unassigned boolean,
  p_date_from date,
  p_date_to date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_result jsonb;
begin
  if coalesce(p_unassigned, false)
     and p_role not in ('team-leader', 'qa', 'trainer', 'assistant-manager') then
    return jsonb_build_object('ok', false, 'error', 'Unauthorized: Team Leader only');
  end if;

  with scoped as materialized (
    select
      l.advisor_name,
      l.advisor_name_normalized,
      l.course_name,
      l.channel,
      l.lead_status,
      l.calling_status,
      l.user_name,
      l.phone_number,
      l.phone_digits,
      l.submitted_at,
      l.follow_up_deadline,
      case
        when btrim(coalesce(l.lead_status, '')) in ('', 'Status') then 'Not Set'
        else btrim(l.lead_status)
      end as normalized_status,
      case
        when btrim(coalesce(l.calling_status, '')) = '' then 'Not Set'
        else btrim(l.calling_status)
      end as normalized_calling_status
    from public.leads l
    where (p_role <> 'advisor'
           or l.advisor_name_normalized = public.portal_normalize_name(p_advisor_name))
      and not (
        btrim(coalesce(l.lead_status, '')) = 'Not Interested'
        and btrim(coalesce(l.calling_status, '')) = 'Not Interested'
      )
  ),
  filtered as materialized (
    select s.*
    from scoped s
    where (p_advisor is null or s.advisor_name = p_advisor)
      and (nullif(p_status, '') is null or s.normalized_status = p_status)
      and (nullif(p_channel, '') is null or s.channel = p_channel)
      and (nullif(p_course, '') is null or s.course_name = p_course)
      and (nullif(p_calling_status, '') is null or s.normalized_calling_status = p_calling_status)
      and (p_date_from is null or (s.submitted_at at time zone 'UTC')::date >= p_date_from)
      and (p_date_to is null or (s.submitted_at at time zone 'UTC')::date <= p_date_to)
      and (
        nullif(btrim(coalesce(p_search, '')), '') is null
        or strpos(lower(coalesce(s.advisor_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.user_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.course_name, '')), lower(btrim(p_search))) > 0
        or strpos(lower(coalesce(s.phone_number, '')), lower(btrim(p_search))) > 0
        or (
          regexp_replace(btrim(p_search), '[^0-9]', '', 'g') <> ''
          and strpos(
            coalesce(s.phone_digits, regexp_replace(coalesce(s.phone_number, ''), '[^0-9]', '', 'g')),
            regexp_replace(btrim(p_search), '[^0-9]', '', 'g')
          ) > 0
        )
      )
      and (
        not coalesce(p_unassigned, false)
        or s.advisor_name_normalized = ''
        or not exists (
          select 1 from public.employees e
          where e.employee_name_normalized = s.advisor_name_normalized
        )
      )
      and (
        not coalesce(p_overdue, false)
        or (
          s.follow_up_deadline < v_today
          and s.normalized_status not in ('Purchased', 'Not Interested')
          and s.normalized_calling_status <> 'Purchased'
        )
      )
      and (
        not coalesce(p_due, false)
        or (
          s.follow_up_deadline = v_today
          and s.normalized_status not in ('Purchased', 'Not Interested')
          and s.normalized_calling_status <> 'Purchased'
        )
      )
  ),
  metrics as (
    select
      count(*)::integer as total,
      count(*) filter (where normalized_status = 'Purchased')::integer as purchased,
      count(*) filter (where normalized_status = 'Pending')::integer as pending,
      count(*) filter (where normalized_status = 'Interested')::integer as interested,
      count(*) filter (where normalized_status = 'Highly Interested')::integer as highly_interested,
      count(*) filter (where normalized_status = 'Not Interested')::integer as not_interested,
      count(*) filter (where normalized_status = 'Payment Pending')::integer as payment_pending,
      count(*) filter (where normalized_status = 'Busy')::integer as busy,
      count(*) filter (where normalized_calling_status = 'Not Called')::integer as not_called,
      count(*) filter (
        where follow_up_deadline < v_today
          and normalized_status not in ('Purchased', 'Not Interested')
          and normalized_calling_status <> 'Purchased'
      )::integer as overdue,
      count(*) filter (
        where follow_up_deadline = v_today
          and normalized_status not in ('Purchased', 'Not Interested')
          and normalized_calling_status <> 'Purchased'
      )::integer as due_today
    from filtered
  ),
  channel_counts as (
    select channel, count(*)::integer as n
    from scoped
    where channel is not null and channel <> ''
    group by channel
  ),
  status_counts as (
    select normalized_status as status, count(*)::integer as n
    from scoped
    group by normalized_status
  ),
  global_stats as (
    select count(*) filter (
      where s.advisor_name_normalized = ''
        or not exists (
          select 1 from public.employees e
          where e.employee_name_normalized = s.advisor_name_normalized
        )
    )::integer as unassigned
    from scoped s
  )
  select jsonb_build_object(
    'ok', true,
    'total', m.total,
    'purchased', m.purchased,
    'pending', m.pending,
    'interested', m.interested,
    'highlyInterested', m.highly_interested,
    'notInterested', m.not_interested,
    'paymentPending', m.payment_pending,
    'busy', m.busy,
    'notCalled', m.not_called,
    'overdue', m.overdue,
    'dueToday', m.due_today,
    'unassigned', g.unassigned,
    'conversionRate', case when m.total = 0 then 0 else round(m.purchased * 1000.0 / m.total) / 10.0 end,
    'byChannel', coalesce((select jsonb_object_agg(c.channel, c.n) from channel_counts c), '{}'::jsonb),
    'byStatus', coalesce((select jsonb_object_agg(s.status, s.n) from status_counts s), '{}'::jsonb),
    'advisors', coalesce((
      select jsonb_agg(a.advisor_name order by a.advisor_name)
      from (select distinct advisor_name from scoped where advisor_name is not null and advisor_name <> '') a
    ), '[]'::jsonb),
    'courses', coalesce((
      select jsonb_agg(c.course_name order by c.course_name)
      from (select distinct course_name from scoped where course_name is not null and course_name <> '') c
    ), '[]'::jsonb),
    'lastSyncedAt', now()
  )
  into v_result
  from metrics m cross join global_stats g;

  return v_result;
end;
$$;

revoke all on function public.lead_list_page(text, text, integer, integer, text, text, text, text, text, text, boolean, boolean, boolean, date, date, boolean) from public, anon, authenticated;
revoke all on function public.lead_stats_summary(text, text, text, text, text, text, text, text, boolean, boolean, boolean, date, date) from public, anon, authenticated;
grant execute on function public.lead_list_page(text, text, integer, integer, text, text, text, text, text, text, boolean, boolean, boolean, date, date, boolean) to service_role;
grant execute on function public.lead_stats_summary(text, text, text, text, text, text, text, text, boolean, boolean, boolean, date, date) to service_role;

notify pgrst, 'reload schema';
