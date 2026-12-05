-- Transactional integration check. All fixtures and queue changes are rolled back.
begin;
set local plpgsql.check_asserts = on;

do $$
declare
  actors uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  members uuid[];
  group_id uuid;
  invite text;
  pairs jsonb;
  input jsonb;
  claimed jsonb;
  job jsonb;
  payload jsonb;
  old_lease uuid;
  message_nonce uuid := gen_random_uuid();
  capsule_due timestamptz;
  i integer;
begin
  for i in 1..3 loop
    insert into auth.users(id) values(actors[i]);
  end loop;
  input := jsonb_build_object('title','Notification regression fixture','budget',1000,'currency','KZT',
    'drawAt',now() - interval '1 minute','handoffAt',now() + interval '7 days','zone','UTC',
    'capacity',3,'details','','name','Test organizer','avatar','fox');
  group_id := (public.taino_lobby(actors[1],'create',input)->>'id')::uuid;
  select code into invite from private.exchanges where id = group_id;
  for i in 2..3 loop
    perform public.taino_lobby(actors[i],'join',jsonb_build_object('code',invite,'name','Test member','avatar','fox'));
  end loop;
  for i in 1..3 loop
    perform public.taino_lobby(actors[i],'ready',jsonb_build_object('group',group_id,'ready',true));
  end loop;
  payload := public.taino_bootstrap(actors[1],null,null,true);
  assert payload->'group'->>'id' = group_id::text and jsonb_array_length(payload->'groups') = 1, 'bootstrap did not select the active group';
  assert public.taino_bootstrap(actors[1],gen_random_uuid(),null,false)->'group' = 'null'::jsonb, 'bootstrap exposed an inaccessible group';
  select array_agg(id order by joined_at) into members from private.members where exchange_id = group_id;
  pairs := jsonb_build_array(
    jsonb_build_object('giver',members[1],'recipient',members[2]),
    jsonb_build_object('giver',members[2],'recipient',members[3]),
    jsonb_build_object('giver',members[3],'recipient',members[1]));
  input := jsonb_build_object('group',group_id,'pairs',pairs);
  perform public.taino_lobby(actors[1],'draw_commit',input);
  perform public.taino_lobby(actors[1],'draw_commit',input);
  assert (select count(*) = 3 from private.notifications where exchange_id = group_id and event = 'draw'), 'draw must enqueue exactly once per member';
  assert (select count(*) = 3 from private.notifications where exchange_id = group_id and event = 'handoff'), 'handoff must enqueue exactly once per member';
  assert not exists(select 1 from private.notifications n join private.exchanges e on e.id = n.exchange_id
    where e.id = group_id and n.event = 'handoff' and (n.due_at <> e.handoff_at - interval '24 hours' or n.expires_at <> e.handoff_at)), 'handoff schedule is incorrect';

  -- Open the test envelopes without waiting for the UI countdown.
  update private.exchanges set countdown_until = now() - interval '1 minute' where id = group_id;
  for i in 1..3 loop
    perform public.taino_lobby(actors[i],'open',jsonb_build_object('group',group_id));
  end loop;
  input := jsonb_build_object('group',group_id,'direction','give','nonce',message_nonce,'body','Private test message');
  perform public.taino_lobby(actors[1],'message',input);
  perform public.taino_lobby(actors[1],'message',input);
  assert (select count(*) = 1 from private.notifications where exchange_id = group_id and event = 'message'), 'message retry created duplicate notification';
  assert (select account_id = actors[2] from private.notifications where exchange_id = group_id and event = 'message'), 'wrong message recipient';

  perform public.taino_extras(actors[1],'seal_capsule',jsonb_build_object('group',group_id,'body','Private capsule'));
  select opens_at into capsule_due from private.capsules where assignment_id in (select id from private.assignments where exchange_id = group_id);
  assert (select count(*) = 1 from private.notifications where exchange_id = group_id and event = 'capsule' and due_at = capsule_due), 'capsule unlock must enqueue at its opening time';

  invite := public.taino_extras(actors[2],'telegram_link','{"locale":"en"}')->>'token';
  -- Fake chat is never sent to Telegram. Every write is rolled back below.
  assert public.taino_connect(invite, 8000000000000000) = 'en', 'Telegram connection failed';
  assert public.taino_connect(invite, 8000000000000000) = 'expired', 'connection token was reusable';
  assert public.taino_telegram_user(8000000000000000) = actors[2], 'linked Telegram account was not resolved';
  assert public.taino_telegram_user(7999999999999999,actors[1]) is null, 'arbitrary account candidate was accepted';
  payload := public.taino_telegram_dashboard(8000000000000000);
  assert jsonb_array_length(payload->'groups') = 1, 'bot dashboard did not find membership';
  assert not ((payload->'groups'->0) ? 'give') and not ((payload->'groups'->0) ? 'messages'), 'bot dashboard leaked private content';
  perform public.taino_telegram_action(8000000000000000,'locale','{"locale":"kk"}');
  assert (select locale = 'kk' from private.accounts where id = actors[2]), 'bot language was not saved';
  perform public.taino_telegram_action(8000000000000000,'locale','{"locale":"en"}');
  begin
    perform public.taino_telegram_action(8000000000000000,'draw_commit','{}');
    raise exception 'bot accepted an unrestricted action';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'forbidden' then raise; end if;
  end;

  claimed := public.taino_claim();
  select value into job from jsonb_array_elements(claimed) t(value)
    where (value->>'id')::bigint in (select id from private.notifications where exchange_id = group_id and event = 'message');
  assert job is not null, 'due message was not claimed';
  old_lease := (job->>'lease')::uuid;
  payload := public.taino_delivery((job->>'id')::bigint,old_lease);
  assert payload->>'locale' = 'en' and payload->>'section' = 'get', 'wrong message language or destination';
  assert not (payload ? 'body') and not (payload ? 'name'), 'private content leaked into notification';
  assert public.taino_delivery((job->>'id')::bigint,gen_random_uuid()) is null, 'invalid lease was accepted';
  perform public.taino_finish((job->>'id')::bigint,gen_random_uuid(),'sent');
  assert (select status = 'sending' from private.notifications where id = (job->>'id')::bigint), 'stale worker changed task';
  perform public.taino_finish((job->>'id')::bigint,old_lease,'retry',120);
  assert (select status = 'pending' and due_at >= now() + interval '120 seconds' from private.notifications where id = (job->>'id')::bigint), 'retry delay was lost';

  update private.notifications set due_at = now() - interval '1 second' where id = (job->>'id')::bigint;
  claimed := public.taino_claim();
  select value into job from jsonb_array_elements(claimed) t(value)
    where (value->>'id')::bigint in (select id from private.notifications where exchange_id = group_id and event = 'message');
  assert (job->>'attempts')::integer = 2 and (job->>'lease')::uuid <> old_lease, 'retry did not acquire a new lease';
  assert not exists(select 1 from jsonb_array_elements(public.taino_claim()) t(value) where value->>'id' = job->>'id'), 'active lease claimed twice';
  update private.notifications set leased_until = now() - interval '1 second' where id = (job->>'id')::bigint;
  claimed := public.taino_claim();
  select value into job from jsonb_array_elements(claimed) t(value)
    where (value->>'id')::bigint in (select id from private.notifications where exchange_id = group_id and event = 'message');
  assert (job->>'attempts')::integer = 3, 'abandoned task was not recovered';
  perform public.taino_finish((job->>'id')::bigint,(job->>'lease')::uuid,'sent');
  assert (select status = 'sent' from private.notifications where id = (job->>'id')::bigint), 'delivery was not saved';

  update private.notifications set due_at = now() - interval '1 minute', expires_at = now() - interval '1 second'
    where exchange_id = group_id and event = 'handoff';
  update private.exchanges set archived_at = now() where id = group_id;
  update private.notifications set due_at = now() - interval '1 second' where exchange_id = group_id and event = 'capsule';
  claimed := public.taino_claim();
  assert not exists(select 1 from private.notifications where exchange_id = group_id and event in ('draw','handoff') and status <> 'cancelled'), 'stale notification was not cancelled';
  select value into job from jsonb_array_elements(claimed) t(value)
    where (value->>'id')::bigint in (select id from private.notifications where exchange_id = group_id and event = 'capsule');
  assert job is not null, 'archive incorrectly cancelled the capsule';
  assert public.taino_delivery((job->>'id')::bigint,(job->>'lease')::uuid)->>'section' = 'capsule', 'capsule delivery is invalid';
end;
$$;
select 'Notification integration assertions passed; fixtures rolled back' as result;
rollback;
