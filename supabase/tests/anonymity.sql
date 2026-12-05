-- Real database authorization checks. No fixture or notification survives rollback.
begin;
set local plpgsql.check_asserts = on;

do $$
declare
  actors uuid[];
  member_ids uuid[];
  group_id uuid;
  other_group uuid;
  invite text;
  pairs jsonb;
  payload jsonb;
  state jsonb;
  pair private.assignments;
  viewer private.members;
  forged private.members;
  i integer;
  routine regprocedure;
begin
  select array_agg(gen_random_uuid()) into actors from generate_series(1,7);
  for i in 1..7 loop insert into auth.users(id) values(actors[i]); end loop;
  payload := jsonb_build_object('title','Anonymity regression fixture','budget',1000,'currency','KZT',
    'drawAt',now() - interval '1 hour','handoffAt',now() + interval '7 days','zone','UTC',
    'capacity',6,'details','','name','Private organizer','avatar','fox');
  group_id := (public.taino_lobby(actors[1],'create',payload)->>'id')::uuid;
  other_group := (public.taino_lobby(actors[7],'create',payload)->>'id')::uuid;
  select code into invite from private.exchanges where id = group_id;
  for i in 2..6 loop
    perform public.taino_lobby(actors[i],'join',jsonb_build_object('code',invite,'name','Private member ' || i,'avatar','fox'));
  end loop;
  for i in 1..6 loop
    perform public.taino_lobby(actors[i],'ready',jsonb_build_object('group',group_id,'ready',true));
  end loop;
  select array_agg(id order by joined_at,id) into member_ids from private.members where exchange_id = group_id;
  select jsonb_agg(jsonb_build_object('giver',member_ids[n],'recipient',member_ids[n % 6 + 1])) into pairs from generate_series(1,6) n;
  payload := public.taino_lobby(actors[1],'draw_commit',jsonb_build_object('group',group_id,'pairs',pairs));
  assert payload - 'countdownUntil' = '{}', 'draw response exposed assignments';
  for i in 1..6 loop
    state := public.taino_lobby(actors[i],'state',jsonb_build_object('group',group_id));
    assert state->'give' = 'null' and state->'get' = 'null', 'sealed envelopes exposed a pair';
  end loop;
  update private.exchanges set countdown_until = now() - interval '1 minute' where id = group_id;
  for i in 1..6 loop
    perform public.taino_lobby(actors[i],'open',jsonb_build_object('group',group_id));
    select * into viewer from private.members where account_id = actors[i] and exchange_id = group_id;
    select * into pair from private.assignments where giver = viewer.id and exchange_id = group_id;
    state := public.taino_lobby(actors[i],'state',jsonb_build_object('group',group_id));
    assert state->'give'->'person' = (select private.profile(m) from private.members m where m.id = pair.recipient), 'own recipient missing';
    assert state->'get'->'person' = '{"available":true}', 'Santa identity leaked';
    assert state->'get'->'wishes' = 'null', 'Santa wishlist leaked';
    assert not (state ?| array['pairs','assignments','giver','recipient']), 'state exposed raw pair data';
    assert (public.taino_bootstrap(actors[i],group_id,null,false)->'group') - 'now' = state - 'now', 'bootstrap bypassed privacy';
    payload := public.taino_lobby(actors[i],'chat',jsonb_build_object('group',group_id,'direction','get','actor',actors[1],'member',member_ids[1]));
    assert payload->'person' = '{"available":true}', 'spoofed input exposed Santa';
    if i = 1 then
      assert state->'progress' = '{"purchased":0,"received":0,"total":6}', 'organizer progress must contain only totals';
    else
      assert state->'progress' = 'null', 'participant received organizer progress';
    end if;
    -- Even the final projection refuses a pair belonging to someone else.
    select * into pair from private.assignments where exchange_id = group_id and giver <> viewer.id and recipient <> viewer.id limit 1;
    assert private.chat_view(pair,true,viewer,true) is null, 'foreign outgoing projection accepted';
    assert private.chat_view(pair,false,viewer,true) is null, 'foreign incoming projection accepted';
    forged := viewer;
    forged.account_id := actors[7];
    assert private.chat_view(pair,true,forged,true) is null, 'forged viewer accepted';
    begin
      perform private.get_assignment(forged,'give');
      raise exception 'forged viewer resolved an assignment';
    exception when sqlstate 'P0001' then if sqlerrm <> 'not_found' then raise; end if; end;
    begin
      perform private.get_assignment(viewer,'invalid');
      raise exception 'invalid direction accepted';
    exception when sqlstate 'P0001' then if sqlerrm <> 'invalid_input' then raise; end if; end;
  end loop;
  begin
    perform public.taino_lobby(actors[7],'state',jsonb_build_object('group',group_id));
    raise exception 'outsider accessed the group';
  exception when sqlstate 'P0001' then if sqlerrm <> 'not_found' then raise; end if; end;
  assert public.taino_bootstrap(actors[7],group_id,null,false)->'group' = 'null', 'outsider bootstrap exposed the group';

  select * into viewer from private.members where id = member_ids[2];
  select * into pair from private.assignments where giver = viewer.id;
  forged := viewer;
  forged.exchange_id := other_group;
  assert private.chat_view(pair,true,forged,true) is null, 'cross-group projection accepted';
  update private.members set opened_at = null where id = viewer.id;
  assert private.chat_view(pair,true,viewer,true) is null, 'stale opened record bypassed sealed envelope';
  begin
    perform private.get_assignment(viewer,'give');
    raise exception 'stale opened record resolved an assignment';
  exception when sqlstate 'P0001' then if sqlerrm <> 'sealed' then raise; end if; end;
  update private.members set opened_at = now() where id = viewer.id;

  -- Optional reveal requires the date AND consent from both sides, including capsules.
  perform public.taino_extras(actors[1],'seal_capsule',jsonb_build_object('group',group_id,'body','Anonymous capsule'));
  update private.capsules set opens_at = now() - interval '1 minute' where assignment_id in
    (select id from private.assignments where exchange_id = group_id);
  assert public.taino_extras(actors[2],'open_capsule',jsonb_build_object('group',group_id))->'person' = '{"available":true}', 'capsule exposed Santa';
  begin
    perform public.taino_lobby(actors[1],'consent',jsonb_build_object('group',group_id,'direction','give','agree',true));
    raise exception 'early reveal accepted';
  exception when sqlstate 'P0001' then if sqlerrm <> 'handoff_early' then raise; end if; end;
  update private.assignments set giver_consent = true, recipient_consent = true where exchange_id = group_id and giver = member_ids[1];
  assert public.taino_lobby(actors[2],'state',jsonb_build_object('group',group_id))->'get'->'person' = '{"available":true}', 'consent bypassed handoff date';
  update private.exchanges set handoff_at = now() - interval '1 minute' where id = group_id;
  update private.assignments set recipient_consent = false where exchange_id = group_id and giver = member_ids[1];
  assert public.taino_lobby(actors[2],'chat',jsonb_build_object('group',group_id,'direction','get'))->'person' = '{"available":true}', 'one-sided consent revealed Santa';
  assert public.taino_extras(actors[2],'open_capsule',jsonb_build_object('group',group_id))->'person' = '{"available":true}', 'capsule bypassed mutual consent';
  perform public.taino_lobby(actors[2],'consent',jsonb_build_object('group',group_id,'direction','get','agree',true));
  assert public.taino_lobby(actors[2],'chat',jsonb_build_object('group',group_id,'direction','get'))->'person'->>'name' = 'Private organizer', 'mutual reveal failed';
  assert public.taino_extras(actors[2],'open_capsule',jsonb_build_object('group',group_id))->'person'->>'name' = 'Private organizer', 'capsule mutual reveal failed';
  perform public.taino_lobby(actors[1],'consent',jsonb_build_object('group',group_id,'direction','give','agree',false));
  assert public.taino_lobby(actors[2],'chat',jsonb_build_object('group',group_id,'direction','get'))->'person' = '{"available":true}', 'withdrawn consent did not hide Santa';

  -- Publishable keys and user JWTs cannot invoke trusted RPCs with a forged actor.
  for routine in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'taino_%'
  loop
    assert not has_function_privilege('anon',routine,'execute'), 'anonymous RPC access: ' || routine;
    assert not has_function_privilege('authenticated',routine,'execute'), 'authenticated RPC access: ' || routine;
    assert has_function_privilege('service_role',routine,'execute'), 'server RPC access missing: ' || routine;
  end loop;
  assert not has_schema_privilege('anon','private','usage'), 'anonymous private schema access';
  assert not has_schema_privilege('authenticated','private','usage'), 'authenticated private schema access';
end;
$$;

set local role authenticated;
do $$ begin
  begin
    perform public.taino_lobby(gen_random_uuid(),'state','{}');
    raise exception 'direct authenticated RPC accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.taino_bootstrap(gen_random_uuid());
    raise exception 'direct anonymous RPC accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Anonymity checks passed: six members, organizer, outsider, RPC permissions and mutual reveal' as result;
rollback;
