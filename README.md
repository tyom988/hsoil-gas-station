# HS OIL

The public website is a static HTML site hosted on Netlify. The site root contains `index.html`; the administrator page is `admin/index.html` and is available at `/admin/`. No Node build step is required.

## Supabase changes

The repository uses the Supabase project configured in `supabase-config.js`. That file contains only the project URL and publishable key, which is intended for browser use. Never add a service-role/secret key, bot token, or admin credential to the repository or a browser file.

1. Review and apply migrations in `supabase/migrations/` in order. The admin migration adds services and a nullable `ratings.service_id`; existing ratings stay in place and remain unassigned until they are newly submitted against a service.
2. Deploy the `submit-rating`, `public-services`, and `admin-api` Edge Functions. Keep `admin-api` JWT verification enabled. The other two endpoints are public but validate the configured origin and publishable key.
3. Create or invite the intended administrator through Supabase Auth and verify that account's email. Copy that Auth user's UUID from the Supabase Auth user list.
4. Store `HSOIL_ADMIN_USER_ID` as a Supabase Edge Function secret. Keep the existing Supabase service-role key, Telegram bot token, and chat ID only in Supabase secrets. Set `ALLOWED_ORIGIN` to `https://hsoil-gas-station.netlify.app`.
5. Open `/admin/` and sign in with that Supabase Auth account. The Edge Function checks the JWT with Supabase Auth and compares its user UUID with `HSOIL_ADMIN_USER_ID` before returning any admin data.

There is no signup form on the admin page. A valid Supabase session alone does not grant admin access. Keep public registration disabled unless it is needed for another feature; even if other users have Auth accounts, their UUIDs are not authorized. The admin API is the only path to rating records and service edits; browser code never receives the service-role key.

## Admin features

- View overall rating count and average, every service's average and count, and paginated ratings.
- Delete an individual rating after a confirmation prompt.
- Add, edit, activate, or deactivate services. Deactivation preserves the service and its rating history; there is no hard-delete action for services.
- Public visitors can rate an active service. Older ratings remain as general ratings and are included in the overall statistics.

## Netlify

Netlify serves the root `index.html` and the `/admin/` directory as static files. The pages use absolute root paths for their shared public configuration and require no build command, package install, server-side Node runtime, or Netlify environment variable. Supabase Edge Functions and migrations are deployed to Supabase separately from the static site.

