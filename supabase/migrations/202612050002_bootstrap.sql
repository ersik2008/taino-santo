-- One database round trip for initial account, group list and selected group.
create function public.taino_bootstrap(actor uuid, target_group uuid default null, last_group uuid default null, home boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  groups jsonb := '[]';
  selected uuid := target_group;
  state jsonb := null;
  account jsonb;
begin
  if actor is null then perform private.fail('auth'); end if;
  account := public.taino_extras(actor,'account','{}');
  if home then
    groups := public.taino_lobby(actor,'list','{}');
    if selected is null then
      select (value->>'id')::uuid into selected from jsonb_array_elements(groups) with ordinality
      order by ((value->>'id')::uuid = last_group) desc nulls last, (value->>'archived')::boolean, ordinality limit 1;
    end if;
  end if;
  if selected is not null then
    begin
      state := public.taino_lobby(actor,'state',jsonb_build_object('group',selected));
    exception when sqlstate 'P0001' then
      state := null;
    end;
  end if;
  return jsonb_build_object('account',account,'groups',groups,'group',state);
end;
$$;
revoke all on function public.taino_bootstrap(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.taino_bootstrap(uuid,uuid,uuid,boolean) to service_role;
