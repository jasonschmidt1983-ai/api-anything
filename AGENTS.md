# AGENTS.md: api-anything (Sporting Club Intelligence)

Current as of 2026-12-08. This repo is Jason's club-intelligence app
for Good Sports work: club search and profiles, OpenStreetMap tiles, a
scheduled website finder, editable club profiles.
Live: https://api-anything-inclusion4.vercel.app

## Read the brain first

Jason's shared brain holds the rulebook, workbook scope rules, project
state and gates for both of his AIs (Claude Code and Donut).

- Brain repo: https://github.com/jasonschmidt1983-ai/ui-ux-pro-max-skill
  (a rename to `the-brain` was deferred by Jason on 2026-12-08; GitHub
  redirects the old address after a rename, so this link keeps working)
- Local clone: look for a sibling folder named `ui-ux-pro-max-skill` or
  `the-brain` next to this repo. Read its `AGENTS.md` and `HOME.md`
  first, then `context/projects.md` (api-anything and workbook
  sections) and `context/working-style.md`, and run
  `checklists/before-building.md`.
- If the brain plugin is installed, use the `brain` skill at the start
  of the task and the `brain-log` skill at the end.
- If no brain clone is available, follow the guardrails embedded below,
  and ask Jason for the brain path before relying on any decision that
  lives in the brain. Do not guess it.
- Current state (importer status, profile fix status, sequencing)
  lives in the brain, not in this file. Verify anything older than 30
  days before acting on it.

If this file and the brain disagree, the stricter guardrail wins for
this repo, and the brain gets corrected with a log entry.

## Work boundary (hard rule)

This app supports Jason's Alcohol and Drug Foundation and Good Sports
work. Jason cannot link his AIs to work systems.

- Work on Good Sports material only from what Jason provides directly.
  Never ask to connect ADF or Good Sports accounts, drives or internal
  systems.
- Good Sports club outreach refers only to Good Sports. Government and
  community emails introduce Jason as working with the Alcohol and
  Drug Foundation.
- Mode for this work: professional, evidence-based, practical. Analyse
  proposals for opportunities, risks, resources, stakeholder impacts,
  implementation and recommendation.

## Data scope rules (workbook and app share these)

The sporting-clubs workbook seeds this app, and the app is the
long-term master. Both follow the same scope:

- Community clubs only. School clubs are out.
- Decision (2026-12-07): university clubs are in.
- Every club across every sport. Deep dive, not a sample.
- LGA column for every club and peak body. ACT clubs show "Australian
  Capital Territory (no LGA)".
- Cross-reference contact details across sources. Facebook may differ
  from PlayHQ.
- Delete duplicates and closed clubs outright. Never archive them or
  move them to an archive tab.
- Associations get a primary record in Peak Bodies, with a marked copy
  kept in the Clubs tabs. In the app, each association is one record.
- Name-only clubs go in as stub rows (name and LGA, contacts to find
  later).
- Withdrawn Good Sports clubs stay out until verified as operating.
- Professional franchise rows are not community clubs. Delete them
  outright.
- Personal office-bearer emails are work data Jason provides. Handle
  them as contacts for club outreach only, never for unrelated use.
  Do-not-contact must be enforced in outreach and exports.

## App guardrails

- Decision (2026-12-07): Vercel SSO deployment protection stays on.
  Do not turn it off or work around it. If a page sits behind sign-in,
  say so and use the evidence available.
- Imports are dry-run first: upload, map columns, show the diff with
  counts up front (new clubs, updates with field-level changes,
  possible matches, duplicates, rejects), and apply only after Jason
  confirms. Preview staging must not change live clubs. Cancel
  discards staging. Re-importing an unchanged file is a no-op.
- One failing data section must never blank a whole club profile.
  Degrade the section, show the error, keep the rest working. When a
  profile fails, read the exact server error before diagnosing.
- Database migrations run in Supabase by Jason, in the order the brain
  records. Code can merge safely first only when the page errors
  clearly until the migration runs. Never write to the production
  database from a build task without Jason's explicit yes naming that
  write.
- Never commit secrets, keys or environment values. Refer to
  environment variable names only. If a task needs a credential, stop
  and ask Jason for the secure route.
- Good Sports status needs a controlled vocabulary, not free text.
  A typo must not break scoring.

## Upstream API Anything core (existing instructions, preserved)

This repo is a fork. The section below is the upstream coding-agent
instruction set that was already in this file. It governs the upstream
core in `src/`, `registry/`, `sites/` and `skills/api-anything/`.
`docs/DESIGN.md` is the authoritative spec for upstream core behaviour.
The brain sections above govern Jason's Sporting Club Intelligence work
(club data, importer, profiles, outreach). Where the two touch, follow
both: upstream rules for core mechanics, brain rules for club data,
cost, sends and Jason's approval gates. Do not delete or weaken the
upstream rules in a brain-pointer change.

`docs/DESIGN.md` is the authoritative spec. Read it before changing behavior. `docs/research/`
holds the evidence behind it, including the api-anything bugs that must not come back.

## Layout

| file | job |
|---|---|
| `src/types.ts` | contract between the browser layer and the core; add optional fields only |
| `src/spec.ts` | zod schema of a site spec |
| `src/codec.ts` | read and write values through decoded request layers; untouched bytes stay identical |
| `src/learn.ts` | exchanges + example args -> Operation |
| `src/paging.ts` | paging found in a capture (two pages of one list), and the stand-in for a short page value |
| `src/confirm.ts` | a write's recorded `confirm()` dialogs: the digest, and which ones a tier-3 run accepts |
| `src/secrets.ts` | what counts as a credential, the scan that finds one in a spec, and `redact` for messages |
| `src/outline.ts` | a compact summary of a captured response, for choosing a request and a recipe |
| `src/classify.ts` | response -> ok/drift/auth/rate/blocked/input/error; `judge` also extracts |
| `src/extract.ts` | parse, extract, pick, cap |
| `src/deadline.ts` | the time limit on reading an answer and on testing a call's args: synchronous work stopped from outside (Node's `vm` timeout); Node only, so no module the registry Worker bundles imports it |
| `src/http.ts` | tier 1: fill the template, send with Node fetch |
| `src/browser.ts` | Chrome via playwright-core: trigger capture, tier 2 page fetch, login |
| `src/proxy.ts` | `API_ANYTHING_PROXY`: site traffic through an outbound proxy, the same rules for tier 1 (`siteFetch`) and Chrome; catalog traffic never |
| `src/heal.ts` | add, rescan, recapture, tier-3 trigger runs, captures |
| `src/execute.ts` | `call()`: the tier ladder, classifier actions, heal guards, write rules |
| `src/seal.ts` | AES-256-GCM sealing of session and capture files; the data key from the OS store or `API_ANYTHING_KEY`; the no-key fallback |
| `src/lock.ts` | the cross-process lock beside a file: an exclusive SQLite transaction the OS releases when its holder dies; `LockBusy` |
| `src/session.ts`, `src/store.ts` | `~/.api-anything`: cookie jar, specs, heal log, state, write ledger, call log, export |
| `src/status.ts` | `status`: each op's health from the local files only, each problem with its `next` |
| `src/checks.ts` | `verify`: run each read's example and checks, judge pass/fail/inconclusive, keep the record `publish` gates on |
| `src/vet.ts` | the shared rules a spec someone else wrote must pass: on pull, publish, load and in CI |
| `src/registry.ts` | the registry service's client (`docs/REGISTRY.md`, wire contract `src/registry-api.ts`): `pull`, `search`, the bundled upgrade |
| `src/publish.ts`, `src/share.ts` | what an upload sends and the scans before it (`publish` previews it); `shareOps` sends what the rules allow, signed; the heal-back |
| `src/report.ts`, `src/background.ts` | reports of calls of registry versions, in the background, and `shutdown` (a library caller's bounded wait for them); an idle MCP server's verification of candidates |
| `src/snapshots.ts`, `src/changes.ts`, `src/budget.ts` | a read's cache entry and watchers' baselines (keyed by args and session, never naming either); what changed between two answers; a site's request budget |
| `src/registry-api.ts` | the wire contract with the registry service: endpoints' types, request signing, version hashing |
| `src/search.ts`, `src/domain.ts` | pure pieces the registry service shares: an op's summary, the index entry, query scoring; host to site |
| `src/identity.ts` | the install's Ed25519 key, signed request headers, and `settings.json` (whether to share) |
| `src/schema.ts` | JSON Schemas of the answers: a call's result, an op's data, each MCP tool's `outputSchema`; permissive, since a mismatch breaks the call |
| `src/clean.ts` | a call with no cookies or session values, over plain HTTP: whether an op is public |
| `src/learnsite.ts` | `learn_site`: add's two runs with the user's args, the pick from the outline, a holdout call, a clean replay, then share |
| `src/setup.ts` | `setup`: connect the MCP server and the skill to each agent, the key, the one question |
| `src/skill.ts` | the skill folder's copies: install, the stamp, and refreshing an untouched older copy |
| `src/login.ts`, `src/import.ts` | sign in by importing the everyday browser's cookies; re-import on `auth` |
| `src/cli.ts`, `src/mcp.ts`, `src/mcp-learn.ts`, `src/index.ts`, `src/host.ts` | entry points; `mcp-learn.ts` is the MCP `learn_site` tool; `host.ts` is `api-anything/host`, call-only (docs/HOST.md) |
| `src/profile-state.ts`, `src/sqlite.ts` | whether api-anything's own Chrome profile may hold a site's sign-in: a cookie name not known to be anonymous, offline; node:sqlite loaded without its warning |
| `src/serve.ts`, `src/openapi.ts` | `serve`: MCP over HTTP, REST endpoints that run the MCP tools' own handlers (`createToolset`), the token, Origin and Host guards; the OpenAPI 3.1 document (docs/SERVE.md) |
| `src/jobs.ts` | an MCP call still running at its deadline answers with a job; identical calls join it |
| `src/clients.ts` | `mcp --print-config`: how each MCP client adds the server, with absolute paths |
| `registry/` | the registry service: a Cloudflare Worker with D1 (docs/REGISTRY.md) |
| `skills/api-anything/` | the agent skill: a short `SKILL.md` core, and `references/` for authoring and writes; it never restates a tool description or `--help` |

## Rules

- Keep modules small. Don't add speculative abstractions. Comment only a non-obvious why.
- Never put a credential in a spec: refs (`cookie:x`, `session:x`) only. Any change to learning
  must keep the "no credential in the serialized spec" tests passing.
- Writes: never perform one to learn or heal it (intercept and abort). Send it once per call and
  retry only on 400/401/403/404. Require `allowWrites` at every entry point.
- No site-specific code in `src/`. Add the pattern to `test/fixture/server.ts` instead.
- Healing is reactive: always send the stored template first.
- A spec in `sites/` must pass `vetShared` (`test/registry.test.ts` checks every one): pulled specs
  run with other people's sessions.
- Tests use `node:test` and never touch the network beyond localhost.

## Commands

```sh
npm run check                                  # tsc over src and test, no emit
npm run lint                                   # Biome: format and lint, no changes
npm run format                                 # Biome: apply formatting and safe fixes
npm test                                       # all tests
node --import tsx --test test/<file>.test.ts   # one file
npm run cli -- <command>                       # run the CLI from source
```

Don't commit AI attribution trailers.

## Skills for this repo

- `ponytail`: smallest complete change.
- `elephant-goldfish-model`: big builds. Draft the spec with context,
  review it with fresh eyes before writing code.
- `unslop`: when a screen looks AI-generated or Jason asks for polish.
- `code-reviewer` and `security-reviewer`: review passes on data,
  import and profile code.
- `brain` and `brain-log`: load context at the start, log at the end.
- `humanizer`: prose that sounds AI-written. Emails still follow
  `natural-australian-email`.

## Testing

- Test in a real browser before Jason sees it. Playwright MCP (brain
  `mcp/playwright.md`): open club profiles, exercise search and
  filters, catch connection failures in the browser before Jason does.
  Act on accessibility snapshots, screenshot for design checks. Keep
  `browser_run_code_unsafe` off.
- Type check clean, tests passing, production build succeeding before
  any pull request is presented as ready. State the counts. Upstream
  core work uses the commands in the upstream section above
  (`npm run check`, `npm run lint`, `npm test`); club app work states
  its own build and test counts.
- Importer work: run the dry-run against the real workbook and report
  the counts. A second run on the same file must show no changes.
- State what was tested and what remains untested, including anything
  behind sign-in that could not be opened.

## Standing rules (summary, brain AGENTS.md wins)

- Show Jason the exact draft, artifact or link before any external
  send, post, push, purchase or sign-up. Wait for an explicit yes
  naming that action.
- State the exact cost before paid generation, purchases or sign-ups.
  Default is free.
- Verify before asserting. Read the branch, pull request, deployment
  or live page back before reporting anything as done.
- Include a link with every recommendation, and a picture where
  possible. Jason is dyslexic and visual. Text stays clear, direct and
  quick to skim. Show the live app or a working demo, not only the
  repository.
- Australian spelling, plain English, active voice. No em dashes in
  emails. Words to avoid: delve, tapestry, testament, crucial,
  underscore, landscape, navigating, furthermore, utilise, facilitate.

## After the work

Verify the result by reading it back, report only the confirmed state,
then log it in the brain with `brain-log`: update
`context/projects.md`, add a dated `log/` entry, refresh `HOME.md`.
