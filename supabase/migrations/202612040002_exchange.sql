
create function private.account_for(actor uuid, update_lock boolean default false) returns private.accounts
language plpgsql set search_path = '' as $$
declare
  account private.accounts;
begin
  if update_lock then
    insert into private.accounts (id) values (actor) on conflict do nothing;
    select * into account from private.accounts where id = actor for update;
  else
    select * into account from private.accounts where id = actor;
  end if;
  if account.deleting then perform private.fail('account_deleting'); end if;
  return account;
end;
$$;

create function private.get_exchange(exchange_id uuid, update_lock boolean default false) returns private.exchanges
language plpgsql set search_path = '' as $$
declare
  g private.exchanges;
begin
  if update_lock then select * into g from private.exchanges where id = exchange_id for update;
  else select * into g from private.exchanges where id = exchange_id;
  end if;
  if g.id is null then perform private.fail('not_found'); end if;
  return g;
end;
$$;

create function private.get_member(g private.exchanges, actor uuid) returns private.members
language plpgsql stable set search_path = '' as $$
declare
  member private.members;
begin
  select * into member from private.members m where m.exchange_id = g.id and m.account_id = actor;
  if member.id is null then perform private.fail('not_found'); end if;
  return member;
end;
$$;

create function private.get_assignment(actor private.members, direction text) returns private.assignments
language plpgsql stable set search_path = '' as $$
declare
  p private.assignments;
begin
  if actor.opened_at is null then perform private.fail('sealed'); end if;
  select * into p from private.assignments
  where exchange_id = actor.exchange_id and (case when direction = 'give' then giver else recipient end) = actor.id;
  if p.id is null then perform private.fail('not_found'); end if;
  return p;
end;
$$;

create function private.organizer_only(g private.exchanges, member private.members) returns void
language plpgsql stable set search_path = '' as $$
begin
  if g.organizer is distinct from member.id then perform private.fail('forbidden'); end if;
end;
$$;

create function private.check_schedule(input jsonb) returns void
language plpgsql stable set search_path = '' as $$
begin
  if (input->>'budget')::numeric <= 0 or (input->>'capacity')::integer not between 3 and 64
    or (input->>'handoffAt')::timestamptz <= (input->>'drawAt')::timestamptz
    or not exists (select 1 from pg_timezone_names where name = input->>'zone')
  then perform private.fail('schedule'); end if;
end;
$$;

create function private.enqueue(target private.exchanges, account uuid, event_name text, dedupe_key text, due timestamptz, expiry timestamptz default null)
returns void language sql set search_path = '' as $$
  insert into private.notifications(exchange_id,account_id,event,dedupe,due_at,expires_at)
  select target.id, account, event_name, dedupe_key, due, expiry where account is not null and (expiry is null or due < expiry)
  on conflict (dedupe) do nothing
$$;

create function public.taino_lobby(actor uuid, action text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g private.exchanges;
  member private.members;
  peer uuid;
  other uuid;
  total integer;
  waiting integer;
  now_at timestamptz;
  p private.assignments;
  message_id bigint;
  direction text := input->>'direction';
begin
  if action = 'invite' then
    select * into g from private.exchanges where code = input->>'code' and organizer is not null;
    if g.id is null then perform private.fail('invalid_invite'); end if;
    if actor is not null then
      perform private.account_for(actor);
      select * into member from private.members where exchange_id = g.id and account_id = actor;
    end if;
    select count(*) into total from private.members where exchange_id = g.id;
    return jsonb_build_object('title',g.title,'code',g.code,'id',case when member.id is not null then g.id end,
      'status',case when member.id is not null then 'member' when g.countdown_until is not null then 'started'
        when total >= g.capacity then 'full' else 'open' end);
  end if;

  if actor is null then perform private.fail('auth'); end if;
  perform private.account_for(actor, action not in ('list','state','chat'));
  if action = 'list' then
    return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'archived',e.archived_at is not null)
      order by e.created_at desc) from private.exchanges e join private.members m on m.exchange_id = e.id where m.account_id = actor), '[]');
  elsif action = 'create' then
    perform private.check_schedule(input);
    loop
      insert into private.exchanges (code,title,budget,currency,draw_at,handoff_at,zone,capacity,details)
      values (lpad(floor(random() * 1000000)::integer::text,6,'0'),input->>'title',(input->>'budget')::numeric,
        input->>'currency',(input->>'drawAt')::timestamptz,(input->>'handoffAt')::timestamptz,input->>'zone',
        (input->>'capacity')::integer,input->>'details')
      on conflict (code) do nothing returning * into g;
      exit when g.id is not null;
    end loop;
    insert into private.members (exchange_id,account_id,name,avatar)
    values (g.id,actor,input->>'name',input->>'avatar') returning * into member;
    update private.exchanges set organizer = member.id where id = g.id;
    return jsonb_build_object('id',g.id);
  elsif action = 'join' then
    select * into g from private.exchanges where code = input->>'code' and organizer is not null for update;
    if g.id is null then perform private.fail('invalid_invite'); end if;
    if exists(select 1 from private.members where exchange_id = g.id and account_id = actor) then
      return jsonb_build_object('id',g.id);
    end if;
    if g.countdown_until is not null or g.archived_at is not null then perform private.fail('already_started'); end if;
    if (select count(*) from private.members where exchange_id = g.id) >= g.capacity then perform private.fail('full'); end if;
    insert into private.members (exchange_id,account_id,name,avatar)
    values(g.id,actor,input->>'name',input->>'avatar');
    return jsonb_build_object('id',g.id);
  end if;

  g := private.get_exchange((input->>'group')::uuid, action not in ('state','chat'));
  member := private.get_member(g,actor);
  now_at := clock_timestamp();

  if action = 'state' then return private.exchange_view(g,member); end if;
  if action = 'chat' then return private.chat_view(private.get_assignment(member,direction),direction = 'give',member,true); end if;
  if action = 'draw_input' or action = 'draw_commit' then
    perform private.organizer_only(g,member);
    if g.countdown_until is not null then return jsonb_build_object('countdownUntil',g.countdown_until); end if;
    if g.archived_at is not null then perform private.fail('archived'); end if;
    if now_at < g.draw_at then perform private.fail('draw_early'); end if;
    select count(*), count(*) filter (where not ready) into total, waiting from private.members where exchange_id = g.id and account_id is not null;
    if total <> g.capacity or waiting <> 0 then perform private.fail('draw_wait'); end if;
    if action = 'draw_input' then
      return jsonb_build_object('members',(select jsonb_agg(id) from private.members where exchange_id = g.id and account_id is not null),
        'exclusions',coalesce((select jsonb_agg(jsonb_build_array(first_id,second_id)) from private.exclusions where exchange_id = g.id),'[]'));
    end if;
    if jsonb_array_length(input->'pairs') <> total or exists(
      select 1 from jsonb_to_recordset(input->'pairs') as x(giver uuid, recipient uuid)
      left join private.members a on a.exchange_id = g.id and a.id = x.giver and a.account_id is not null
      left join private.members b on b.exchange_id = g.id and b.id = x.recipient and b.account_id is not null
      left join private.exclusions e on e.exchange_id = g.id and e.first_id = least(x.giver,x.recipient) and e.second_id = greatest(x.giver,x.recipient)
      where a.id is null or b.id is null or x.giver = x.recipient or e.first_id is not null
    ) or (select count(distinct x.giver) <> total or count(distinct x.recipient) <> total
      from jsonb_to_recordset(input->'pairs') as x(giver uuid, recipient uuid)) then perform private.fail('draw_changed'); end if;
    insert into private.assignments (exchange_id,giver,recipient)
    select g.id,x.giver,x.recipient from jsonb_to_recordset(input->'pairs') as x(giver uuid, recipient uuid);
    update private.exchanges set countdown_until = now_at + interval '5 seconds' where id = g.id returning * into g;
    perform private.enqueue(g,m.account_id,'draw','draw:' || g.id || ':' || m.id,g.countdown_until)
    from private.members m where m.exchange_id = g.id;
    perform private.enqueue(g,m.account_id,'handoff','handoff:' || g.id || ':' || m.id,greatest(now_at,g.handoff_at - interval '24 hours'),g.handoff_at)
    from private.members m where m.exchange_id = g.id;
    return jsonb_build_object('countdownUntil',g.countdown_until);
  end if;

  if action = 'see' then
    p := private.get_assignment(member,direction);
    if direction = 'give' then
      update private.assignments set giver_seen = greatest(giver_seen,coalesce((select max(id) from private.messages where assignment_id = p.id and id <= (input->>'message')::bigint),0)),
        wishes_seen = case when (input->>'wishes')::boolean then now_at else wishes_seen end where id = p.id;
    else
      update private.assignments set recipient_seen = greatest(recipient_seen,coalesce((select max(id) from private.messages where assignment_id = p.id and id <= (input->>'message')::bigint),0))
      where id = p.id;
    end if;
    return '{}'::jsonb;
  end if;
  if g.archived_at is not null and action <> 'open' then perform private.fail('archived'); end if;

  case action
    when 'profile' then
      update private.members set name = input->>'name', avatar = input->>'avatar' where id = member.id;
    when 'wishes' then
      update private.members set wishes = input->'wishes', wishes_at = now_at where id = member.id and wishes is distinct from input->'wishes';
    when 'details' then
      perform private.organizer_only(g,member);
      update private.exchanges set details = input->>'details' where id = g.id;
    when 'ready', 'remove', 'leave', 'schedule', 'exclusion' then
      if g.countdown_until is not null then perform private.fail('already_started'); end if;
      if action = 'ready' then
        update private.members set ready = (input->>'ready')::boolean where id = member.id;
      elsif action = 'leave' then
        if g.organizer = member.id then perform private.fail('forbidden'); end if;
        delete from private.members where id = member.id;
      else
        perform private.organizer_only(g,member);
        if action = 'remove' then
          delete from private.members where exchange_id = g.id and id = (input->>'member')::uuid and id <> member.id;
        elsif action = 'schedule' then
          perform private.check_schedule(input);
          if (select count(*) from private.members where exchange_id = g.id) > (input->>'capacity')::integer then perform private.fail('capacity'); end if;
          update private.exchanges set title = input->>'title', budget = (input->>'budget')::numeric, currency = input->>'currency',
            draw_at = (input->>'drawAt')::timestamptz, handoff_at = (input->>'handoffAt')::timestamptz, zone = input->>'zone',
            capacity = (input->>'capacity')::integer where id = g.id;
        else
          peer := least((input->>'first')::uuid,(input->>'second')::uuid);
          other := greatest((input->>'first')::uuid,(input->>'second')::uuid);
          if peer = other or (select count(*) from private.members where exchange_id = g.id and id in (peer,other)) <> 2
            then perform private.fail('invalid_input'); end if;
          if (input->>'enabled')::boolean then
            insert into private.exclusions values(g.id,peer,other) on conflict do nothing;
          else
            delete from private.exclusions where exchange_id = g.id and first_id = peer and second_id = other;
          end if;
        end if;
      end if;
    when 'open' then
      if g.countdown_until is null or now_at < g.countdown_until then perform private.fail('sealed'); end if;
      update private.members set opened_at = now_at where id = member.id and opened_at is null;
    when 'message', 'purchased', 'received', 'consent' then
      p := private.get_assignment(member,case when action = 'purchased' then 'give' when action = 'received' then 'get' else direction end);
      if action = 'purchased' then
        update private.assignments set purchased = true where id = p.id;
      elsif action = 'received' then
        update private.assignments set received = true where id = p.id;
      elsif action = 'consent' then
        if now_at < g.handoff_at then perform private.fail('handoff_early'); end if;
        if direction = 'give' then update private.assignments set giver_consent = (input->>'agree')::boolean where id = p.id;
        else update private.assignments set recipient_consent = (input->>'agree')::boolean where id = p.id;
        end if;
      else
        select account_id into peer from private.members where id = case when direction = 'give' then p.recipient else p.giver end;
        if peer is null then perform private.fail('peer_unavailable'); end if;
        insert into private.messages (assignment_id,author,nonce,body) values (p.id,member.id,(input->>'nonce')::uuid,input->>'body')
        on conflict do nothing returning id into message_id;
        if message_id is not null then perform private.enqueue(g,peer,'message','message:' || message_id,now_at); end if;
      end if;
    when 'archive' then
      perform private.organizer_only(g,member);
      if g.countdown_until is null or now_at < greatest(g.handoff_at,g.countdown_until) then perform private.fail('handoff_early'); end if;
      select count(*) into waiting from private.assignments where exchange_id = g.id and not received;
      if (input->>'confirmedMissing')::integer is distinct from waiting and waiting > 0 then
        return jsonb_build_object('missing',waiting);
      end if;
      update private.exchanges set archived_at = now_at where id = g.id;
      update private.notifications set status = 'cancelled', lease = null, leased_until = null
      where exchange_id = g.id and event <> 'capsule' and status in ('pending','sending');
    else perform private.fail('invalid_input');
  end case;
  return '{}'::jsonb;
end;
$$;

revoke all on function public.taino_lobby(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.taino_lobby(uuid,text,jsonb) to service_role;
