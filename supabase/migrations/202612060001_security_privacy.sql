create table private.privacy_consents (
  account_id uuid primary key references auth.users(id) on delete cascade,
  version text not null,
  accepted_at timestamptz not null default now()
);
alter table private.privacy_consents enable row level security;

create table private.request_limits (
  subject text primary key check (subject ~ '^[a-f0-9]{64}$'),
  hits integer not null,
  expires_at timestamptz not null
);
alter table private.request_limits enable row level security;

create function public.taino_guard(actor uuid, scope text, subject text, max_hits integer, window_seconds integer, require_consent boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  count_hits integer;
  expiry timestamptz;
  now_at timestamptz := clock_timestamp();
begin
  if max_hits not between 1 and 1000 or window_seconds not between 1 and 86400
    or subject !~ '^[a-f0-9]{64}$' or char_length(scope) > 80 then perform private.fail('invalid_input'); end if;
  if require_consent and (actor is null or not exists (
    select 1 from private.privacy_consents c where c.account_id = actor and c.version = '2026-12-06'
  )) then perform private.fail('privacy_required'); end if;
  insert into private.request_limits as limits (subject,hits,expires_at)
  values(subject,1,now_at + make_interval(secs => window_seconds))
  on conflict on constraint request_limits_pkey do update
    set hits = case when limits.expires_at <= now_at then 1 else least(limits.hits + 1,max_hits + 1) end,
        expires_at = case when limits.expires_at <= now_at then now_at + make_interval(secs => window_seconds) else limits.expires_at end
  returning hits,expires_at into count_hits,expiry;
  return jsonb_build_object('allowed',count_hits <= max_hits,'retryAfter',greatest(1,ceil(extract(epoch from expiry - now_at))::integer));
end;
$$;

create function public.taino_privacy(actor uuid, action text, version text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account private.accounts;
begin
  if actor is null then perform private.fail('auth'); end if;
  if action = 'account' then
    select * into account from private.accounts where id = actor;
    return jsonb_build_object('locale',coalesce(account.locale,'ru'),'linked',account.chat_id is not null,
      'privacyAccepted',exists(select 1 from private.privacy_consents c where c.account_id = actor and c.version = '2026-12-06'));
  elsif action = 'accept' then
    if version is distinct from '2026-12-06' then perform private.fail('invalid_input'); end if;
    perform private.account_for(actor,true);
    insert into private.privacy_consents as consent(account_id,version) values(actor,version)
    on conflict (account_id) do update set version = excluded.version, accepted_at = now()
      where consent.version is distinct from excluded.version;
    return '{}'::jsonb;
  elsif action <> 'export' then perform private.fail('invalid_input'); end if;
  perform private.account_for(actor);
  return jsonb_build_object(
    'exportedAt',clock_timestamp(),
    'consent',(select jsonb_build_object('version',c.version,'acceptedAt',c.accepted_at) from private.privacy_consents c where c.account_id = actor),
    'account',(select jsonb_build_object('locale',a.locale,'notificationsEnabled',a.chat_id is not null) from private.accounts a where a.id = actor),
    'groups',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'name',m.name,'avatar',m.avatar,
      'wishes',m.wishes,'joinedAt',m.joined_at,'ready',m.ready)) from private.members m join private.exchanges e on e.id = m.exchange_id
      where m.account_id = actor),'[]'),
    'messages',coalesce((select jsonb_agg(jsonb_build_object('group',m.exchange_id,'body',msg.body,'sentAt',msg.sent_at)
      order by msg.id) from private.messages msg join private.members m on m.id = msg.author where m.account_id = actor),'[]'),
    'capsules',coalesce((select jsonb_agg(jsonb_build_object('group',m.exchange_id,'body',c.body,'file',c.file_id,'opensAt',c.opens_at))
      from private.capsules c join private.assignments p on p.id = c.assignment_id join private.members m on m.id = p.giver where m.account_id = actor),'[]'),
    'uploads',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'group',f.exchange_id,'kind',f.kind,'createdAt',f.created_at))
      from private.files f where f.owner_id = actor and f.discard_after is null),'[]'));
end;
$$;

revoke all on function public.taino_guard(uuid,text,text,integer,integer,boolean),public.taino_privacy(uuid,text,text) from public,anon,authenticated;
grant execute on function public.taino_guard(uuid,text,text,integer,integer,boolean),public.taino_privacy(uuid,text,text) to service_role;

-- Only pseudonymous rate keys are retained; expired links and keys are removed hourly.
select cron.schedule('taino-security-cleanup','27 * * * *',
  'delete from private.request_limits where expires_at < now(); delete from private.telegram_invites where expires_at < now();');


-- Account deletion also removes the user's shared photos.
create or replace function private.remove_account(actor uuid) returns jsonb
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

  delete from private.surprise_photos where file_id in (select id from private.files where owner_id = actor);
  update private.files set discard_after = greatest(now(), created_at + interval '2 hours')
  where owner_id = actor and discard_after is null;
  select array_agg(id) into filenames from private.files where owner_id = actor and discard_after is not null;
  return jsonb_build_object('files',coalesce(to_jsonb(filenames),'[]'));
end;
$$;

-- One database round trip for initial account, group list and selected group.
create or replace function public.taino_bootstrap(actor uuid, target_group uuid default null, last_group uuid default null, home boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  groups jsonb := '[]';
  selected uuid := target_group;
  state jsonb := null;
  account jsonb;
begin
  if actor is null then perform private.fail('auth'); end if;
  account := public.taino_privacy(actor,'account');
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

create or replace function public.taino_telegram_action(telegram_user bigint, action text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  target := public.taino_telegram_user(telegram_user);
  if target is null then perform private.fail('auth'); end if;
  if action not in ('locale','ready','purchased','received') then perform private.fail('forbidden'); end if;
  if not (public.taino_guard(target,'bot-action',encode(sha256(convert_to('bot-action:' || target::text,'UTF8')),'hex'),60,60,false)->>'allowed')::boolean then perform private.fail('rate_limited'); end if;
  if action = 'locale' and input->>'locale' in ('ru','kk','en') then
    return public.taino_extras(target,'locale',input);
  elsif action in ('ready','purchased','received') then
    return public.taino_lobby(target,action,input);
  end if;
  perform private.fail('forbidden');
end;
$$;
revoke all on function public.taino_telegram_action(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.taino_telegram_action(bigint,text,jsonb) to service_role;
