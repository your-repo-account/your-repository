# lancasterpa.events

Community calendar, map, search, and host directory for Lancaster, PA.
Static site on GitHub Pages + Supabase (free tier) for data and accounts.

- `index.html` redirects to the Events landing page in `events.html`; `places.html`, `search.html`, `create.html`, `safety.html`, and `login.html` remain available directly.
- `other-events.html` and `online-communities.html` list additional Lancaster event calendars and community resources.
- The main navigation links to Events, Online Communities, and Event Sources. Places and Hosts features remain available through their existing pages and search routes.
- `js/config.js` site settings (Supabase URL + publishable key, Discord and repo links)
- `database/01_schema.sql` database schema, RLS policies, and API role grants
- `database/02_permissions.sql` grants needed to repair an existing schema
- `database/03_sample_data.sql` optional, clearly labeled example events, hosts, and places

Never commit the database password or the Supabase service_role key.

An active admin can backfill missing place coordinates once from the Places map. The map will not geocode addresses on regular visits.

For an existing Supabase project, run `database/02_permissions.sql` in the SQL Editor so the public site can read permitted rows and authenticated users can use their RLS-approved writes. Then run `database/03_sample_data.sql` after the `admin` profile exists to add the 15 example listings. The sample script is safe to rerun and attributes the records to that admin account.
