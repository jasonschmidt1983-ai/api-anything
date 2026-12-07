// Workbook importer tests: parser, mapping, diff classification, idempotency,
// and the full parse -> preview -> apply workflow against an in-memory store.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { defaultMapping, parseWorkbook, rowsToImportRows, parsePlace, parseLga, parseGoodSportsStatus, mapSport } from '../lib/workbook-import';
import { applyDiffToUniverse, classifyOrganisation, diffImport, matchName, trigramSimilarity, type UniverseClub } from '../lib/import-match';
import { applyImport, cancelImport, contentHashForRow, createParsedImport, previewImport, type ImportStore, type WorkbookImport } from '../lib/import-service';

const HDR = ['Sport', 'Club', 'Suburb/Address', 'Website', 'Email', 'Phone', 'Contact page', 'Notes', 'LGA'];

function fixtureBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const clubs = [
    HDR,
    ['Netball', 'Griffith Netball Club', 'West End Oval, Griffith NSW 2680', 'https://griffithnetball.example.org', 'info@griffithnetball.example.org', '', 'https://griffithnetball.example.org/contact', 'GS Status: Gold (Netball NSW list, 7 Dec 2026)', 'Griffith City'],
    ['Netball', 'Leeton Netball Club', 'Leeton NSW 2705', '', 'secretary@leetonnetball.example.org', '0422 000 111', '', '', 'Leeton Shire'],
    ['Cricket', 'Narrandera Cricket Club', 'Narrandera NSW 2700', '', '', '', '', 'No public contacts found', 'Narrandera Shire'],
    ['Netball', 'Kambala School Netball', 'Rose Bay NSW 2029', '', '', '', '', '', 'Woollahra'],
    ['AFL', 'Canberra Test Football Club', 'Test Oval, Phillip ACT 2606', 'canberratest.example.org', '', '', '', '', 'Australian Capital Territory (no LGA)'],
    ['Netball', 'Griffith Netball Club', 'West End Oval, Griffith NSW 2680', '', '', '', '', 'Duplicate listing', 'Griffith City'],
    ['Rugby League', 'Hay Magpies', 'Hay NSW 2711', '', '', '', '', 'GS Status: Registered', 'LGA TBC'],
  ];
  const peaks = [
    HDR,
    ['Netball', 'Netball NSW', 'Homebush NSW 2140', 'https://nsw.netball.com.au', 'info@nsw.netball.com.au', '', '', 'Peak body', 'City of Parramatta'],
  ];
  const summary = [['Sporting clubs summary'], ['Tab', 'Rows'], ['NSW Clubs', '7']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'Summary');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(clubs), 'NSW Clubs');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(peaks), 'NSW Peak Bodies');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

const universe: UniverseClub[] = [
  { id: 'c1', club_name: 'Griffith Netball Club', sport: 'Netball', state: 'NSW', suburb: 'Griffith', postcode: '2680', lga: null, website_url: null, contact_email: null, phone: null, good_sports_status: null, organisation_class: 'grassroots_club', abn: null },
  { id: 'c2', club_name: 'Leeton Netball Club', sport: 'Netball', state: 'NSW', suburb: 'Leeton', postcode: '2705', lga: 'Leeton Shire', website_url: 'https://leetonnetball.example.org', contact_email: 'old@leetonnetball.example.org', phone: '0422 000 111', good_sports_status: null, organisation_class: 'grassroots_club', abn: null },
  { id: 'c3', club_name: 'Narrandera Junior Cricket Club', sport: 'Cricket', state: 'NSW', suburb: 'Narrandera', postcode: '2700', lga: 'Narrandera Shire', website_url: null, contact_email: null, phone: null, good_sports_status: null, organisation_class: 'junior_club', abn: null },
];

test('parser finds sheets, headers and rows', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  assert.deepEqual(parsed.sheets.map((s) => s.name), ['Summary', 'NSW Clubs', 'NSW Peak Bodies']);
  const nsw = parsed.sheets[1];
  assert.deepEqual(nsw.headers, HDR);
  assert.equal(nsw.rows.length, 7);
});

test('default mapping includes club and peak sheets, excludes summary', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  const m = defaultMapping(parsed);
  assert.equal(m['Summary'].include, false);
  assert.equal(m['NSW Clubs'].include, true);
  assert.equal(m['NSW Clubs'].columns.name, 'Club');
  assert.equal(m['NSW Clubs'].columns.address, 'Suburb/Address');
  assert.equal(m['NSW Peak Bodies'].kind, 'peak_bodies');
});

test('rows carry parsed place, sport mapping, GS status and LGA rules', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  const rows = rowsToImportRows(parsed, defaultMapping(parsed));
  assert.equal(rows.length, 8);
  const griffith = rows[0];
  assert.equal(griffith.suburb, 'Griffith');
  assert.equal(griffith.postcode, '2680');
  assert.equal(griffith.state, 'NSW');
  assert.equal(griffith.goodSportsStatus, 'Gold');
  assert.equal(griffith.lga, 'Griffith City');
  const canberra = rows.find((r) => r.name.includes('Canberra'))!;
  assert.equal(canberra.lga, null); // ACT marker means no LGA, not TBC
  assert.equal(canberra.lgaTbc, false);
  assert.equal(canberra.sport, 'Football (Australian Rules)');
  assert.equal(canberra.website, 'https://canberratest.example.org');
  const hay = rows.find((r) => r.name === 'Hay Magpies')!;
  assert.equal(hay.lga, null);
  assert.equal(hay.lgaTbc, true);
  assert.equal(hay.goodSportsStatus, 'Registered');
  const peak = rows.find((r) => r.name === 'Netball NSW')!;
  assert.equal(peak.orgClassHint, 'state_sporting_organisation');
});

test('place, LGA, status and sport helpers', () => {
  assert.deepEqual(parsePlace('Albury Sportsground, Albury NSW 2640'), { suburb: 'Albury', postcode: '2640' });
  assert.deepEqual(parsePlace('ADFA Oval Campbell ACT'), { suburb: 'Campbell', postcode: null });
  assert.deepEqual(parseLga('LGA TBC'), { lga: null, tbc: true });
  assert.equal(parseGoodSportsStatus('GS Status: Old Accredited (NSWRL BEC list)', null), 'Old Accredited');
  assert.equal(mapSport('Football (soccer)'), 'Football (Soccer)');
  assert.equal(mapSport('Netball'), 'Netball');
});

test('matchName and similarity mirror the SQL helpers', () => {
  assert.equal(matchName('Hay RLFC Inc'), 'hay rugby league football club');
  assert.equal(matchName('St George FC'), 'st george football club');
  assert.ok(trigramSimilarity('griffith netball club', 'griffith netball club') === 1);
  assert.ok(trigramSimilarity('griffith netball club', 'griffith netbal club') > 0.7);
  assert.equal(classifyOrganisation('Kambala School Netball', 'Netball'), 'school_program');
  assert.equal(classifyOrganisation('Griffith Netball Club', 'Netball'), 'grassroots_club');
});

test('diff classifies add, update, review, duplicate and reject', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  const rows = rowsToImportRows(parsed, defaultMapping(parsed));
  const diff = diffImport(rows, universe);
  const byName = new Map(diff.rows.map((r) => [`${r.row.name}|${r.row.rowIndex}`, r]));
  const griffith = diff.rows[0];
  assert.equal(griffith.outcome, 'update');
  assert.equal(griffith.matchedClub?.id, 'c1');
  const fills = griffith.changes.filter((c) => c.action === 'fill').map((c) => c.field);
  assert.ok(fills.includes('website_url') && fills.includes('contact_email') && fills.includes('lga') && fills.includes('good_sports_status'));

  const leeton = diff.rows[1];
  assert.equal(leeton.outcome, 'update');
  const email = leeton.changes.find((c) => c.field === 'contact_email')!;
  assert.equal(email.action, 'review'); // differs from directory value: conflict queue, not overwrite
  const phone = leeton.changes.find((c) => c.field === 'phone')!;
  assert.equal(phone.action, 'confirm');

  const narrandera = diff.rows[2];
  assert.equal(narrandera.outcome, 'review'); // junior qualifier guard: never auto-link
  assert.equal(narrandera.candidateClub?.id, 'c3');

  assert.equal(diff.rows[3].outcome, 'reject'); // school club
  assert.equal(diff.rows[5].outcome, 'duplicate'); // second Griffith listing
  assert.equal(diff.rows[4].outcome, 'add'); // Canberra test club
  assert.equal(diff.rows[6].outcome, 'add'); // Hay Magpies
  assert.equal(diff.rows[7].outcome, 'add'); // Netball NSW peak body
  assert.equal(diff.counts.add, 3);
  assert.equal(diff.counts.update, 2);
  assert.equal(diff.counts.review, 1);
  assert.equal(diff.counts.duplicate, 1);
  assert.equal(diff.counts.reject, 1);
  assert.ok(byName.size === 8);
});

test('re-running the same import changes nothing (idempotent)', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  const rows = rowsToImportRows(parsed, defaultMapping(parsed));
  const first = diffImport(rows, universe);
  const after = applyDiffToUniverse(first, universe);
  // The database dedupes on content hash: every applied row is recognised next time,
  // including the one whose conflict is still waiting in the review queue.
  const importedHashes = new Set(rows.map((r) => contentHashForRow(r, 'fixture.xlsx')));
  const second = diffImport(rows, after, { importedHashes, hashOf: (r) => contentHashForRow(r, 'fixture.xlsx') });
  assert.equal(second.counts.add, 0);
  assert.equal(second.counts.update, 0);
  assert.equal(second.counts.review, 0);
  assert.equal(second.counts.unchanged, 8);
});

test('workbook blanks never overwrite directory values', () => {
  const parsed = parseWorkbook(fixtureBuffer(), 'fixture.xlsx');
  const rows = rowsToImportRows(parsed, defaultMapping(parsed));
  const diff = diffImport(rows, universe);
  const after = applyDiffToUniverse(diff, universe);
  const leeton = after.find((c) => c.id === 'c2')!;
  assert.equal(leeton.website_url, 'https://leetonnetball.example.org'); // workbook blank kept directory value
  assert.equal(leeton.contact_email, 'old@leetonnetball.example.org'); // conflict not applied
});

// --- in-memory store for workflow tests ---------------------------------------

class FakeStore implements ImportStore {
  imports = new Map<string, WorkbookImport>();
  staged = new Map<string, number>(); // runId -> staged count
  processed = new Map<string, Record<string, number>>();
  clubs: UniverseClub[] = [...universe];
  private seq = 0;
  async getSourceId() { return 'src-workbook'; }
  async createImport(rec: any) {
    const imp: WorkbookImport = {
      id: `imp-${++this.seq}`, source_run_id: null, file_name: rec.fileName, file_size_bytes: rec.fileSize,
      uploaded_by: rec.uploadedBy, status: 'parsed', mapping: rec.mapping, payload: rec.payload,
      diff: null, result: null, error_message: null, created_at: new Date().toISOString(), previewed_at: null, applied_at: null,
    };
    this.imports.set(imp.id, imp);
    return imp;
  }
  async getImport(id: string) { return this.imports.get(id) || null; }
  async updateImport(id: string, patch: Partial<WorkbookImport>) { Object.assign(this.imports.get(id)!, patch); }
  async listImports() { return [...this.imports.values()].map(({ payload, diff, ...rest }) => rest); }
  async createRun() { const id = `run-${++this.seq}`; this.staged.set(id, 0); return id; }
  async clearStaged() { for (const k of this.staged.keys()) this.staged.set(k, 0); }
  async stageRecords(_s: string, runId: string, rows: any[]) { this.staged.set(runId, rows.length); return rows.length; }
  async fetchClubs() { return this.clubs; }
  async fetchImportedHashes() { return new Set<string>(); }
  async flipStaged(runId: string) { return this.staged.get(runId) || 0; }
  async processRun(runId: string) {
    // Simulate the database pipeline outcome from the preview diff.
    const imp = [...this.imports.values()].find((i) => i.source_run_id === runId)!;
    const c = imp.diff!.counts;
    const result = { exact: c.update, high: 0, possible: c.review, new: c.add, rejected: c.reject, contact_updates: c.contactFills };
    this.processed.set(runId, result);
    return result;
  }
  async finishRun() {}
  async deleteStaged(runId: string) { this.staged.set(runId, 0); }
}

test('workflow: parse, preview stages without applying, apply writes, cancel discards', async () => {
  const store = new FakeStore();
  const imp = await createParsedImport(store, 'fixture.xlsx', fixtureBuffer(), 'jason@example.com');
  assert.equal(imp.status, 'parsed');

  const previewed = await previewImport(store, imp.id, imp.mapping);
  assert.equal(previewed.status, 'previewed');
  assert.equal(previewed.diff!.counts.add, 3);
  assert.equal(store.processed.size, 0); // nothing applied yet

  const applied = await applyImport(store, imp.id);
  assert.equal(applied.status, 'applied');
  assert.equal(applied.result!.new, 3);
  assert.ok(applied.applied_at);

  await assert.rejects(() => applyImport(store, imp.id), /Run the preview first/);

  const imp2 = await createParsedImport(store, 'fixture.xlsx', fixtureBuffer(), 'jason@example.com');
  await previewImport(store, imp2.id, imp2.mapping);
  const cancelled = await cancelImport(store, imp2.id);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(store.staged.get(cancelled.source_run_id!), 0);
});
