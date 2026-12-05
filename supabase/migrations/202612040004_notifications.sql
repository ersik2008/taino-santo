
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

create function public.taino_connect(token text, telegram_chat bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  account private.accounts;
begin
  select account_id into target from private.telegram_invites i where i.token = taino_connect.token and expires_at > clock_timestamp();
  if target is null or telegram_chat <= 0 then return 'expired'; end if;
  select * into account from private.accounts where id = target for update;
  if account.id is null or account.deleting then return 'expired'; end if;
  perform 1 from private.telegram_invites i where i.account_id = target and i.token = taino_connect.token and expires_at > clock_timestamp() for update;
  if not found then return 'expired'; end if;
  if account.chat_id is not null and account.chat_id <> telegram_chat then return 'linked'; end if;
  begin
    update private.accounts set chat_id = telegram_chat where id = target;
  exception when unique_violation then
    return 'linked';
  end;
  delete from private.telegram_invites where account_id = target;
  return account.locale;
end;
$$;

create function public.taino_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  tasks jsonb;
begin
  update private.notifications n set status = 'cancelled', lease = null, leased_until = null
  where n.status in ('pending','sending') and (n.expires_at <= clock_timestamp()
    or (n.event <> 'capsule' and exists(select 1 from private.exchanges e where e.id = n.exchange_id and e.archived_at is not null))
    or exists(select 1 from private.accounts a where a.id = n.account_id and a.deleting));
  with picked as (
    select n.id from private.notifications n join private.accounts account on account.id = n.account_id
    where (n.status = 'pending' or (n.status = 'sending' and n.leased_until <= clock_timestamp()))
      and n.due_at <= clock_timestamp() and account.chat_id is not null and not account.deleting
    order by n.due_at,n.id limit 5 for update of n skip locked
  ), claimed as (
    update private.notifications n set status = 'sending', attempts = attempts + 1, lease = gen_random_uuid(),
      leased_until = clock_timestamp() + interval '2 minutes' from picked p where n.id = p.id
    returning n.id,n.lease,n.attempts
  )
  select coalesce(jsonb_agg(to_jsonb(claimed)), '[]') into tasks from claimed;
  return tasks;
end;
$$;

create function public.taino_delivery(task bigint, claim uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('chatId',a.chat_id::text,'locale',a.locale,'event',n.event,'group',n.exchange_id,
    'section',case when n.event = 'capsule' then 'capsule' when n.event = 'message'
      then case when member.id = pair.giver then 'give' else 'get' end end)
  from private.notifications n join private.exchanges e on e.id = n.exchange_id join private.accounts a on a.id = n.account_id
  left join private.messages msg on msg.id = case when n.event = 'message' then split_part(n.dedupe,':',2)::bigint end
  left join private.assignments pair on pair.id = msg.assignment_id and pair.exchange_id = e.id
  left join private.members member on member.exchange_id = e.id and member.account_id = a.id
  where n.id = task and n.lease = claim and n.status = 'sending' and n.leased_until > now() and a.chat_id is not null and not a.deleting
    and (n.expires_at is null or n.expires_at > now()) and (n.event = 'capsule' or e.archived_at is null)
    and (n.event <> 'message' or member.id in (pair.giver,pair.recipient))
$$;

create function public.taino_finish(task bigint, claim uuid, outcome text, delay_seconds integer default 0) returns void
language sql security definer set search_path = '' as $$
  update private.notifications set status = case when outcome = 'retry' then 'pending' else outcome end,
    due_at = case when outcome = 'retry' then clock_timestamp() + make_interval(secs => greatest(delay_seconds,30)) else due_at end,
    lease = null, leased_until = null
  where id = task and lease = claim and status = 'sending' and outcome in ('sent','failed','retry','cancelled')
$$;

create function public.taino_discard_files() returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(id),'[]') from (
    select id from private.files where discard_after <= now()
      or (not used and created_at <= now() - interval '3 hours')
    order by created_at limit 30
  ) files
$$;

create function public.taino_files_discarded(files uuid[]) returns void
language sql security definer set search_path = '' as $$
  delete from private.files where id = any($1) and
    (discard_after <= now() or (not used and created_at <= now() - interval '3 hours'))
$$;

revoke all on function public.taino_connect(text,bigint), public.taino_claim(), public.taino_delivery(bigint,uuid),
  public.taino_finish(bigint,uuid,text,integer), public.taino_discard_files(), public.taino_files_discarded(uuid[]) from public, anon, authenticated;
grant execute on function public.taino_connect(text,bigint), public.taino_claim(), public.taino_delivery(bigint,uuid),
  public.taino_finish(bigint,uuid,text,integer), public.taino_discard_files(), public.taino_files_discarded(uuid[]) to service_role;

create function private.wake_telegram() returns void
language plpgsql security definer set search_path = '' as $$
declare
  url text;
  secret text;
begin
  if not exists(
    select 1 from private.notifications n join private.accounts a on a.id = n.account_id
    where (n.status = 'pending' or (n.status = 'sending' and n.leased_until <= now()))
      and (n.expires_at <= now() or (n.due_at <= now() and a.chat_id is not null))
  ) and not exists (
    select 1 from private.files where discard_after <= now() or (not used and created_at <= now() - interval '3 hours')
  ) then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'taino_telegram_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'taino_telegram_queue_secret';
  if url is not null and secret is not null then
    perform net.http_post(url := rtrim(url,'/') || '/jobs',
      headers := jsonb_build_object('Authorization','Bearer ' || secret), timeout_milliseconds := 120000);
  end if;
end;
$$;

select cron.schedule('taino-telegram-queue','* * * * *','select private.wake_telegram()');
