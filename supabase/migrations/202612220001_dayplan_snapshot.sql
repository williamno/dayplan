-- DayPlan single-user cloud sync foundation.
create table if not exists public.dayplan_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 0 check (version >= 0),
  snapshot jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.dayplan_snapshots enable row level security;
drop policy if exists "Users can read their own DayPlan snapshot" on public.dayplan_snapshots;
create policy "Users can read their own DayPlan snapshot" on public.dayplan_snapshots for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can insert their own DayPlan snapshot" on public.dayplan_snapshots;
create policy "Users can insert their own DayPlan snapshot" on public.dayplan_snapshots for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update their own DayPlan snapshot" on public.dayplan_snapshots;
create policy "Users can update their own DayPlan snapshot" on public.dayplan_snapshots for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create or replace function public.save_dayplan_snapshot(p_expected_version bigint, p_snapshot jsonb)
returns table(saved boolean, current_version bigint, current_snapshot jsonb, updated_at timestamptz)
language plpgsql security invoker set search_path = public as $$
declare v_user_id uuid := auth.uid(); v_row public.dayplan_snapshots%rowtype;
begin
 if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
 insert into public.dayplan_snapshots(user_id, version, snapshot) values (v_user_id, 0, '{}'::jsonb) on conflict (user_id) do nothing;
 update public.dayplan_snapshots set snapshot=p_snapshot, version=version+1, updated_at=now()
 where user_id=v_user_id and version=p_expected_version returning * into v_row;
 if found then return query select true,v_row.version,v_row.snapshot,v_row.updated_at;
 else select * into v_row from public.dayplan_snapshots where user_id=v_user_id;
 return query select false,v_row.version,v_row.snapshot,v_row.updated_at; end if;
end; $$;
revoke all on function public.save_dayplan_snapshot(bigint,jsonb) from public;
grant execute on function public.save_dayplan_snapshot(bigint,jsonb) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dayplan_snapshots'
  ) then
    alter publication supabase_realtime add table public.dayplan_snapshots;
  end if;
end;
$$;
