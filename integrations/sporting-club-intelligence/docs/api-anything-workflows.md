# API Anything source workflow

API Anything is the acquisition adapter, not the club database. One validated read operation per source is enough to start.

## Learn a source operation

1. Inspect the public directory in a normal browser and identify the actual club listing/search request.
2. Prefer a public JSON endpoint, sitemap, RSS feed or documented API over rendered page scraping.
3. Use API Anything to learn a read operation from two different input values and validate it against a third:
   ```sh
   api-anything learn 'https://<real-public-directory-url>/{region}' \
     --args region=<sample-region-one> \
     --args2 region=<sample-region-two> \
     --args3 region=<sample-region-three>
   ```
   Replace the URL template and values with observed public URLs; do not guess endpoint paths.
4. Call the operation with read-only settings and inspect its fields:
   ```sh
   api-anything call <site> <operation> --json --max-tier 1
   ```
5. Confirm that the result contains club-level information only. Exclude player/member lists and personal data.
6. Add the exact site and operation names plus required arguments to `config/sources.json`.
7. Set `enabled: true` only after source terms, rate limits, geographic coverage and data quality are checked.

## Example runtime calls

The TypeScript worker uses the library directly:

```ts
import { call } from "api-anything";

const result = await call("cricket-act", "club_directory", { region: "ACT" }, {
  callOnly: true,
  maxTier: 1,
  minIntervalMs: 2000,
  timeoutMs: 30000
});
```

The names above are illustrative until the source operation is learned and stored locally. The worker deliberately uses `callOnly` and Tier 1 for the initial pilot: no automatic learning/healing, browser fallback or writes. If a site changes, stop that source, review the failure, re-learn deliberately and test before re-enabling.

## Run the pilot

```sh
cd integrations/sporting-club-intelligence
npm install
cp config/sources.example.json config/sources.json
# Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your local secret environment.
npm run scan -- config/sources.json
npm run match
```

The worker writes run metadata and source records to the private `intelligence` schema. It does not send outreach, create canonical clubs automatically or modify any source website.
