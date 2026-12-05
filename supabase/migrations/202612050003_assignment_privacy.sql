-- Enforce pair ownership again at the final projection, including internal callers.
create or replace function private.chat_view(p private.assignments, outgoing boolean, member private.members, full_history boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'person', case when outgoing or (p.giver_consent and p.recipient_consent and now() >= g.handoff_at)
      then private.profile(peer) else jsonb_build_object('available',peer.account_id is not null) end,
    'wishes', case when outgoing and peer.account_id is not null then peer.wishes end,
    'wishesChanged', outgoing and peer.wishes_at is not null and peer.wishes_at > g.countdown_until - interval '5 seconds'
      and (p.wishes_seen is null or peer.wishes_at > p.wishes_seen),
    'purchased', case when outgoing then p.purchased end,
    'received', case when not outgoing then p.received end,
    'consent', case when outgoing then p.giver_consent else p.recipient_consent end,
    'unread', (select count(*) from private.messages m where m.assignment_id = p.id and m.author <> member.id
      and m.id > case when outgoing then p.giver_seen else p.recipient_seen end),
    'messages', case when full_history then (
      select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'mine',m.author = member.id,'body',m.body,'sentAt',m.sent_at) order by m.id), '[]')
      from private.messages m where m.assignment_id = p.id
    ) end,
    'capsule', (select jsonb_build_object('opensAt', c.opens_at, 'available', not outgoing and c.opens_at <= now()) from private.capsules c where c.assignment_id = p.id)
  )
  from private.exchanges g
  join private.members viewer on viewer.exchange_id = g.id and viewer.id = member.id and viewer.account_id = member.account_id
  join private.members peer on peer.exchange_id = g.id and peer.id = case when outgoing then p.recipient else p.giver end
  where g.id = p.exchange_id and member.exchange_id = g.id
    and viewer.id = case when outgoing then p.giver else p.recipient end
    and viewer.opened_at is not null and g.countdown_until <= now()
$$;

create or replace function private.get_assignment(actor private.members, direction text) returns private.assignments
language plpgsql stable set search_path = '' as $$
declare
  p private.assignments;
  viewer private.members;
begin
  if direction is null or direction not in ('give','get') then perform private.fail('invalid_input'); end if;
  select * into viewer from private.members
    where id = actor.id and exchange_id = actor.exchange_id and account_id = actor.account_id;
  if viewer.id is null then perform private.fail('not_found'); end if;
  if viewer.opened_at is null or not exists (
    select 1 from private.exchanges where id = viewer.exchange_id and countdown_until <= now()
  ) then perform private.fail('sealed'); end if;
  select * into p from private.assignments
    where exchange_id = viewer.exchange_id and (case when direction = 'give' then giver else recipient end) = viewer.id;
  if p.id is null then perform private.fail('not_found'); end if;
  return p;
end;
$$;
