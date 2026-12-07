# Sporting Club Intelligence Platform

A private, web-based club intelligence workspace for Australia's sporting ecosystem. The first working experience is the ACT 100-club pilot; the data model is designed to expand nationally.

## What it does

- **National Club Directory**: every known organisation (not just the ACT pilot portfolio), searched and filtered server-side with paging.
- **Club Discovery**: organisations found in approved public sources and matched against the database as exact, high-confidence, possible duplicate or new.
- **Contact refresh**: when a source lists a known club, its public website, email and phone fill blanks or replace unevidenced values. Every change is logged with its source, evidence URL and date. Conflicts with already-evidenced values go to review.
- **Data Verification**: review queues for possible duplicates from sources, duplicate records already in the database (non-destructive merge), contact conflicts and lower-trust new clubs.
- **Sources**: the audited source register (access method, terms, robots, status) with manual "Run scan" buttons and scan history.
- **My Portfolio**: the ACT-100 pilot, kept as its own view.
- **Workbook Import**: upload the team clubs workbook (.xlsx/.csv), confirm the column mapping, review a dry-run diff (new clubs, updates with field-level changes, possible matches, duplicates, rejects), then apply. Nothing is written until the preview is confirmed; re-importing an unchanged file changes nothing. Imported clubs carry `workbook_import` provenance, workbook LGAs and Good Sports status fill blanks on matched clubs, and contact conflicts route to Data Verification as usual.

## Discovery connectors (lib/connectors.ts)

| Connector | Source | Trust |
|---|---|---|
| clubsnsw_your_local_club | ClubsNSW "Your Local Club" finder (public store-locator search, crawl-delay respected) | governing body |
| clubsact_member_clubs | ClubsACT member clubs (WordPress REST + public club pages) | governing body |
| capital_football_directory | Capital Football club directory (HTML) | governing body |
| acnc_register_nsw_act | ACNC charity register CSV on data.gov.au (CC BY 3.0 AU), NSW/ACT sporting organisations | official register |
| osm_overpass_nsw_act | OpenStreetMap Overpass API (ODbL), sports clubs in NSW/ACT | open community (new clubs land in review) |

Matching and contact refresh run in Postgres (`intelligence.process_source_record`, `process_pending_records`, `apply_contact_value`). A source that lists two entries separately is never merged into one club, and a shared website or email is only identity evidence when names are similar and postcodes agree.

Run a connector locally without database access (prints normalised rows):

    NODE_USE_ENV_PROXY=1 npx tsx src/run-connector.ts <connector_key> <source_id> out.json

Scans run from the dashboard (Sources → Run scan) or daily via Vercel Cron (`vercel.json`), which needs a `CRON_SECRET` environment variable in Vercel.

## Run locally

1. Use Node.js 22+.
2. Copy .env.example to .env.local and set the Supabase URL, anon key, service-role key and allowed email list.
3. Run npm install then npm run dev from this directory.
4. Open http://localhost:3000 and sign in with an allow-listed email (password or email link).

## Environment variables

- NEXT_PUBLIC_SUPABASE_URL: Supabase project URL.
- NEXT_PUBLIC_SUPABASE_ANON_KEY: public anon key.
- SUPABASE_SERVICE_ROLE_KEY: server-only key. Never prefix with NEXT_PUBLIC_ or expose in client code.
- PLATFORM_ALLOWED_EMAILS: comma-separated allow-list of dashboard users.

The server validates the Supabase access token and checks the email allow-list before using the service-role client. Enable email magic-link auth and configure the deployed URL in the Supabase redirect allow-list. The private intelligence schema must be included in Supabase exposed schemas for server-side PostgREST schema selection; do not grant direct browser access to it.

## Current limitations

Outreach logging and AI enrichment are not yet implemented. Organisation classification is a name-based heuristic. Scheduled scans need `CRON_SECRET` set in Vercel.

Workbook import dry-run without database access (diff against a JSON club universe):

    npx tsx src/workbook-import-dry-run.ts <workbook.xlsx> [universe.json] [report.md]

Tests (parser, mapping, diff classification, idempotency, import workflow):

    npm test

Never commit .env.local, keys, cookies or personal contact exports. Only use public source information and permitted read methods.

## Deploy a private preview

A straightforward first hosting target is Vercel:
1. Import this GitHub repository into Vercel.
2. Set the project Root Directory to integrations/sporting-club-intelligence.
3. Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and PLATFORM_ALLOWED_EMAILS as environment variables. Keep the service-role key server-only.
4. In Supabase, ensure the intelligence schema is available to PostgREST schema selection while its table privileges remain revoked from anon and authenticated roles.
5. Enable Supabase email OTP/magic-link authentication and add the Vercel preview/production URLs to the Supabase Auth redirect allow-list.
6. Deploy, then sign in with an address included in PLATFORM_ALLOWED_EMAILS.

Do not make the preview public. This dashboard is a private operator workspace, not a public club directory.
