-- Optional demo listings for previewing the site. Every title and description
-- is marked as an example; all rows are attributed to the admin profile.
-- Safe to run more than once: fixed listing IDs and tag names are not duplicated.
do $$
declare
  admin_id uuid;
begin
  select id into admin_id from public.profiles where user_id = 'admin';
  if admin_id is null then
    raise exception 'Create the admin profile before importing sample listings.';
  end if;

  insert into public.hosts (id, title, description, sources, created_by) values
    ('10000000-0000-4000-8000-000000000001', 'Example: Lancaster Arts Circle', '[SAMPLE] A volunteer group sharing local art, music, and creative workshops.', array['https://example.com/arts'], admin_id),
    ('10000000-0000-4000-8000-000000000002', 'Example: North Market Kitchen', '[SAMPLE] Neighbors organizing food swaps and community meals.', array['https://example.com/kitchen'], admin_id),
    ('10000000-0000-4000-8000-000000000003', 'Example: Susquehanna Trail Friends', '[SAMPLE] A local group arranging walks and outdoor cleanups.', array['https://example.com/trails'], admin_id),
    ('10000000-0000-4000-8000-000000000004', 'Example: Bright Steps Dance', '[SAMPLE] A community dance group with beginner-friendly sessions.', array['https://example.com/dance'], admin_id),
    ('10000000-0000-4000-8000-000000000005', 'Example: Lancaster Makers Club', '[SAMPLE] Makers sharing practical skills, tools, and project ideas.', array['https://example.com/makers'], admin_id)
  on conflict (id) do nothing;

  insert into public.places (id, title, description, sources, address, lat, lng, created_by) values
    ('20000000-0000-4000-8000-000000000001', 'Example: Lancaster Library Room', '[SAMPLE] A meeting room listing for demonstration purposes.', array['https://example.com/library'], '125 N Duke St, Lancaster, PA', 40.0394, -76.3051, admin_id),
    ('20000000-0000-4000-8000-000000000002', 'Example: Reservoir Park Meadow', '[SAMPLE] An outdoor gathering spot listing for demonstration purposes.', array['https://example.com/park'], '832 E Orange St, Lancaster, PA', 40.0438, -76.2852, admin_id),
    ('20000000-0000-4000-8000-000000000003', 'Example: Fulton Art Studio', '[SAMPLE] A small studio listing for demonstration purposes.', array['https://example.com/studio'], '24 N Prince St, Lancaster, PA', 40.0390, -76.3062, admin_id),
    ('20000000-0000-4000-8000-000000000004', 'Example: Central Market Table', '[SAMPLE] A market-area meeting point listing for demonstration purposes.', array['https://example.com/market'], '23 N Market St, Lancaster, PA', 40.0388, -76.3056, admin_id),
    ('20000000-0000-4000-8000-000000000005', 'Example: Riverfront Trail Entrance', '[SAMPLE] A trail meeting point listing for demonstration purposes.', array['https://example.com/riverfront'], '100 College Ave, Lancaster, PA', 40.0494, -76.3168, admin_id)
  on conflict (id) do nothing;

  insert into public.tags (name, created_by) values
    ('sample', admin_id), ('art', admin_id), ('food', admin_id),
    ('outdoors', admin_id), ('dance', admin_id), ('makers', admin_id),
    ('free', admin_id)
  on conflict (name) do nothing;

  insert into public.events (id, title, status, description, sources, contact, cost, addresses, start_at, end_at, rrule, created_by) values
    ('30000000-0000-4000-8000-000000000001', 'Example: Winter Makers Social', 'on-schedule', '[SAMPLE] Meet local makers and try a short hands-on project.', array['https://example.com/winter-makers'], '@lancastermakers', 0, '[]', '2027-01-09 10:00:00-05', '2027-01-09 12:00:00-05', null, admin_id),
    ('30000000-0000-4000-8000-000000000002', 'Example: Community Yoga in the Park', 'on-schedule', '[SAMPLE] A relaxed outdoor yoga session; bring a mat.', array['https://example.com/park-yoga'], '@brightsteps', 0, '[]', '2027-01-10 09:00:00-05', '2027-01-10 10:00:00-05', 'FREQ=WEEKLY;BYDAY=SU', admin_id),
    ('30000000-0000-4000-8000-000000000003', 'Example: First Friday Art Meetup', 'on-schedule', '[SAMPLE] Browse local art and meet people who make it.', array['https://example.com/first-friday'], '@lancasterartscircle', null, '[]', '2027-02-05 18:00:00-05', '2027-02-05 20:00:00-05', 'FREQ=MONTHLY;BYDAY=1FR', admin_id),
    ('30000000-0000-4000-8000-000000000004', 'Example: Neighborhood Food Swap', 'on-schedule', '[SAMPLE] Bring a labeled homemade or garden-grown item to share.', array['https://example.com/food-swap'], '@northmarketkitchen', 0, '[]', '2027-01-16 11:00:00-05', '2027-01-16 13:00:00-05', null, admin_id),
    ('30000000-0000-4000-8000-000000000005', 'Example: Trail Cleanup - Waiting for Interest', 'waiting for interest', '[SAMPLE] A proposed cleanup; contact the host if you would join.', array['https://example.com/trail-cleanup'], '@susquehannatrails', 0, '[]', null, null, null, admin_id)
  on conflict (id) do nothing;

  insert into public.host_tags (host_id, tag_id)
  select links.host_id, tags.id
  from (values
    ('10000000-0000-4000-8000-000000000001'::uuid, 'art'),
    ('10000000-0000-4000-8000-000000000002'::uuid, 'food'),
    ('10000000-0000-4000-8000-000000000003'::uuid, 'outdoors'),
    ('10000000-0000-4000-8000-000000000004'::uuid, 'dance'),
    ('10000000-0000-4000-8000-000000000005'::uuid, 'makers')
  ) as links(host_id, tag_name)
  join public.tags on tags.name = links.tag_name
  on conflict do nothing;

  insert into public.place_tags (place_id, tag_id)
  select links.place_id, tags.id
  from (values
    ('20000000-0000-4000-8000-000000000001'::uuid, 'sample'),
    ('20000000-0000-4000-8000-000000000002'::uuid, 'outdoors'),
    ('20000000-0000-4000-8000-000000000003'::uuid, 'art'),
    ('20000000-0000-4000-8000-000000000004'::uuid, 'food'),
    ('20000000-0000-4000-8000-000000000005'::uuid, 'outdoors')
  ) as links(place_id, tag_name)
  join public.tags on tags.name = links.tag_name
  on conflict do nothing;

  insert into public.event_tags (event_id, tag_id)
  select links.event_id, tags.id
  from (values
    ('30000000-0000-4000-8000-000000000001'::uuid, 'makers'),
    ('30000000-0000-4000-8000-000000000002'::uuid, 'free'),
    ('30000000-0000-4000-8000-000000000003'::uuid, 'art'),
    ('30000000-0000-4000-8000-000000000004'::uuid, 'food'),
    ('30000000-0000-4000-8000-000000000005'::uuid, 'outdoors')
  ) as links(event_id, tag_name)
  join public.tags on tags.name = links.tag_name
  on conflict do nothing;

  insert into public.event_hosts (event_id, host_id) values
    ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005'),
    ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000004'),
    ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001'),
    ('30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002'),
    ('30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000003')
  on conflict do nothing;

  insert into public.event_places (event_id, place_id) values
    ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
    ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002'),
    ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003'),
    ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000004'),
    ('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005')
  on conflict do nothing;
end $$;
