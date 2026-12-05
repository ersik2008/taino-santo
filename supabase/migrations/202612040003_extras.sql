
create function private.use_file(file uuid, actor uuid, g private.exchanges, expected_kind text) returns void
language plpgsql set search_path = '' as $$
begin
  update private.files set used = true
  where id = file and owner_id = actor and exchange_id = g.id and kind = expected_kind and not used
    and discard_after is null and created_at > now() - interval '2 hours';
  if not found then perform private.fail('invalid_file'); end if;
end;
$$;

create function private.remove_account(actor uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  g private.exchanges;
  member private.members;
  replacement uuid;
  filenames uuid[];
begin
  insert into private.accounts(id) values (actor) on conflict do nothing;
  perform 1 from private.accounts where id = actor for update;
  update private.accounts set deleting = true, chat_id = null where id = actor;
  delete from private.telegram_invites where account_id = actor;
  delete from private.notifications where account_id = actor;

  for g in
    select e.* from private.exchanges e join private.members m on m.exchange_id = e.id and m.account_id = actor order by e.id for update of e
  loop
    select * into member from private.members where exchange_id = g.id and account_id = actor;
    if g.organizer = member.id then
      select id into replacement from private.members
      where exchange_id = g.id and account_id is not null and id <> member.id order by joined_at,id limit 1;
      update private.exchanges set organizer = replacement, archived_at = case when replacement is null then coalesce(archived_at,now()) else archived_at end where id = g.id;
    end if;
    if g.countdown_until is null then
      delete from private.members where id = member.id;
    else
      delete from private.messages where author = member.id;
      with removed as (
        delete from private.capsules where assignment_id in (
          select id from private.assignments where exchange_id = g.id and (giver = member.id or recipient = member.id)
        ) returning file_id, assignment_id
      ), cancelled as (
        update private.notifications n set status = 'cancelled', lease = null, leased_until = null from removed r
        where n.dedupe = 'capsule:' || r.assignment_id and n.status in ('pending','sending') returning n.id
      )
      update private.files f set discard_after = greatest(now(), f.created_at + interval '2 hours'), owner_id = actor
      from removed r where r.file_id = f.id;
      update private.members set account_id = null, name = '—', avatar = '', wishes = '{"items":[],"sizes":"","avoid":""}', wishes_at = null
      where id = member.id;
    end if;
  end loop;

  update private.files set discard_after = greatest(now(), created_at + interval '2 hours')
  where owner_id = actor and not used and discard_after is null;
  select array_agg(id) into filenames from private.files where owner_id = actor and discard_after is not null;
  return jsonb_build_object('files',coalesce(to_jsonb(filenames),'[]'));
end;
$$;

create function public.taino_extras(actor uuid, action text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g private.exchanges;
  member private.members;
  peer private.members;
  account private.accounts;
  p private.assignments;
  c private.capsules;
  tree private.trees;
  media private.files;
  file uuid;
  token text;
  opens timestamptz;
  photo jsonb;
  step integer;
begin
  if actor is null then perform private.fail('auth'); end if;
  if action = 'delete_account' then return private.remove_account(actor); end if;
  if action = 'account' then
    select * into account from private.accounts where id = actor;
    return jsonb_build_object('locale',coalesce(account.locale,'ru'),'linked',account.chat_id is not null);
  end if;
  account := private.account_for(actor, action not in ('open_capsule','read_file','check_upload'));
  if action = 'locale' then
    update private.accounts set locale = input->>'locale' where id = actor;
    return '{}'::jsonb;
  elsif action = 'telegram_link' then
    token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
    update private.accounts set locale = input->>'locale' where id = actor;
    insert into private.telegram_invites (token,account_id,expires_at) values(token,actor,now() + interval '15 minutes')
    on conflict (account_id) do update set token = excluded.token, expires_at = excluded.expires_at;
    return jsonb_build_object('token',token);
  elsif action = 'telegram_unlink' then
    update private.accounts set chat_id = null where id = actor;
    delete from private.telegram_invites where account_id = actor;
    return '{}'::jsonb;
  end if;
  g := private.get_exchange((input->>'group')::uuid, action not in ('open_capsule','read_file','check_upload'));
  member := private.get_member(g,actor);

  if action = 'open_capsule' then
    p := private.get_assignment(member,'get');
    select * into c from private.capsules where assignment_id = p.id;
    if c.assignment_id is null then perform private.fail('not_found'); end if;
    if c.opens_at > clock_timestamp() then perform private.fail('capsule_closed'); end if;
    select * into peer from private.members where id = p.giver;
    return jsonb_build_object('body',c.body,'file',c.file_id,
      'person',case when p.giver_consent and p.recipient_consent and clock_timestamp() >= g.handoff_at
        then private.profile(peer) else jsonb_build_object('available',peer.account_id is not null) end);
  elsif action = 'read_file' then
    select * into media from private.files where id = (input->>'file')::uuid and exchange_id = g.id and used and discard_after is null;
    if media.kind = 'audio' then
      p := private.get_assignment(member,'get');
      if not exists(select 1 from private.capsules where assignment_id = p.id and file_id = media.id and opens_at <= clock_timestamp())
        then perform private.fail('not_found'); end if;
    elsif media.kind = 'photo' then
      if not exists(select 1 from private.surprise_photos f join private.trees t using (exchange_id)
        where f.exchange_id = g.id and f.file_id = media.id and (t.opened_at is not null or member.id = g.organizer))
        then perform private.fail('not_found'); end if;
    else perform private.fail('not_found');
    end if;
    return jsonb_build_object('id',media.id,'contentType',media.content_type);
  elsif action = 'open_surprise' then
    select * into tree from private.trees where exchange_id = g.id;
    if tree.exchange_id is null then perform private.fail('not_found'); end if;
    if tree.opened_at is not null then return '{}'::jsonb; end if;
    if g.archived_at is not null then perform private.fail('archived'); end if;
    if exists(select 1 from private.tasks where exchange_id = g.id and not done) then perform private.fail('tree_incomplete'); end if;
    update private.trees set opened_at = clock_timestamp() where exchange_id = g.id;
    return '{}'::jsonb;
  end if;

  if g.archived_at is not null then perform private.fail('archived'); end if;

  case action
    when 'upload' then
      if input->>'contentType' = 'audio/wav' then
        p := private.get_assignment(member,'give');
        if not exists(select 1 from private.members where id = p.recipient and account_id is not null)
          then perform private.fail('peer_unavailable'); end if;
        if exists(select 1 from private.capsules where assignment_id = p.id) then perform private.fail('capsule_exists'); end if;
      else
        perform private.organizer_only(g,member);
        if exists(select 1 from private.trees where exchange_id = g.id) then perform private.fail('tree_exists'); end if;
      end if;
      if (select count(*) from private.files where owner_id = actor and not used and discard_after is null and created_at > now() - interval '2 hours') >= 48
        then perform private.fail('upload_failed'); end if;
      insert into private.files (exchange_id,owner_id,kind,content_type)
      values(g.id,actor,case when input->>'contentType' = 'audio/wav' then 'audio' else 'photo' end,input->>'contentType')
      returning id into file;
      return jsonb_build_object('id',file);
    when 'check_upload' then
      select * into media from private.files where id = (input->>'file')::uuid and exchange_id = g.id and owner_id = actor
        and kind = input->>'kind' and not used and discard_after is null and created_at > now() - interval '2 hours';
      if media.id is null then perform private.fail('invalid_file'); end if;
      return jsonb_build_object('contentType',media.content_type);
    when 'seal_capsule' then
      p := private.get_assignment(member,'give');
      select * into peer from private.members where id = p.recipient;
      if peer.account_id is null then perform private.fail('peer_unavailable'); end if;
      if exists(select 1 from private.capsules where assignment_id = p.id) then perform private.fail('capsule_exists'); end if;
      file := (input->>'file')::uuid;
      if file is not null then perform private.use_file(file,actor,g,'audio'); end if;
      opens := private.next_capsule_date(g.handoff_at,g.zone);
      insert into private.capsules (assignment_id,body,file_id,opens_at) values(p.id,input->>'body',file,opens);
      perform private.enqueue(g,peer.account_id,'capsule','capsule:' || p.id,opens);
    when 'launch_tree' then
      perform private.organizer_only(g,member);
      if exists(select 1 from private.trees where exchange_id = g.id) then perform private.fail('tree_exists'); end if;
      if jsonb_array_length(input->'photos') < 1 or jsonb_array_length(input->'tasks') < 1 then perform private.fail('invalid_input'); end if;
      insert into private.trees (exchange_id,style) values(g.id,input->>'style');
      insert into private.tasks (exchange_id,position,title)
        select g.id,ordinality::integer,title from jsonb_array_elements_text(input->'tasks') with ordinality as q(title,ordinality);
      for photo, step in select value, ordinality::integer from jsonb_array_elements(input->'photos') with ordinality loop
        file := (photo->>'id')::uuid;
        perform private.use_file(file,actor,g,'photo');
        insert into private.surprise_photos (exchange_id,position,file_id,caption) values(g.id,step,file,photo->>'caption');
      end loop;
    when 'complete_task' then
      perform private.organizer_only(g,member);
      update private.tasks set done = true where exchange_id = g.id and id = (input->>'task')::uuid;
      if not found then perform private.fail('not_found'); end if;
    else perform private.fail('invalid_input');
  end case;
  return '{}'::jsonb;
end;
$$;

revoke all on function public.taino_extras(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.taino_extras(uuid,text,jsonb) to service_role;
