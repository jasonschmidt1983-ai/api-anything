# Sporting Club Intelligence Platform

A community-sport intelligence application built alongside API Anything. API Anything is the web-to-API acquisition layer; this integration owns club discovery, matching, enrichment, prioritisation and outreach data.

## Current deployment

- Supabase project: `jasonschmidt1983-ai's Project` (`cxacqvyozxwsunxrsryt`), Sydney region.
- Canonical database schema: `intelligence` (private; not exposed to anonymous or authenticated clients).
- Legacy source tables remain untouched: `public."Sporting Clubs"`, `public."Sources"`, `public.club_discoveries`.
- Imported baseline: 3,860 canonical club identities from 3,861 legacy rows. One duplicate identity was collapsed by the deterministic identity key.
- Source registry: 8 existing source definitions copied into `intelligence.source_registry`.
- First scoring run: 3,493 medium-priority and 367 low-priority records. Scores are provisional until enrichment improves evidence coverage.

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

## Runtime prerequisites

- Node.js 22.13+
- Supabase service-role secret in a server-side secret store only
- API Anything local operation specs and sessions, stored outside source control
- Source-specific rate limits, terms review and run audit records

Never commit Supabase keys, cookies, browser profiles, club member lists or personal contact exports.
