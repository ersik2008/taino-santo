create table private.telegram_logins (
  telegram_id bigint primary key check (telegram_id > 0),
  account_id uuid not null unique references auth.users(id) on delete cascade
);
alter table private.telegram_logins enable row level security;

-- Only the server may resolve a Telegram identity after verifying Telegram's signature.
create function public.taino_telegram_user(telegram_user bigint, candidate uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if telegram_user <= 0 then perform private.fail('auth'); end if;
  perform pg_advisory_xact_lock(telegram_user);
  select account_id into target from private.telegram_logins where telegram_id = telegram_user;
  if target is null then
    select id into target from private.accounts where chat_id = telegram_user and not deleting;
  end if;
  if target is null then
    select user_id into target from auth.identities
    where provider in ('custom:telegram','telegram')
      and (provider_id = telegram_user::text or identity_data->>'sub' = telegram_user::text)
    order by created_at limit 1;
  end if;
  if target is null and candidate is not null then
    select id into target from auth.users where id = candidate
      and raw_app_meta_data->>'telegram_user_id' = telegram_user::text;
  end if;
  if target is null then
    select id into target from auth.users where raw_app_meta_data->>'telegram_user_id' = telegram_user::text
    order by created_at limit 1;
  end if;
  if target is not null then
    perform private.account_for(target,true);
    insert into private.telegram_logins values(telegram_user,target) on conflict do nothing;
  end if;
  return target;
end;
$$;

create function public.taino_telegram_enable(telegram_user bigint, actor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from private.telegram_logins where telegram_id = telegram_user and account_id = actor)
    then perform private.fail('forbidden'); end if;
  update private.accounts set chat_id = telegram_user where id = actor and not deleting;
  return found;
end;
$$;

-- Safe bot dashboard. It never includes assignments, wishlists or private messages.
create function public.taino_telegram_dashboard(telegram_user bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target uuid; language text;
begin
  target := public.taino_telegram_user(telegram_user);
  if target is null then return null; end if;
  select locale into language from private.accounts where id = target and not deleting;
  if not found then return null; end if;
  return jsonb_build_object('locale',language,'groups',coalesce((
    select jsonb_agg(value order by created_at desc) from (
      select e.created_at,jsonb_build_object('id',e.id,'title',e.title,'code',e.code,
        'phase',case when e.archived_at is not null then 'archive' when e.countdown_until is null then 'lobby'
          when e.countdown_until > now() then 'countdown' when e.handoff_at > now() then 'preparation' else 'handoff' end,
        'budget',e.budget,'currency',e.currency,'drawAt',e.draw_at,'handoffAt',e.handoff_at,'zone',e.zone,
        'ready',m.ready,'organizer',e.organizer = m.id,'capacity',e.capacity,
        'members',(select count(*) from private.members where exchange_id = e.id),
        'readyCount',(select count(*) from private.members where exchange_id = e.id and ready),
        'purchased',(select count(*) from private.assignments where exchange_id = e.id and purchased),
        'received',(select count(*) from private.assignments where exchange_id = e.id and received)) as value
      from private.exchanges e join private.members m on m.exchange_id = e.id and m.account_id = target
      order by e.created_at desc limit 12
    ) groups
  ),'[]'));
end;
$$;

revoke all on function public.taino_telegram_user(bigint,uuid),public.taino_telegram_enable(bigint,uuid),
  public.taino_telegram_dashboard(bigint) from public,anon,authenticated;
grant execute on function public.taino_telegram_user(bigint,uuid),public.taino_telegram_enable(bigint,uuid),
  public.taino_telegram_dashboard(bigint) to service_role;

create function public.taino_telegram_action(telegram_user bigint, action text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  target := public.taino_telegram_user(telegram_user);
  if target is null then perform private.fail('auth'); end if;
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
