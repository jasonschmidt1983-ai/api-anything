// Local dry-run of the workbook importer: no database access.
// Usage: npx tsx src/workbook-import-dry-run.ts <workbook.xlsx> [universe.json] [report.md]
// universe.json: array of clubs {id, club_name, sport, state, suburb, postcode, lga,
// website_url, contact_email, phone, good_sports_status, organisation_class, abn}.
// Without a universe file the diff runs against an empty directory (everything is new).
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultMapping, parseWorkbook, rowsToImportRows } from '../lib/workbook-import';
import { applyDiffToUniverse, diffImport, type UniverseClub } from '../lib/import-match';
import { contentHashForRow } from '../lib/import-service';

const [workbookPath, universePath, reportPath] = process.argv.slice(2);
if (!workbookPath) {
  console.error('Usage: npx tsx src/workbook-import-dry-run.ts <workbook.xlsx> [universe.json] [report.md]');
  process.exit(1);
}

const buffer = readFileSync(workbookPath);
const parsed = parseWorkbook(buffer, workbookPath.split('/').pop() || 'workbook.xlsx');
const mapping = defaultMapping(parsed);
const rows = rowsToImportRows(parsed, mapping);
const universe: UniverseClub[] = universePath ? JSON.parse(readFileSync(universePath, 'utf8')) : [];

const diff = diffImport(rows, universe);

// Idempotency check: apply in memory, then diff again with the applied content hashes.
const after = applyDiffToUniverse(diff, universe);
const hashes = new Set(rows.map((r) => contentHashForRow(r, parsed.fileName)));
const second = diffImport(rows, after, { importedHashes: hashes, hashOf: (r) => contentHashForRow(r, parsed.fileName) });

const c = diff.counts;
const lines: string[] = [
  `# Workbook import dry-run: ${parsed.fileName}`,
  '',
  `- Workbook rows considered: ${rows.length} (sheets: ${Object.keys(diff.bySheet).join(', ')})`,
  `- Universe matched against: ${universePath ? `${universe.length} organisations from ${universePath}` : 'empty directory'}`,
  '',
  '## Totals',
  '',
  '| Outcome | Rows |',
  '|---|---|',
  `| New clubs to add | ${c.add} |`,
  `| Existing clubs to update | ${c.update} |`,
  `| Possible matches for review | ${c.review} |`,
  `| Already up to date | ${c.unchanged} |`,
  `| Duplicates within the file | ${c.duplicate} |`,
  `| Rejected | ${c.reject} |`,
  `| Contact details filled | ${c.contactFills} |`,
  `| Contact conflicts to review | ${c.contactReviews} |`,
  '',
  '## By sheet',
  '',
  '| Sheet | Add | Update | Review | Unchanged | Duplicate | Reject |',
  '|---|---|---|---|---|---|---|',
  ...Object.entries(diff.bySheet).map(([s, v]) => `| ${s} | ${v.add} | ${v.update} | ${v.review} | ${v.unchanged} | ${v.duplicate} | ${v.reject} |`),
  '',
  '## Idempotency check (second run after a simulated apply)',
  '',
  `- Add ${second.counts.add}, update ${second.counts.update}, review ${second.counts.review}, unchanged ${second.counts.unchanged}, duplicate ${second.counts.duplicate}, reject ${second.counts.reject}`,
  '',
  '## Sample possible matches (first 15)',
  '',
  ...diff.rows.filter((r) => r.outcome === 'review').slice(0, 15).map((r) => `- ${r.row.name} (${r.row.sheet} row ${r.row.rowIndex}) ↔ ${r.candidateClub?.club_name} · score ${Math.round(r.score || 0)}`),
  '',
  '## Sample rejects (first 15)',
  '',
  ...diff.rows.filter((r) => r.outcome === 'reject').slice(0, 15).map((r) => `- ${r.row.name} (${r.row.sheet} row ${r.row.rowIndex}): ${r.reason}`),
  '',
  '## Sample duplicates (first 10)',
  '',
  ...diff.rows.filter((r) => r.outcome === 'duplicate').slice(0, 10).map((r) => `- ${r.row.name} (${r.row.sheet} row ${r.row.rowIndex}): ${r.reason}`),
];
const report = lines.join('\n');
console.log(report);
if (reportPath) writeFileSync(reportPath, report + '\n');
