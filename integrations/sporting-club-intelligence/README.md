# Sporting Club Intelligence Platform

A community-sport intelligence application built alongside API Anything. API Anything is the web-to-API acquisition layer; this integration owns club discovery, matching, enrichment, prioritisation and outreach data.

## Current deployment

- Supabase project: `jasonschmidt1983-ai's Project` (`cxacqvyozxwsunxrsryt`), Sydney region.
- Canonical database schema: `intelligence` (private; not exposed to anonymous or authenticated clients).
- Legacy source tables remain untouched: `public."Sporting Clubs"`, `public."Sources"`, `public.club_discoveries`.
- Imported baseline: 3,860 canonical club identities from 3,861 legacy rows. One duplicate identity was collapsed by the deterministic identity key.
- Source registry: 14 sources registered across ACT and NSW, including the original eight plus Play AFL Canberra, Capital Football's directory, Southern NSW Football, Yass Valley Council, PCYC NSW and the NSW recognised-sporting-organisation register. All are disabled until their public read operations and terms are reviewed.\n- Legacy `source` was blank on all 3,861 source rows, so no source provenance links could be reconstructed.\n- The existing `public.club_discoveries` table currently has only `id` and `int8` columns; new discovery records belong in `intelligence.source_records`.
- First scoring run: 2,483 medium-priority, 367 low-priority and 1,010 hold records. Scores are provisional until enrichment improves evidence coverage.

## Important boundary

This repository is the API Anything engine/fork. The application integration is deliberately isolated under `integrations/sporting-club-intelligence/`; do not mix application code into the engine's `src/`, publish pipeline or bundled site catalogue.

## Architecture

1. Discover public club listings using approved public APIs, feeds, directories and learned API Anything read operations.
2. Persist immutable source observations to `intelligence.source_records`.
3. Match observations to canonical clubs using exact identity keys first, then trigram similarity and geographic/sport evidence.
4. Keep uncertain matches in a human review queue; never silently merge on name alone.
5. Store each enrichment as an evidence-backed observation with source URL, confidence and observed time.
6. Recalculate explainable opportunity scores and expose a prioritised outreach queue to the application.

See [architecture](docs/architecture.md), [agent prompts](agents/prompts.md), and [source configuration](config/sources.example.json).

## API Anything operating rule

Only use read operations against public pages and public APIs. Do not automate logins, bypass access controls, defeat CAPTCHAs, scrape private member lists, submit forms or perform writes. Learn and validate a read operation for each source before setting `enabled: true` in a deployment configuration.

## First run

1. In Supabase Project Settings → API → Exposed schemas, add `intelligence` to the exposed schemas. This does not grant client access: the migration revokes schema/table privileges from `anon` and `authenticated` and grants them only to `service_role`.
2. Keep the project service-role key server-side. Copy `.env.example` to `.env` in this folder and set the project URL and secret.
3. Run `npm install` in this folder, then copy `config/sources.example.json` to `config/sources.json`.
4. Learn and verify each source's public read operation with API Anything. Replace the example operation names/arguments with the learned site and operation identifiers. Leave `enabled: false` until reviewed.
5. Run `npm run scan -- config/sources.json`, then `npm run match`. Check `source_runs`, `source_records` and `match_candidates` before enabling a recurring schedule.

The schema is intentionally not exposed to the Data API until step 1. Do not expose it to `anon` or `authenticated` roles.

## Runtime prerequisites

- Node.js 22.13+
- Supabase service-role secret in a server-side secret store only
- API Anything local operation specs and sessions, stored outside source control
- Source-specific rate limits, terms review and run audit records

Never commit Supabase keys, cookies, browser profiles, club member lists or personal contact exports.
