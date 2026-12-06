-- Wishlist evidence is written by the web backend. Compute status against the current group budget on every read.
create function private.wish_items(wishes jsonb, budget numeric, currency text, review boolean default false)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    case when review then jsonb_build_object('title', item->>'title', 'hasLink', coalesce(item->>'link', '') <> '')
      else item - 'priceCurrency' - 'linkMatches' end ||
    jsonb_build_object('estimatedPrice', estimate, 'linkQuote', quote, 'marketPrice', market,
      'linkMismatch', quote is not null and not matches,
      'status', case
        when greatest(estimate, linked, market) > budget then 'over_budget'
        when estimate is null or greatest(linked, market) is null
          or (coalesce(item->>'link', '') <> '' and not matches)
          or estimate * 2 < greatest(linked, market) then 'unconfirmed'
        else 'within_budget' end)
    order by position), '[]'::jsonb)
  from jsonb_array_elements(wishes->'items') with ordinality as rows(item, position)
  cross join lateral (
    select case when item->>'priceCurrency' = currency then (item->>'estimatedPrice')::numeric end as estimate,
      case when item->>'priceCurrency' = currency then nullif(item->'linkQuote', 'null') end as quote,
      case when item->>'priceCurrency' = currency then (item->>'marketPrice')::numeric end as market,
      coalesce(item->>'priceCurrency' = currency and (item->>'linkMatches')::boolean, false) as matches
  ) evidence
  cross join lateral (select case when matches then (quote->>'amount')::numeric end as linked) checked
$$;

create function public.taino_save_wishes(actor uuid, target_group uuid, currency text, wishes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g private.exchanges;
  member private.members;
begin
  if actor is null then perform private.fail('auth'); end if;
  perform private.account_for(actor, true);
  g := private.get_exchange(target_group, true);
  member := private.get_member(g, actor);
  if g.archived_at is not null then perform private.fail('archived'); end if;
  if currency is distinct from g.currency then perform private.fail('wish_currency_changed'); end if;
  update private.members m set wishes = taino_save_wishes.wishes, wishes_at = clock_timestamp()
    where m.id = member.id and m.wishes is distinct from taino_save_wishes.wishes;
  return '{}'::jsonb;
end;
$$;

create function public.taino_replace_exclusion(actor uuid, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g private.exchanges;
  member private.members;
  old_first uuid := (input->'replaces'->>'first')::uuid;
  old_second uuid := (input->'replaces'->>'second')::uuid;
  new_first uuid := (input->>'first')::uuid;
  new_second uuid := (input->>'second')::uuid;
begin
  if actor is null then perform private.fail('auth'); end if;
  perform private.account_for(actor, true);
  g := private.get_exchange((input->>'group')::uuid, true);
  member := private.get_member(g, actor);
  perform private.organizer_only(g, member);
  if not exists (select 1 from private.exclusions e where e.exchange_id = g.id
      and e.first_id = least(old_first, old_second) and e.second_id = greatest(old_first, old_second)) then
    perform private.fail('exclusion_changed');
  end if;
  if exists (select 1 from private.exclusions e where e.exchange_id = g.id
      and e.first_id = least(new_first, new_second) and e.second_id = greatest(new_first, new_second)) then
    perform private.fail('exclusion_changed');
  end if;
  perform public.taino_lobby(actor, 'exclusion', jsonb_build_object(
    'group', g.id, 'first', old_first, 'second', old_second, 'enabled', false));
  return public.taino_lobby(actor, 'exclusion', input || '{"enabled":true}'::jsonb);
end;
$$;

revoke all on function public.taino_save_wishes(uuid,uuid,text,jsonb), public.taino_replace_exclusion(uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.taino_save_wishes(uuid,uuid,text,jsonb), public.taino_replace_exclusion(uuid,jsonb) to service_role;

create or replace function private.chat_view(p private.assignments, outgoing boolean, member private.members, full_history boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'person', case when outgoing or (p.giver_consent and p.recipient_consent and now() >= g.handoff_at)
      then private.profile(peer) else jsonb_build_object('available',peer.account_id is not null) end,
    'wishes', case when outgoing and peer.account_id is not null then peer.wishes || jsonb_build_object(
      'items',private.wish_items(peer.wishes,g.budget,g.currency)) end,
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

create or replace function private.exchange_view(g private.exchanges, member private.members)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',g.id,'title',g.title,'code',case when member.id = g.organizer or g.countdown_until is null then g.code end,
    'budget',g.budget,'currency',g.currency,'drawAt',g.draw_at,'handoffAt',g.handoff_at,'zone',g.zone,'capacity',g.capacity,
    'details',g.details,'now',clock_timestamp(),'countdownUntil',g.countdown_until,'archivedAt',g.archived_at,
    'phase',case when g.archived_at is not null then 'archive' when g.countdown_until is null then 'lobby'
      when now() < g.countdown_until then 'countdown' when now() < g.handoff_at then 'preparation' else 'handoff' end,
    'organizer',coalesce(member.id = g.organizer,false),
    'self',private.profile(member) || jsonb_build_object('id',member.id,'ready',member.ready,'opened',member.opened_at is not null,'wishes',
      member.wishes || jsonb_build_object('items',private.wish_items(member.wishes,g.budget,g.currency))),
    'wishReview',case when member.id = g.organizer then coalesce((
      select jsonb_agg(jsonb_build_object('member',p.id,'items',private.wish_items(p.wishes,g.budget,g.currency,true))
        order by p.joined_at,p.id)
      from private.members p where p.exchange_id = g.id and p.account_id is not null and p.id <> member.id
        and jsonb_array_length(p.wishes->'items') > 0
    ), '[]') end,
    'people',coalesce((select jsonb_agg(private.profile(p) || jsonb_build_object('id',p.id,'ready',p.ready,'organizer',p.id = g.organizer)
      order by p.joined_at,p.id) from private.members p where p.exchange_id = g.id), '[]'),
    'exclusions',case when member.id = g.organizer and g.countdown_until is null then coalesce(
      (select jsonb_agg(jsonb_build_array(e.first_id,e.second_id)) from private.exclusions e where e.exchange_id = g.id), '[]') end,
    'progress',case when member.id = g.organizer and g.countdown_until is not null then (
      select jsonb_build_object('purchased',count(*) filter(where p.purchased),'received',count(*) filter(where p.received),'total',count(*))
      from private.assignments p where p.exchange_id = g.id) end,
    'give',case when member.opened_at is not null then (select private.chat_view(p,true,member,false) from private.assignments p where p.exchange_id = g.id and p.giver = member.id) end,
    'get',case when member.opened_at is not null then (select private.chat_view(p,false,member,false) from private.assignments p where p.exchange_id = g.id and p.recipient = member.id) end,
    'tree',(select jsonb_build_object('opened',t.opened_at is not null,
      'tasks',(select jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'done',x.done) order by x.position) from private.tasks x where x.exchange_id = g.id),
      'style',case when t.opened_at is not null or member.id = g.organizer then t.style end,
      'photos',case when t.opened_at is not null or member.id = g.organizer then (
        select jsonb_agg(jsonb_build_object('id',f.file_id,'caption',f.caption) order by f.position) from private.surprise_photos f where f.exchange_id = g.id
      ) end) from private.trees t where t.exchange_id = g.id)
  )
$$;
