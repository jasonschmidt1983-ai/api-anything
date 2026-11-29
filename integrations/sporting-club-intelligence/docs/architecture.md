# Architecture and data model

## System flow

```mermaid
flowchart TD
  A[Public associations, councils, PlayHQ, RevolutioniseSPORT] --> B[Source registry]
  B --> C[API Anything read operations]
  C --> D[Raw source observations]
  D --> E[Normalisation and validation]
  E --> F[Exact identity matching]
  F -->|confident| G[Canonical clubs]
  F -->|uncertain| H[Match candidate review]
  H -->|approved| G
  G --> I[Evidence-backed enrichment]
  I --> J[Opportunity scoring]
  J --> K[Outreach queue and CRM activity]
  D --> L[Source run audit]
  E --> L
  I --> L
```

## Entity relationships

```mermaid
erDiagram
  CLUBS ||--o{ CLUB_SOURCE_LINKS : observed_in
  SOURCE_REGISTRY ||--o{ SOURCE_RUNS : executes
  SOURCE_REGISTRY ||--o{ SOURCE_RECORDS : produces
  SOURCE_RUNS ||--o{ SOURCE_RECORDS : contains
  SOURCE_RECORDS ||--o{ MATCH_CANDIDATES : compared_with
  CLUBS ||--o{ MATCH_CANDIDATES : candidate_for
  CLUBS ||--o{ CLUB_CONTACTS : has_public_contact
  CLUBS ||--o{ ENRICHMENT_OBSERVATIONS : enriched_by
  CLUBS ||--o{ CLUB_OPPORTUNITIES : has
  CLUBS ||--|| CLUB_SCORES : scored
  CLUBS ||--o{ OUTREACH_ACTIVITIES : engaged_through
  CLUBS ||--o{ CLUB_TERRITORIES : located_in
```

## Database responsibilities

| Table | Responsibility |
|---|---|
| `intelligence.clubs` | Canonical club identity and current accepted attributes |
| `source_registry` | Websites/platforms, geography, sport, scan method and cadence |
| `source_runs` | Run-level status, counts, errors and audit metadata |
| `source_records` | Immutable source payloads and extracted candidate fields |
| `club_source_links` | Evidence that a club appears in a source |
| `match_candidates` | Ranked possible matches and review decision |
| `club_contacts` | Public club-role contact details, kept separately |
| `enrichment_observations` | Field-level evidence, URL, confidence and expiry |
| `club_opportunities` | Good Sports, grants, inclusion, participation and facility opportunities |
| `club_scores` | Explainable versioned priority score |
| `outreach_activities` | Engagement history and next actions |
| `club_territories` | LGA and electorate relationships with source and validity |

## Matching rules

1. Normalise names to lowercase alphanumeric words; normalise state, postcode and sport separately.
2. Exact identity key is MD5 of normalised club name + sport + state + postcode + LGA. This is a deterministic lookup key, not a legal identifier.
3. Candidate ranking uses name similarity (70%), sport agreement (15%), state agreement (10%) and postcode agreement (5%).
4. Auto-link only at score >= 95 with matching state and no conflicting postcode.
5. Scores 80-94 go to a review queue. Below 80 remains a new discovery unless another source corroborates it.
6. Never merge solely because names are similar. Keep all source URLs and the match decision history.

## Initial opportunity score

`total = 0.45 × Good Sports fit + 0.25 × engagement readiness + 0.20 × community impact + 0.10 × data confidence`

Each component is 0-100. Current database function `intelligence.refresh_club_scores()` applies a provisional v1 model. Old Accredited and Registered records are treated as stronger re-engagement prospects; Gold Accredited is not treated as an acquisition lead. Review the exact status mapping with the programme owner before external use.

## Security boundary

The `intelligence` schema is not exposed to anonymous or authenticated Data API clients. RLS is enabled and access is restricted to server-side `service_role` operations. Never put a service-role key in a browser. If a future web application needs access, add a narrow authenticated API layer rather than exposing all tables.

## First production pipeline

- Run one source at a time with a unique `source_runs` row.
- Keep raw payload and content hash before transformation.
- Make ingestion idempotent on (source_id, content_hash).
- Persist extraction failures and blocked sources; do not silently drop them.
- Run matching and scoring as separate jobs.
- Require a human review for ambiguous club identity or personal contact information.
