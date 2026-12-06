begin;
set local plpgsql.check_asserts = on;
do $$
declare
  actors uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  member_ids uuid[];
  group_id uuid;
  invite text;
  payload jsonb;
  pairs jsonb;
  fixture_file uuid := gen_random_uuid();
  limit_key text := encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
  i integer;
begin
  for i in 1..3 loop insert into auth.users(id) values(actors[i]); end loop;
  assert public.taino_privacy(actors[1],'account')->>'privacyAccepted' = 'false', 'consent was preselected';
  begin
    perform public.taino_guard(actors[1],'create',limit_key,2,60,true);
    raise exception 'mutation without consent accepted';
  exception when sqlstate 'P0001' then if sqlerrm <> 'privacy_required' then raise; end if; end;
  begin
    perform public.taino_privacy(actors[1],'accept','old-policy');
    raise exception 'old consent version accepted';
  exception when sqlstate 'P0001' then if sqlerrm <> 'invalid_input' then raise; end if; end;
  for i in 1..3 loop perform public.taino_privacy(actors[i],'accept','2026-12-06'); end loop;
  assert public.taino_privacy(actors[1],'account')->>'privacyAccepted' = 'true', 'consent not saved';
  assert (public.taino_guard(actors[1],'create',limit_key,2,60,true)->>'allowed')::boolean, 'first request rejected';
  assert (public.taino_guard(actors[1],'create',limit_key,2,60,true)->>'allowed')::boolean, 'second request rejected';
  payload := public.taino_guard(actors[1],'create',limit_key,2,60,true);
  assert not (payload->>'allowed')::boolean and (payload->>'retryAfter')::integer between 1 and 60, 'quota bypassed';
  update private.request_limits set expires_at = now() - interval '1 second' where subject = limit_key;
  assert (public.taino_guard(actors[1],'create',limit_key,2,60,true)->>'allowed')::boolean, 'expired quota not reset';

  payload := jsonb_build_object('title','Security privacy fixture','budget',1000,'currency','KZT',
    'drawAt',now() - interval '1 hour','handoffAt',now() + interval '7 days','zone','UTC',
    'capacity',3,'details','','name','Own organizer','avatar','fox');
  group_id := (public.taino_lobby(actors[1],'create',payload)->>'id')::uuid;
  select code into invite from private.exchanges where id = group_id;
  for i in 2..3 loop
    perform public.taino_lobby(actors[i],'join',jsonb_build_object('code',invite,'name','Other member ' || i,'avatar','fox'));
  end loop;
  select array_agg(id order by joined_at,id) into member_ids from private.members where exchange_id = group_id;
  for i in 1..3 loop perform public.taino_lobby(actors[i],'ready',jsonb_build_object('group',group_id,'ready',true)); end loop;
  select jsonb_agg(jsonb_build_object('giver',member_ids[n],'recipient',member_ids[n % 3 + 1])) into pairs from generate_series(1,3) n;
  perform public.taino_lobby(actors[1],'draw_commit',jsonb_build_object('group',group_id,'pairs',pairs));
  update private.exchanges set countdown_until = now() - interval '1 minute' where id = group_id;
  for i in 1..3 loop perform public.taino_lobby(actors[i],'open',jsonb_build_object('group',group_id)); end loop;
  perform public.taino_lobby(actors[1],'message',jsonb_build_object('group',group_id,'direction','give','nonce',gen_random_uuid(),'body','Own private message'));
  perform public.taino_lobby(actors[2],'message',jsonb_build_object('group',group_id,'direction','get','nonce',gen_random_uuid(),'body','Other private message'));
  perform public.taino_extras(actors[1],'seal_capsule',jsonb_build_object('group',group_id,'body','Own sealed capsule'));
  perform public.taino_extras(actors[3],'seal_capsule',jsonb_build_object('group',group_id,'body','Other sealed capsule'));
  payload := public.taino_privacy(actors[1],'export');
  assert payload::text like '%Own private message%' and payload::text like '%Own sealed capsule%', 'export omitted own data';
  assert payload::text not like '%Other private message%' and payload::text not like '%Other sealed capsule%', 'export leaked another user content';
  assert payload::text not like '%Other member%' and not (payload ?| array['pairs','assignments']), 'export exposed pair identities';
  assert public.taino_bootstrap(actors[1],group_id,null,false)->'account'->>'privacyAccepted' = 'true', 'bootstrap lost consent state';

  -- A used shared photo must be removed on account deletion, not kept in the group.
  insert into private.files(id,exchange_id,owner_id,kind,content_type,used) values(fixture_file,group_id,actors[1],'photo','image/jpeg',true);
  insert into private.trees(exchange_id,style) values(group_id,'album');
  insert into private.surprise_photos(exchange_id,position,file_id,caption) values(group_id,1,fixture_file,'Personal photo');
  perform private.remove_account(actors[1]);
  assert not exists(select 1 from private.surprise_photos p where p.file_id = fixture_file), 'deleted account photo is still shared';
  assert (select discard_after is not null from private.files f where f.id = fixture_file), 'deleted account photo not scheduled for cleanup';
  assert not exists(select 1 from private.messages where author = member_ids[1]), 'own messages survived deletion';
  assert exists(select 1 from private.messages where author = member_ids[2]), 'another user message was deleted';
  assert (select account_id is null and name = '—' and wishes = '{"items":[],"sizes":"","avoid":""}'::jsonb from private.members where id = member_ids[1]), 'profile not anonymized';
  delete from auth.users where id = actors[1];
  assert not exists(select 1 from private.privacy_consents where account_id = actors[1]), 'consent retained after account deletion';
  assert not has_function_privilege('authenticated','public.taino_privacy(uuid,text,text)','execute'), 'direct export RPC accessible';
  assert not has_function_privilege('anon','public.taino_guard(uuid,text,text,integer,integer,boolean)','execute'), 'quota RPC accessible';
end;
$$;
select 'Privacy and security assertions passed; fixtures rolled back' as result;
rollback;
