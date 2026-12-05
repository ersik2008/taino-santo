
create schema private;
revoke all on schema private from public, anon, authenticated;

create table private.accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  locale text not null default 'ru' check (locale in ('ru','kk','en')),
  deleting boolean not null default false,
  chat_id bigint unique
);

create table private.exchanges (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{6}$'),
  title text not null check (char_length(title) between 1 and 80),
  budget numeric(12,2) not null check (budget > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  draw_at timestamptz not null,
  handoff_at timestamptz not null check (handoff_at > draw_at),
  zone text not null,
  capacity integer not null check (capacity between 3 and 64),
  organizer uuid,
  details text not null default '' check (char_length(details) <= 1000),
  countdown_until timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table private.members (
  id uuid primary key default gen_random_uuid(),
  exchange_id uuid not null references private.exchanges(id) on delete cascade,
  account_id uuid references private.accounts(id) on delete set null,
  name text not null check (char_length(name) between 1 and 50),
  avatar text not null,
  joined_at timestamptz not null default clock_timestamp(),
  ready boolean not null default false,
  opened_at timestamptz,
  wishes jsonb not null default '{"items":[],"sizes":"","avoid":""}',
  wishes_at timestamptz,
  unique (exchange_id, account_id),
  unique (exchange_id, id)
);

alter table private.exchanges add foreign key (id, organizer) references private.members(exchange_id, id) deferrable;

create table private.exclusions (
  exchange_id uuid not null,
  first_id uuid not null,
  second_id uuid not null,
  check (first_id < second_id),
  primary key (exchange_id, first_id, second_id),
  foreign key (exchange_id, first_id) references private.members(exchange_id, id) on delete cascade,
  foreign key (exchange_id, second_id) references private.members(exchange_id, id) on delete cascade
);

create table private.assignments (
  id uuid primary key default gen_random_uuid(),
  exchange_id uuid not null,
  giver uuid not null,
  recipient uuid not null,
  purchased boolean not null default false,
  received boolean not null default false,
  giver_consent boolean not null default false,
  recipient_consent boolean not null default false,
  giver_seen bigint not null default 0,
  recipient_seen bigint not null default 0,
  wishes_seen timestamptz,
  check (giver <> recipient),
  unique (exchange_id, giver),
  unique (exchange_id, recipient),
  foreign key (exchange_id, giver) references private.members(exchange_id, id) on delete cascade,
  foreign key (exchange_id, recipient) references private.members(exchange_id, id) on delete cascade
);

create table private.messages (
  id bigint generated always as identity primary key,
  assignment_id uuid not null references private.assignments(id) on delete cascade,
  author uuid not null references private.members(id) on delete cascade,
  nonce uuid not null,
  body text not null check (char_length(body) between 1 and 2000),
  sent_at timestamptz not null default clock_timestamp(),
  unique (assignment_id, author, nonce)
);
create index on private.messages (assignment_id, id desc);

create table private.files (
  id uuid primary key default gen_random_uuid(),
  exchange_id uuid not null references private.exchanges(id) on delete cascade,
  owner_id uuid references private.accounts(id) on delete set null,
  kind text not null check (kind in ('photo','audio')),
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp','audio/wav')),
  created_at timestamptz not null default clock_timestamp(),
  used boolean not null default false,
  discard_after timestamptz
);

create table private.capsules (
  assignment_id uuid primary key references private.assignments(id) on delete cascade,
  body text check (char_length(body) between 1 and 4000),
  file_id uuid unique references private.files(id) deferrable initially deferred,
  opens_at timestamptz not null,
  check (num_nonnulls(body, file_id) = 1)
);

create table private.trees (
  exchange_id uuid primary key references private.exchanges(id) on delete cascade,
  style text not null check (style in ('album','credits')),
  launched_at timestamptz not null default clock_timestamp(),
  opened_at timestamptz
);

create table private.tasks (
  id uuid primary key default gen_random_uuid(),
  exchange_id uuid not null references private.trees(exchange_id) on delete cascade,
  position integer not null,
  title text not null check (char_length(title) between 1 and 160),
  done boolean not null default false,
  unique (exchange_id, position)
);

create table private.surprise_photos (
  exchange_id uuid not null references private.trees(exchange_id) on delete cascade,
  position integer not null,
  file_id uuid not null unique references private.files(id) deferrable initially deferred,
  caption text not null check (char_length(caption) <= 140),
  primary key (exchange_id, position)
);

create table private.telegram_invites (
  token text primary key,
  account_id uuid not null unique references private.accounts(id) on delete cascade,
  expires_at timestamptz not null
);
create table private.notifications (
  id bigint generated always as identity primary key,
  exchange_id uuid not null references private.exchanges(id) on delete cascade,
  account_id uuid not null references private.accounts(id) on delete cascade,
  event text not null check (event in ('draw','message','handoff','capsule')),
  dedupe text not null unique,
  due_at timestamptz not null,
  expires_at timestamptz,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','cancelled')),
  attempts integer not null default 0,
  lease uuid,
  leased_until timestamptz
);
create index on private.notifications (due_at) where status in ('pending','sending');
create index on private.notifications (account_id) where status in ('pending','sending');

alter table private.accounts enable row level security;
alter table private.exchanges enable row level security;
alter table private.members enable row level security;
alter table private.exclusions enable row level security;
alter table private.assignments enable row level security;
alter table private.messages enable row level security;
alter table private.files enable row level security;
alter table private.capsules enable row level security;
alter table private.trees enable row level security;
alter table private.tasks enable row level security;
alter table private.surprise_photos enable row level security;
alter table private.telegram_invites enable row level security;
alter table private.notifications enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('taino-private','taino-private',false,5242880,array['image/jpeg','image/png','image/webp','audio/wav']);

create function private.fail(message text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using message = message, errcode = 'P0001';
end;
$$;

create function private.profile(person private.members) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', case when person.account_id is not null then person.name end,
    'avatar', case when person.account_id is not null then person.avatar end, 'available', person.account_id is not null)
$$;

create function private.chat_view(p private.assignments, outgoing boolean, member private.members, full_history boolean)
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
  from private.exchanges g join private.members peer on peer.id = case when outgoing then p.recipient else p.giver end
  where g.id = p.exchange_id
$$;

create function private.exchange_view(g private.exchanges, member private.members)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',g.id,'title',g.title,'code',case when member.id = g.organizer or g.countdown_until is null then g.code end,
    'budget',g.budget,'currency',g.currency,'drawAt',g.draw_at,'handoffAt',g.handoff_at,'zone',g.zone,'capacity',g.capacity,
    'details',g.details,'now',clock_timestamp(),'countdownUntil',g.countdown_until,'archivedAt',g.archived_at,
    'phase',case when g.archived_at is not null then 'archive' when g.countdown_until is null then 'lobby'
      when now() < g.countdown_until then 'countdown' when now() < g.handoff_at then 'preparation' else 'handoff' end,
    'organizer',coalesce(member.id = g.organizer,false),
    'self',private.profile(member) || jsonb_build_object('id',member.id,'ready',member.ready,'opened',member.opened_at is not null,'wishes',member.wishes),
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

create function private.next_capsule_date(handoff timestamptz, zone text) returns timestamptz
language sql stable set search_path = '' as $$
  select (make_date(extract(year from local_date)::integer + (local_date >= make_date(extract(year from local_date)::integer,12,1))::integer,12,1)::timestamp at time zone zone)
  from (select (handoff at time zone zone)::date as local_date) x
$$;
