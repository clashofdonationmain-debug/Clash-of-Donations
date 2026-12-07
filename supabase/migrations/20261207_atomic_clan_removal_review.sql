-- Apply once in the Supabase SQL Editor.
-- Makes clan removal approval/rejection and request status change one transaction.
create or replace function public.cod_review_clan_removal(
  p_request_id bigint,
  p_decision text,
  p_admin_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.clan_removal_requests%rowtype;
begin
  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid review decision';
  end if;

  select * into req
  from public.clan_removal_requests
  where id = p_request_id
  for update;

  if not found or req.status <> 'pending' then
    raise exception 'Request already reviewed or not found';
  end if;

  if p_decision = 'approve' then
    update public.clans
    set approved = false, tracking_started_at = null
    where tag = req.tag and approved = true;

    if not found then
      raise exception 'Approved clan record not found';
    end if;
  end if;

  update public.clan_removal_requests
  set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
      reviewed_at = now(),
      reviewed_by = p_admin_id
  where id = p_request_id;

  return jsonb_build_object('ok', true, 'tag', req.tag, 'status',
    case when p_decision = 'approve' then 'approved' else 'rejected' end);
end;
$$;

revoke all on function public.cod_review_clan_removal(bigint, text, text) from public;
grant execute on function public.cod_review_clan_removal(bigint, text, text) to service_role;
