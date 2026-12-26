-- Apply to an existing database whose schema has already been created.
-- SQL privileges let Supabase API roles reach tables; RLS policies still
-- control which rows each role can read or change.
grant usage on schema public to anon, authenticated;

grant select on public.profiles, public.tags, public.hosts, public.places, public.events,
  public.event_exceptions, public.event_hosts, public.event_places, public.event_tags,
  public.place_tags, public.host_tags to anon, authenticated;

grant insert, update, delete on public.hosts, public.places, public.events, public.tags to authenticated;
grant insert, update, delete on public.event_exceptions, public.event_hosts, public.event_places,
  public.event_tags, public.place_tags, public.host_tags to authenticated;

grant update on public.profiles to authenticated;
grant select, update on public.reports to authenticated;
