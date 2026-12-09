-- Enforce the COD 25-approved-clan limit atomically for every write path.
create or replace function public.cod_enforce_approved_clan_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  approved_count integer;
begin
  if new.approved is true and (tg_op = 'INSERT' or old.approved is distinct from true) then
    perform pg_advisory_xact_lock(hashtext('cod-approved-clan-capacity'));
    select count(*) into approved_count
    from public.clans
    where approved = true
      and tag <> new.tag;

    if approved_count >= 25 then
      raise exception 'COD has reached its 25-clan tracking limit';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists cod_approved_clan_limit on public.clans;
create trigger cod_approved_clan_limit
before insert or update of approved on public.clans
for each row execute function public.cod_enforce_approved_clan_limit();

revoke all on function public.cod_enforce_approved_clan_limit() from public, anon, authenticated;
