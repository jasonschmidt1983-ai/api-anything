# Operating model, automation and rollout

## Scheduled jobs

| Cadence | Job | Result |
|---|---|---|
| Daily | Scan enabled high-value association and council sources | New source observations and source-run audit |
| Weekly | Scan registration platforms and regional directories | New and changed club candidates |
| Weekly | Match pending observations | Auto-links only at strict confidence; ambiguous cases enter review |
| Weekly | Refresh stale enrichment observations | Field-level refresh queue |
| Monthly | Recalculate scores and generate outreach cohorts | Ranked club pipeline by LGA, sport and status |
| Monthly | Check grants and government programme pages | Dated opportunities with source evidence |
| Monthly | Data quality review | Duplicates, stale links, failed sources, missing contact channels |
| Quarterly | Review source terms, retention and score calibration | Approved source list and score model version |

## Cost assumptions (AUD planning ranges, not vendor quotes)

- Supabase Free: $0 while within quotas; suitable for the initial proof of concept but free projects can pause after one week of inactivity.
- Supabase Pro: US$25/month base plan (roughly A$38 before FX/tax), with included compute credits and higher database/egress quotas. Additional compute or overages may apply.
- API Anything: open-source software; no per-request licence fee. The compute/browser host is the cost. Start with GitHub Actions included usage or an existing always-on machine; a small VPS is typically a separate A$10-30/month planning allowance.
- AI extraction and enrichment: start with deterministic parsing and only send uncertain pages to an LLM. Budget A$10-50/month for a small pilot; measure tokens and page volume before scaling.
- Maps/electorate/geocoding: use authoritative open datasets first. Paid geocoding is optional and should be budgeted separately.

Supabase currently lists Free at $0 and Pro from US$25/month. Free includes 500 MB database size and 5 GB egress; Pro includes 8 GB disk and 250 GB egress before overages. See [current pricing](https://supabase.com/pricing).

## Risk controls

- Source access: use documented public APIs, feeds, sitemaps and public pages; respect robots directives, terms, rate limits and platform restrictions. Do not bypass authentication, CAPTCHA or technical access controls.
- Data quality: retain raw evidence and source URLs; distinguish observed facts from AI inference; require review for uncertain identity merges.
- Contact privacy: store only public club/business contact channels necessary for legitimate engagement; separate contacts from general club attributes; record source and verification date; support suppression and correction.
- Sensitive information: do not collect player/member/parent data, health/disability details, children's information or private social profiles.
- Email compliance: Australian Spam Act requirements can apply to commercial electronic messages; confirm consent/authority, sender identification and a working unsubscribe process before any campaign. ACMA says commercial email/SMS needs consent, accurate sender details and an easy unsubscribe ([ACMA guidance](https://www.acma.gov.au/avoid-sending-spam)). Good Sports/community engagement should be relationship-led, not indiscriminate bulk outreach.
- Data location: the current club-data Supabase project is in Tokyo (ap-northeast-1). Before adding named contacts or other personal information, assess APP 8/cross-border disclosure requirements and preferably move the production intelligence database to an Australian region.\n- Security: keep service-role credentials in GitHub Actions secrets or a server secret manager; never in code, client apps or logs. Rotate if exposed.
- Retention: expire stale observations and remove personal contact details when no longer needed or on valid request.
- Accuracy: electorate, licensed-venue and facility ownership fields need source-backed verification; do not infer them from postcode or club name alone.

## Rollout gates

### ACT pilot
- Validate source-specific operations for Cricket ACT, Capital Football, AFL Canberra, Netball ACT, Basketball ACT, PlayHQ and RevolutioniseSPORT.
- Add council sport directories as separate sources.
- Compare a 100-club sample against source pages and manually verify precision.
- Keep all learned operations read-only and initially Tier 1.

### ACT + South West NSW
- Add CRRL, council directories and association sources in Queanbeyan-Palerang, Yass Valley, Goulburn Mulwaree, Hilltops, Wagga Wagga, Albury and surrounding LGAs as confirmed.
- Add NSW state-scope filters and locality aliases.
- Validate duplicate clubs operating across ACT/NSW boundaries.

### NSW wide
- Add one source family at a time; source registry controls cadence and scope.
- Use queues and batches rather than broad unbounded crawls.
- Add state-wide sports association and council directory coverage.

### Australia wide
- Partition scans by state, sport and source family.
- Add job queue concurrency, retries, dead-letter handling and per-domain budgets.
- Keep canonical identity and provenance central; add read replicas/warehouse only when measured query volume warrants them.
- Move analytics to materialised views or a warehouse if cross-state reporting begins to affect operational queries.

## MVP exit criteria

1. 100% of scans have a source run record.
2. Every source record retains source URL and content hash.
3. Every auto-match has explicit match score and reason evidence.
4. Human review exists for ambiguous matches.
5. No personal contact is accepted without a public source URL.
6. Outreach score has a model version and human-readable reasons.
7. A manual export of the top 50 opportunities can be produced for the pilot team.
