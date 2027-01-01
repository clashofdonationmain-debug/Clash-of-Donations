alter table public.cod_current_members add column if not exists baseline_verified boolean not null default false;
alter table public.cod_pending_departures add column if not exists baseline_verified boolean not null default false;
alter table public.cod_departed_members add column if not exists baseline_verified boolean not null default false;

create or replace function public.cod_mark_current_member_baseline()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.baseline_verified := exists (
      select 1 from public.cod_sync_status s
      where s.clan_tag = new.clan_tag and s.ok = true
    );
  end if;
  return new;
end;
$$;

drop trigger if exists cod_current_member_baseline_verification on public.cod_current_members;
create trigger cod_current_member_baseline_verification
before insert on public.cod_current_members
for each row execute function public.cod_mark_current_member_baseline();

create or replace function public.cod_mark_pending_departure_baseline()
returns trigger language plpgsql as $$
begin
  select coalesce(cm.baseline_verified, false)
    into new.baseline_verified
  from public.cod_current_members cm
  where cm.clan_tag = new.clan_tag and cm.player_tag = new.player_tag;
  new.baseline_verified := coalesce(new.baseline_verified, false);
  return new;
end;
$$;

drop trigger if exists cod_pending_departure_baseline_verification on public.cod_pending_departures;
create trigger cod_pending_departure_baseline_verification
before insert on public.cod_pending_departures
for each row execute function public.cod_mark_pending_departure_baseline();

create or replace function public.cod_mark_departed_baseline()
returns trigger language plpgsql as $$
declare v_verified boolean;
begin
  select p.baseline_verified into v_verified
  from public.cod_pending_departures p
  where p.clan_tag = new.clan_tag
    and p.player_tag = new.player_tag
    and p.first_missing_at = new.left_at
  limit 1;
  new.baseline_verified := coalesce(v_verified, false);
  return new;
end;
$$;

drop trigger if exists cod_departed_baseline_verification on public.cod_departed_members;
create trigger cod_departed_baseline_verification
before insert on public.cod_departed_members
for each row execute function public.cod_mark_departed_baseline();

comment on column public.cod_current_members.baseline_verified is 'True only when the player was first observed after a successful prior clan roster sync; historical/initial roster baselines remain unverified.';
comment on column public.cod_pending_departures.baseline_verified is 'Copied from current member baseline provenance when departure is first observed.';
comment on column public.cod_departed_members.baseline_verified is 'Copied from pending departure; false means the join baseline cannot be proven from tracker history.';
