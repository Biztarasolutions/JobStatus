-- Job status dashboard: tables, access rules and the sync function.
-- Safe to run more than once. Contains no personal data.

create table if not exists public.job_applications (
  id          text primary key,
  applied_on  date not null,
  round       int,
  company     text not null,
  role        text not null,
  location    text,
  posted      text,
  sent_by     text not null default 'Claude'
);

alter table public.job_applications
  add column if not exists channel text not null default 'Naukri',   -- 'Naukri' or 'Direct'
  add column if not exists source  text not null default 'Naukri',   -- where it was sent
  add column if not exists invited boolean not null default false,   -- a recruiter invited you first
  add column if not exists tracked boolean not null default true;    -- recruiter activity is visible

-- Dated steps: viewed, resume_viewed, contact_viewed, emailed, shortlisted, rejected
create table if not exists public.application_events (
  application_id text not null references public.job_applications(id) on delete cascade,
  event          text not null,
  event_date     date not null,
  primary key (application_id, event)
);

-- Naukri daily totals from before individual applications were available.
create table if not exists public.naukri_daily_applies (
  applied_on date primary key,
  count      int not null
);

create table if not exists public.recruiter_messages (
  id             text primary key,             -- Gmail thread id
  received_on    date not null,
  kind           text not null,                -- 'Email' or 'Naukri invite'
  sender         text,
  company        text,
  subject        text,
  topic          text,
  needs_reply    boolean not null default true,
  replied_on     date,                         -- for invites: the day you applied
  followed_up_on date,                         -- the recruiter wrote again after your reply
  application_id text
);

-- Messages you marked as handled outside Gmail, such as by phone.
create table if not exists public.message_marks (
  message_id text primary key references public.recruiter_messages(id) on delete cascade,
  handled_on date not null default current_date
);

-- One row per application per day it was checked.
create table if not exists public.job_status_daily (
  application_id text not null references public.job_applications(id) on delete cascade,
  status_date    date not null,
  status         text not null default 'Sent',
  applicants     int,
  opened         int,
  early          boolean,
  primary key (application_id, status_date)
);

-- Account totals at each check. A day can have several checks.
create table if not exists public.account_checks (
  checked_at timestamptz primary key,
  total      int not null,
  actions    int not null
);

create table if not exists public.recruiter_outcomes_daily (
  status_date date not null,
  outcome     text not null,
  count       int not null,
  primary key (status_date, outcome)
);

create table if not exists public.job_rejections (
  company     text not null,
  role        text not null,
  rejected_on date not null,
  applicants  int,
  opened      int,
  missed      text,
  primary key (company, role, rejected_on)
);

-- closed_on is the first day the item was no longer open.
create table if not exists public.todo_items (
  item      text not null,
  opened_on date not null,
  closed_on date,
  kind      text not null,
  detail    text,
  primary key (item, opened_on)
);

-- Who may read the dashboard. Rows are added by hand, never committed.
create schema if not exists private;
create table if not exists private.dashboard_viewers (email text primary key);

create or replace function private.is_viewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join private.dashboard_viewers v on lower(v.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;
revoke all on function private.is_viewer() from public;
grant usage on schema private to authenticated;
grant execute on function private.is_viewer() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['job_applications','job_status_daily','account_checks',
                           'recruiter_outcomes_daily','job_rejections','todo_items',
                           'application_events','naukri_daily_applies','recruiter_messages','message_marks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists viewer_read on public.%I', t);
    execute format('create policy viewer_read on public.%I for select to authenticated using ((select private.is_viewer()))', t);
  end loop;
end $$;

grant insert, delete on public.message_marks to authenticated;
drop policy if exists viewer_add on public.message_marks;
create policy viewer_add on public.message_marks for insert to authenticated with check ((select private.is_viewer()));
drop policy if exists viewer_remove on public.message_marks;
create policy viewer_remove on public.message_marks for delete to authenticated using ((select private.is_viewer()));

-- Large loads: import a CSV here, then run
--   select private.sync_job_status(payload::jsonb) from private.sync_inbox order by id;
create table if not exists private.sync_inbox (id int primary key, payload text not null);

-- Saves one day's results. Every key except "date" is optional.
--   applications: [{id, applied_on?, company, role, location, round?, posted?, channel?, source?, invited?, tracked?, sent_by?}]
--   events:       [{id, event, on}]
--   daily:        [{on, count}]
--   messages:     [{id, on, kind, sender, company, subject, topic, needs_reply, replied_on?, followed_up_on?, application_id?}]
--   status:       [{id, status?, applicants?, opened?, early?}]
--   checks:       [{at, total, actions}]
--   outcomes:     [{outcome, count}]
--   rejections:   [{company, role, rejected_on, applicants, opened, missed}]
--   todo:         [{kind, item, detail}]  the full open list; anything missing is closed
create or replace function private.sync_job_status(p jsonb) returns text
language plpgsql set search_path = '' as $$
declare d date := (p->>'date')::date;
begin
  if d is null then raise exception 'date is required'; end if;

  insert into public.job_applications (id, applied_on, round, company, role, location, posted, channel, source, invited, tracked, sent_by)
  select x.id, coalesce(x.applied_on, d), x.round, x.company, x.role, x.location, x.posted, coalesce(x.channel, 'Naukri'),
    coalesce(x.source, x.channel, 'Naukri'), coalesce(x.invited, false), coalesce(x.tracked, coalesce(x.channel, 'Naukri') = 'Naukri'), coalesce(x.sent_by, 'Claude')
  from jsonb_to_recordset(coalesce(p->'applications', '[]')) as x(id text, applied_on date, round int, company text, role text, location text, posted text, channel text, source text, invited boolean, tracked boolean, sent_by text)
  on conflict (id) do update set applied_on = excluded.applied_on, round = coalesce(excluded.round, public.job_applications.round), company = excluded.company,
    role = excluded.role, location = excluded.location, posted = coalesce(excluded.posted, public.job_applications.posted),
    channel = excluded.channel, source = excluded.source, invited = excluded.invited, tracked = excluded.tracked, sent_by = excluded.sent_by;

  insert into public.application_events (application_id, event, event_date)
  select x.id, x.event, coalesce(x."on", d)
  from jsonb_to_recordset(coalesce(p->'events', '[]')) as x(id text, event text, "on" date)
  on conflict (application_id, event) do update set event_date = least(public.application_events.event_date, excluded.event_date);

  insert into public.naukri_daily_applies (applied_on, count)
  select x."on", x.count from jsonb_to_recordset(coalesce(p->'daily', '[]')) as x("on" date, count int)
  on conflict (applied_on) do update set count = excluded.count;

  insert into public.recruiter_messages (id, received_on, kind, sender, company, subject, topic, needs_reply, replied_on, followed_up_on, application_id)
  select x.id, coalesce(x."on", d), x.kind, x.sender, x.company, x.subject, x.topic, coalesce(x.needs_reply, true), x.replied_on, x.followed_up_on, x.application_id
  from jsonb_to_recordset(coalesce(p->'messages', '[]')) as x(id text, "on" date, kind text, sender text, company text, subject text, topic text, needs_reply boolean, replied_on date, followed_up_on date, application_id text)
  on conflict (id) do update set needs_reply = excluded.needs_reply, replied_on = excluded.replied_on, followed_up_on = excluded.followed_up_on,
    application_id = excluded.application_id, subject = excluded.subject, topic = excluded.topic, company = excluded.company;

  insert into public.job_status_daily (application_id, status_date, status, applicants, opened, early)
  select x.id, d, coalesce(x.status, 'Sent'), x.applicants, x.opened, x.early
  from jsonb_to_recordset(coalesce(p->'status', '[]')) as x(id text, status text, applicants int, opened int, early boolean)
  on conflict (application_id, status_date) do update set status = excluded.status,
    applicants = excluded.applicants, opened = excluded.opened, early = excluded.early;

  insert into public.account_checks (checked_at, total, actions)
  select x.at, x.total, x.actions
  from jsonb_to_recordset(coalesce(p->'checks', '[]')) as x(at timestamptz, total int, actions int)
  on conflict (checked_at) do update set total = excluded.total, actions = excluded.actions;

  if p ? 'outcomes' then
    delete from public.recruiter_outcomes_daily where status_date = d;
    insert into public.recruiter_outcomes_daily (status_date, outcome, count)
    select d, x.outcome, x.count
    from jsonb_to_recordset(p->'outcomes') as x(outcome text, count int);
  end if;

  insert into public.job_rejections (company, role, rejected_on, applicants, opened, missed)
  select x.company, x.role, x.rejected_on, x.applicants, x.opened, x.missed
  from jsonb_to_recordset(coalesce(p->'rejections', '[]')) as x(company text, role text, rejected_on date, applicants int, opened int, missed text)
  on conflict (company, role, rejected_on) do update set applicants = excluded.applicants,
    opened = excluded.opened, missed = excluded.missed;

  if p ? 'todo' then
    update public.todo_items t set closed_on = d
    where t.closed_on is null and t.opened_on <= d
      and not exists (select 1 from jsonb_array_elements(p->'todo') e where e->>'item' = t.item);
    update public.todo_items t set kind = x.kind, detail = x.detail
    from jsonb_to_recordset(p->'todo') as x(kind text, item text, detail text)
    where t.item = x.item and t.closed_on is null;
    insert into public.todo_items (item, opened_on, kind, detail)
    select x.item, d, x.kind, x.detail
    from jsonb_to_recordset(p->'todo') as x(kind text, item text, detail text)
    where not exists (select 1 from public.todo_items t where t.item = x.item and t.closed_on is null)
    on conflict (item, opened_on) do update set closed_on = null, kind = excluded.kind, detail = excluded.detail;
  end if;

  return format('%s: %s applications, %s status rows in total', d,
    (select count(*) from public.job_applications), (select count(*) from public.job_status_daily));
end $$;
revoke all on function private.sync_job_status(jsonb) from public, anon, authenticated;
