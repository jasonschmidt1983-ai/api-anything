# Sporting Club Intelligence Platform

A private, web-based club intelligence workspace for Australia's sporting ecosystem. The first working experience is the ACT 100-club pilot; the data model is designed to expand nationally.

## Dashboard

The Next.js application provides a portfolio overview, searchable club directory, individual club profiles, evidence links, opportunities, engagement history, source register and recent ingestion runs. AI-assisted insights are shown as planned capabilities until their evidence-backed workers are implemented.

## Run locally

1. Use Node.js 22+.
2. Copy .env.example to .env.local and set the Supabase URL, anon key, service-role key and allowed email list.
3. Run npm install then npm run dev from this directory.
4. Open http://localhost:3000 and sign in using the email magic link.

## Environment variables

- NEXT_PUBLIC_SUPABASE_URL: Supabase project URL.
- NEXT_PUBLIC_SUPABASE_ANON_KEY: public anon key.
- SUPABASE_SERVICE_ROLE_KEY: server-only key. Never prefix with NEXT_PUBLIC_ or expose in client code.
- PLATFORM_ALLOWED_EMAILS: comma-separated allow-list of dashboard users.

The server validates the Supabase access token and checks the email allow-list before using the service-role client. Enable email magic-link auth and configure the deployed URL in the Supabase redirect allow-list. The private intelligence schema must be included in Supabase exposed schemas for server-side PostgREST schema selection; do not grant direct browser access to it.

## Current limitations

This first dashboard reads data only. Club editing, outreach logging, AI enrichment, automated source scans and scheduled jobs are not yet implemented. Source entries remain disabled until their access terms and read methods are verified.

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
