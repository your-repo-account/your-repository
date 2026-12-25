# lancasterpa.events

Community calendar, map, and host directory for Lancaster, PA.
Static site on GitHub Pages + Supabase (free tier) for data and accounts.

- `index.html` Status page (home), `events.html`, `places.html`, `hosts.html`, `safety.html`, `login.html`
- `js/config.js` site settings (Supabase URL + publishable key, Discord and repo links)
- `database/01_schema.sql` database schema, security rules, edit log

Never commit the database password or the Supabase service_role key.
