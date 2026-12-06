begin;
set local plpgsql.check_asserts = on;

do $$
declare
  fixture jsonb := '{"items":[
    {"title":"Headphones","estimatedPrice":12000,"priceCurrency":"KZT"},
    {"title":"Book","estimatedPrice":3000,"priceCurrency":"KZT","link":"https://kaspi.kz/","linkMatches":true,"linkQuote":{"amount":5000,"title":"Book"}},
    {"title":"Board game","estimatedPrice":3000,"priceCurrency":"KZT","link":"https://kaspi.kz/","linkMatches":true,"linkQuote":{"amount":15000,"title":"Board game"}},
    {"title":"iPhone","estimatedPrice":3000,"priceCurrency":"KZT","marketPrice":400000},
    {"title":"A gift","estimatedPrice":3000,"priceCurrency":"KZT"},
    {"title":"iPhone","estimatedPrice":3000,"priceCurrency":"KZT","link":"https://kaspi.kz/","linkMatches":false,"linkQuote":{"amount":3000,"title":"iPhone case"}},
    {"title":"Old item"},
    {"title":"Tea","estimatedPrice":500,"priceCurrency":"KZT","marketPrice":4000}
  ],"sizes":"private sizes","avoid":"private avoid"}';
  actors uuid[];
  members uuid[];
  options jsonb;
  group_id uuid;
  invite text;
  review jsonb;
  items jsonb;
  pairs jsonb;
  change jsonb;
  pos integer;
begin
  assert not has_function_privilege('authenticated', 'public.taino_save_wishes(uuid,uuid,text,jsonb)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.taino_replace_exclusion(uuid,jsonb)', 'EXECUTE');
  select array_agg(gen_random_uuid()) into actors from generate_series(1,3);
  insert into auth.users(id) select unnest(actors);
  options := jsonb_build_object('title','Budget fixture','budget',5000,'currency','KZT',
    'drawAt',now() - interval '1 hour','handoffAt',now() + interval '7 days','zone','UTC',
    'capacity',3,'details','','name','Organizer','avatar','fox');
  group_id := (public.taino_lobby(actors[1],'create',options)->>'id')::uuid;
  options := options || jsonb_build_object('group',group_id);
  select code into invite from private.exchanges where id = group_id;
  for pos in 2..3 loop
    perform public.taino_lobby(actors[pos],'join',jsonb_build_object('code',invite,'name','Member ' || pos,'avatar','fox'));
  end loop;
  select array_agg(m.id order by a.pos) into members from unnest(actors) with ordinality a(id,pos)
    join private.members m on m.account_id = a.id and m.exchange_id = group_id;

  perform public.taino_save_wishes(actors[2],group_id,'KZT',fixture);
  items := public.taino_lobby(actors[2],'state',options)#>'{self,wishes,items}';
  assert (select array_agg(item->>'status' order by n) from jsonb_array_elements(items) with ordinality r(item,n)) =
    array['over_budget','within_budget','over_budget','over_budget','unconfirmed','unconfirmed','unconfirmed','unconfirmed'];
  assert (items->5->>'linkMismatch')::boolean;
  review := public.taino_lobby(actors[1],'state',options)#>'{wishReview,0}';
  assert review->>'member' = members[2]::text and review#>>'{items,1,status}' = 'within_budget';
  assert not (review->'items'->1 ?| array['link','note']) and not (review ?| array['sizes','avoid','giver','recipient']);
  assert public.taino_lobby(actors[3],'state',options)->'wishReview' = 'null';
  perform public.taino_lobby(actors[1],'schedule',options || '{"budget":4999}');
  assert public.taino_lobby(actors[2],'state',options)#>>'{self,wishes,items,1,status}' = 'over_budget';
  perform public.taino_lobby(actors[1],'schedule',options || '{"currency":"USD"}');
  items := public.taino_lobby(actors[2],'state',options)#>'{self,wishes,items}';
  assert items->1->>'status' = 'unconfirmed' and items->1->'estimatedPrice' = 'null';
  begin
    perform public.taino_save_wishes(actors[2],group_id,'KZT',fixture);
    raise exception 'stale currency allowed';
  exception when sqlstate 'P0001' then if sqlerrm <> 'wish_currency_changed' then raise; end if; end;
  perform public.taino_lobby(actors[1],'schedule',options);

  change := jsonb_build_object('group',group_id,'first',members[1],'second',members[2],'enabled',true);
  perform public.taino_lobby(actors[1],'exclusion',change);
  change := change || jsonb_build_object('second',members[3], 'replaces',jsonb_build_object('first',members[2],'second',members[1]));
  begin
    perform public.taino_replace_exclusion(actors[2],change);
    raise exception 'non-organizer edited an exclusion';
  exception when sqlstate 'P0001' then if sqlerrm <> 'forbidden' then raise; end if; end;
  begin
    perform public.taino_replace_exclusion(actors[1],change || jsonb_build_object('second',gen_random_uuid()));
    raise exception 'invalid exclusion replaced an existing one';
  exception when sqlstate 'P0001' then if sqlerrm <> 'invalid_input' then raise; end if; end;
  assert exists(select 1 from private.exclusions where exchange_id = group_id
    and first_id = least(members[1],members[2]) and second_id = greatest(members[1],members[2]));
  perform public.taino_replace_exclusion(actors[1],change);
  assert (select count(*) from private.exclusions where exchange_id = group_id) = 1;
  assert exists(select 1 from private.exclusions where exchange_id = group_id
    and first_id = least(members[1],members[3]) and second_id = greatest(members[1],members[3]));

  for pos in 1..3 loop
    perform public.taino_lobby(actors[pos],'ready',options || '{"ready":true}');
  end loop;
  select jsonb_agg(jsonb_build_object('giver',members[n],'recipient',members[n % 3 + 1])) into pairs from generate_series(1,3) n;
  begin
    perform public.taino_lobby(actors[1],'draw_commit',options || jsonb_build_object('pairs',pairs));
    raise exception 'draw ignored mutual exclusion';
  exception when sqlstate 'P0001' then if sqlerrm <> 'draw_changed' then raise; end if; end;
  assert not exists (select 1 from private.assignments where exchange_id = group_id);
  perform public.taino_lobby(actors[1],'exclusion',change || '{"enabled":false}');
  perform public.taino_lobby(actors[1],'draw_commit',options || jsonb_build_object('pairs',pairs));
  update private.exchanges set countdown_until = now() - interval '1 minute' where id = group_id;
  perform public.taino_lobby(actors[1],'open',options);
  assert public.taino_lobby(actors[1],'chat',options || '{"direction":"give"}')#>>'{wishes,items,1,status}' = 'within_budget';
  assert public.taino_lobby(actors[1],'chat',options || '{"direction":"get"}')->'wishes' = 'null';
end;
$$;

rollback;
