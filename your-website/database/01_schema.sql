-- lancasterpa.events : step 1 - schema, RLS, edit log
-- Run in Supabase Dashboard > SQL Editor. Safe to run once on an empty project.

-- ============ PROFILES ============
-- One row per login. user_id is the public handle; auth email is a fake internal one.
create table profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  user_id    text not null unique check (user_id = lower(user_id) and user_id ~ '^[a-z0-9_-]{2,32}$'),
  role       text not null default 'user' check (role in ('user','admin')),
  disabled   boolean not null default false,
  created_at timestamptz not null default now()
);

-- Auto-create profile when you add a user (pass user_id in user metadata)
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, user_id)
  values (new.id, lower(coalesce(new.raw_user_meta_data->>'user_id', split_part(new.email,'@',1))));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and not disabled);
$$;

create function is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and not disabled);
$$;

-- ============ CORE TABLES ============
create table tags (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (name = lower(btrim(name)) and length(name) between 1 and 40),
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table hosts (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) <= 120),
  description text not null check (length(description) <= 5000),
  image_url   text,
  sources     text[] not null default '{}',
  created_by  uuid not null references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table places (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) <= 120),
  description text check (length(description) <= 5000),
  image_url   text,
  sources     text[] not null default '{}',   -- google maps links, websites
  address     text not null check (length(address) <= 300),
  lat         double precision,
  lng         double precision,
  created_by  uuid not null references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) <= 120),
  status      text not null default 'on-schedule'
              check (status in ('waiting for interest','on-schedule','canceled')),
  description text check (length(description) <= 5000),
  image_url   text,
  sources     text[] not null default '{}',
  contact     text check (length(contact) <= 200),
  cost        integer check (cost between 0 and 1000),   -- 0 = Free
  age         text check (age in ('18+','21+')),
  -- up to 5 event-specific addresses: [{"text":"..","lat":..,"lng":..,"dm":"@handle or link"}]
  addresses   jsonb not null default '[]' check (jsonb_typeof(addresses) = 'array' and jsonb_array_length(addresses) <= 5),
  start_at    timestamptz,       -- null allowed (waiting for interest, no date yet)
  end_at      timestamptz,       -- null = lasts until end of start day
  rrule       text,              -- iCal RRULE, e.g. FREQ=MONTHLY;BYDAY=1FR ; null = one-off
  split_from  uuid references events(id) on delete set null,  -- "all following" edits split a series
  created_by  uuid not null references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_at is null or start_at is null or end_at >= start_at)
);

-- Per-occurrence changes inside a recurring series ("just this event")
create table event_exceptions (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  occurrence_date date not null,
  canceled        boolean not null default false,
  overrides       jsonb not null default '{}',   -- e.g. {"title":"..","start_at":"..","end_at":".."}
  created_by      uuid not null references profiles(id) default auth.uid(),
  unique (event_id, occurrence_date)
);

-- ============ JOIN TABLES ============
create table event_hosts  (event_id uuid references events(id) on delete cascade, host_id  uuid references hosts(id)  on delete cascade, primary key (event_id, host_id));
create table event_places (event_id uuid references events(id) on delete cascade, place_id uuid references places(id) on delete cascade, primary key (event_id, place_id));
create table event_tags   (event_id uuid references events(id) on delete cascade, tag_id   uuid references tags(id)   on delete cascade, primary key (event_id, tag_id));
create table place_tags   (place_id uuid references places(id) on delete cascade, tag_id   uuid references tags(id)   on delete cascade, primary key (place_id, tag_id));
create table host_tags    (host_id  uuid references hosts(id)  on delete cascade, tag_id   uuid references tags(id)   on delete cascade, primary key (host_id, tag_id));

-- Max 5 places per event
create function limit_event_places() returns trigger language plpgsql as $$
begin
  if (select count(*) from event_places where event_id = new.event_id) >= 5 then
    raise exception 'An event can have at most 5 places';
  end if;
  return new;
end $$;
create trigger event_places_limit before insert on event_places
  for each row execute function limit_event_places();

-- ============ REPORTS ============
-- No public insert policy: reports are written by an Edge Function (service role)
-- after the captcha check passes. Added in step 7.
create table reports (
  id          uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('event','place','host')),
  target_id   uuid not null,
  reason      text not null check (length(reason) between 1 and 1000),
  handled     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ============ EDIT LOG ============
create table edit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  action     text not null,           -- INSERT / UPDATE / DELETE
  row_id     text,
  old_data   jsonb,
  new_data   jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create function log_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into edit_log (table_name, action, row_id, old_data, new_data, changed_by)
  values (
    tg_table_name, tg_op,
    coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end $$;

-- Keep created_by fixed and updated_at fresh
create function touch_row() returns trigger language plpgsql as $$
begin
  new.created_by := old.created_by;
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['events','places','hosts','tags','event_exceptions',
                           'event_hosts','event_places','event_tags','place_tags','host_tags']
  loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function log_change()', t||'_log', t);
  end loop;
  foreach t in array array['events','places','hosts']
  loop
    execute format('create trigger %I before update on %I for each row execute function touch_row()', t||'_touch', t);
  end loop;
end $$;

-- ============ ROW LEVEL SECURITY ============
alter table profiles          enable row level security;
alter table tags              enable row level security;
alter table hosts             enable row level security;
alter table places            enable row level security;
alter table events            enable row level security;
alter table event_exceptions  enable row level security;
alter table event_hosts       enable row level security;
alter table event_places      enable row level security;
alter table event_tags        enable row level security;
alter table place_tags        enable row level security;
alter table host_tags         enable row level security;
alter table reports           enable row level security;
alter table edit_log          enable row level security;   -- no policies: only service role (the repo mirror) reads it

-- Everyone can read everything public
do $$
declare t text;
begin
  foreach t in array array['profiles','tags','hosts','places','events','event_exceptions',
                           'event_hosts','event_places','event_tags','place_tags','host_tags']
  loop
    execute format('create policy "public read" on %I for select using (true)', t);
  end loop;
end $$;

-- Hosts / places / events: active users insert; owner or admin update/delete
do $$
declare t text;
begin
  foreach t in array array['hosts','places','events']
  loop
    execute format('create policy "insert own" on %I for insert to authenticated
                    with check (is_active() and created_by = auth.uid())', t);
    execute format('create policy "update own or admin" on %I for update to authenticated
                    using (is_active() and (created_by = auth.uid() or is_admin()))', t);
    execute format('create policy "delete own or admin" on %I for delete to authenticated
                    using (is_active() and (created_by = auth.uid() or is_admin()))', t);
  end loop;
end $$;

-- Tags: active users can create; only admin edits/merges/deletes
create policy "tags insert" on tags for insert to authenticated with check (is_active());
create policy "tags admin update" on tags for update to authenticated using (is_admin());
create policy "tags admin delete" on tags for delete to authenticated using (is_admin());

-- Ownership helpers for join tables
create function owns_event(eid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_active() and exists (select 1 from events where id = eid and (created_by = auth.uid() or is_admin())); $$;
create function owns_place(pid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_active() and exists (select 1 from places where id = pid and (created_by = auth.uid() or is_admin())); $$;
create function owns_host(hid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_active() and exists (select 1 from hosts where id = hid and (created_by = auth.uid() or is_admin())); $$;

create policy "ev_hosts write"  on event_hosts  for all to authenticated using (owns_event(event_id)) with check (owns_event(event_id));
create policy "ev_places write" on event_places for all to authenticated using (owns_event(event_id)) with check (owns_event(event_id));
create policy "ev_tags write"   on event_tags   for all to authenticated using (owns_event(event_id)) with check (owns_event(event_id));
create policy "pl_tags write"   on place_tags   for all to authenticated using (owns_place(place_id)) with check (owns_place(place_id));
create policy "ho_tags write"   on host_tags    for all to authenticated using (owns_host(host_id))   with check (owns_host(host_id));
create policy "exceptions write" on event_exceptions for all to authenticated
  using (owns_event(event_id)) with check (owns_event(event_id) and created_by = auth.uid());

-- Reports: only admin reads/updates from the client; inserts come from the Edge Function
create policy "reports admin read"   on reports for select to authenticated using (is_admin());
create policy "reports admin update" on reports for update to authenticated using (is_admin());

-- Profiles: users cannot edit anything (no password change, no role change). Admin can disable accounts.
create policy "profiles admin update" on profiles for update to authenticated using (is_admin());

-- ============ INDEXES ============
create index on events (start_at);
create index on events (created_by);
create index on places (created_by);
create index on hosts  (created_by);
create index on event_tags (tag_id);
create index on place_tags (tag_id);
create index on host_tags  (tag_id);
create index on event_places (place_id);
create index on event_hosts  (host_id);
create index on reports (handled, created_at);
create index on edit_log (table_name, changed_at);

-- ============ IMAGE STORAGE ============
insert into storage.buckets (id, name, public) values ('images','images', true) on conflict do nothing;
create policy "images public read"  on storage.objects for select using (bucket_id = 'images');
create policy "images user upload"  on storage.objects for insert to authenticated with check (bucket_id = 'images' and is_active());
create policy "images owner delete" on storage.objects for delete to authenticated using (bucket_id = 'images' and (owner = auth.uid() or is_admin()));

-- ============ API ROLE PRIVILEGES ============
-- RLS policies restrict rows; SQL grants allow the Supabase API roles to reach the tables.
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.tags, public.hosts, public.places, public.events,
  public.event_exceptions, public.event_hosts, public.event_places, public.event_tags,
  public.place_tags, public.host_tags to anon, authenticated;
grant insert, update, delete on public.hosts, public.places, public.events, public.tags to authenticated;
grant insert, update, delete on public.event_exceptions, public.event_hosts, public.event_places,
  public.event_tags, public.place_tags, public.host_tags to authenticated;
grant update on public.profiles to authenticated;
grant select, update on public.reports to authenticated;

-- ============ AFTER RUNNING ============
-- 1. Auth > Providers > Email: turn OFF "Allow new users to sign up" and OFF "Confirm email".
-- 2. Auth > Users > Add user, e.g. email  jane@users.lancasterpa.events , password <yours>,
--    user metadata  {"user_id": "jane"}
-- 3. Make yourself admin:  update profiles set role = 'admin' where user_id = 'admin';
-- 4. Disable an abusive account:  update profiles set disabled = true where user_id = 'jane';
