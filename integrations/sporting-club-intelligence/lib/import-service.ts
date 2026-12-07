// Workbook import workflow: parse -> preview (dry-run diff, nothing applied) -> apply.
// Preview stages rows as source_records with status 'staged'; clubs are only touched when
// the user confirms, which flips them to 'pending' and runs the existing match pipeline.
import type { Db } from './server';
import { toSourceRow } from './scan';
import type { FoundRecord } from './connectors';
import { diffImport, type ImportDiff, type ImportRow, type UniverseClub } from './import-match';
import { defaultMapping, parseWorkbook, rowsToImportRows, type ParsedWorkbook, type WorkbookMapping } from './workbook-import';

export type ImportStatus = 'parsed' | 'previewed' | 'applying' | 'applied' | 'cancelled' | 'failed';

export type WorkbookImport = {
  id: string;
  source_run_id: string | null;
  file_name: string;
  file_size_bytes: number | null;
  uploaded_by: string | null;
  status: ImportStatus;
  mapping: WorkbookMapping;
  payload: ParsedWorkbook;
  diff: StoredDiff | null;
  result: Record<string, number> | null;
  error_message: string | null;
  created_at: string;
  previewed_at: string | null;
  applied_at: string | null;
};

/** Compact diff projection stored on the import row for the review UI. */
export type StoredDiff = {
  counts: ImportDiff['counts'];
  bySheet: ImportDiff['bySheet'];
  rows: Array<{
    sheet: string; rowIndex: number; name: string; sport: string | null; state: string | null;
    suburb: string | null; postcode: string | null; outcome: string; reason: string; score: number | null;
    clubId: string | null; clubName: string | null;
    changes: Array<{ field: string; label: string; current: string | null; incoming: string | null; action: string }>;
  }>;
};

export function toStoredDiff(diff: ImportDiff): StoredDiff {
  return {
    counts: diff.counts,
    bySheet: diff.bySheet,
    rows: diff.rows.map((c) => ({
      sheet: c.row.sheet, rowIndex: c.row.rowIndex, name: c.row.name, sport: c.row.sport, state: c.row.state,
      suburb: c.row.suburb, postcode: c.row.postcode, outcome: c.outcome, reason: c.reason, score: c.score,
      clubId: (c.matchedClub || c.candidateClub)?.id ?? null,
      clubName: (c.matchedClub || c.candidateClub)?.club_name ?? null,
      changes: c.changes.map((ch) => ({ field: ch.field, label: ch.label, current: ch.current, incoming: ch.incoming, action: ch.action })),
    })),
  };
}

export function rowToFoundRecord(row: ImportRow, fileName: string): FoundRecord {
  return {
    external_id: row.externalId,
    name: row.name,
    sport: row.sport,
    state: row.state,
    suburb: row.suburb,
    postcode: row.postcode,
    lga: row.lga,
    address: row.address,
    email: row.email,
    website: row.website,
    phone: row.phone,
    org_class: row.orgClassHint,
    attributes: {
      notes: row.notes,
      contact_page: row.contactPage,
      good_sports_status: row.goodSportsStatus,
      lga_tbc: row.lgaTbc || undefined,
      email_kind: row.emailKind,
      workbook_sheet: row.sheet,
      workbook_row: row.rowIndex,
      research: fileName,
    },
    source_url: row.contactPage || row.website || `workbook://${fileName}`,
  };
}

/** The content hash the database dedupes on, computed exactly as toSourceRow does. */
export function contentHashForRow(row: ImportRow, fileName: string): string {
  return toSourceRow('workbook', null, rowToFoundRecord(row, fileName)).content_hash;
}

/** Storage operations the workflow needs; Supabase implementation below, in-memory fake in tests. */
export interface ImportStore {
  getSourceId(): Promise<string>;
  createImport(rec: { fileName: string; fileSize: number; uploadedBy: string; mapping: WorkbookMapping; payload: ParsedWorkbook }): Promise<WorkbookImport>;
  getImport(id: string): Promise<WorkbookImport | null>;
  updateImport(id: string, patch: Partial<WorkbookImport>): Promise<void>;
  listImports(limit: number): Promise<Array<Omit<WorkbookImport, 'payload' | 'diff'>>>;
  createRun(sourceId: string, metadata: Record<string, unknown>): Promise<string>;
  clearStaged(sourceId: string): Promise<void>;
  stageRecords(sourceId: string, runId: string, rows: ImportRow[], fileName: string): Promise<number>;
  fetchClubs(): Promise<UniverseClub[]>;
  fetchImportedHashes(sourceId: string): Promise<Set<string>>;
  flipStaged(runId: string): Promise<number>;
  processRun(runId: string): Promise<Record<string, number>>;
  finishRun(runId: string, patch: { status: string; errorMessage?: string; metadata?: Record<string, unknown> }): Promise<void>;
  deleteStaged(runId: string): Promise<void>;
}

export async function createParsedImport(store: ImportStore, fileName: string, buffer: Buffer, uploadedBy: string): Promise<WorkbookImport> {
  const payload = parseWorkbook(buffer, fileName);
  if (!payload.sheets.some((s) => s.rows.length)) throw new Error('No data rows found in that file. Check it is the clubs workbook (.xlsx or .csv).');
  return store.createImport({ fileName, fileSize: buffer.length, uploadedBy, mapping: defaultMapping(payload), payload });
}

export async function previewImport(store: ImportStore, id: string, mapping: WorkbookMapping): Promise<WorkbookImport> {
  const imp = await store.getImport(id);
  if (!imp) throw new Error('Import not found.');
  if (imp.status === 'applied') throw new Error('This import has already been applied. Upload the file again for a new import.');
  const rows = rowsToImportRows(imp.payload, mapping);
  if (!rows.length) throw new Error('No rows to import with that mapping. Include at least one sheet with a club name column.');

  const sourceId = await store.getSourceId();
  await store.clearStaged(sourceId); // supersede any abandoned preview staging
  const runId = await store.createRun(sourceId, { import_id: id, file_name: imp.file_name, preview: true });
  await store.stageRecords(sourceId, runId, rows, imp.file_name);

  const [clubs, importedHashes] = await Promise.all([store.fetchClubs(), store.fetchImportedHashes(sourceId)]);
  const diff = diffImport(rows, clubs, { importedHashes, hashOf: (r) => contentHashForRow(r, imp.file_name) });
  await store.updateImport(id, {
    mapping, source_run_id: runId, diff: toStoredDiff(diff), status: 'previewed',
    previewed_at: new Date().toISOString(), error_message: null,
  });
  return (await store.getImport(id))!;
}

export async function applyImport(store: ImportStore, id: string): Promise<WorkbookImport> {
  const imp = await store.getImport(id);
  if (!imp) throw new Error('Import not found.');
  if (imp.status !== 'previewed' || !imp.source_run_id) throw new Error('Run the preview first, then confirm the import.');
  await store.updateImport(id, { status: 'applying' });
  try {
    await store.flipStaged(imp.source_run_id);
    const result = await store.processRun(imp.source_run_id);
    await store.finishRun(imp.source_run_id, { status: 'succeeded', metadata: { import_id: id, file_name: imp.file_name, result } });
    await store.updateImport(id, { status: 'applied', result, applied_at: new Date().toISOString(), error_message: null });
  } catch (e) {
    const message = (e as Error).message;
    await store.finishRun(imp.source_run_id, { status: 'failed', errorMessage: message }).catch(() => {});
    await store.updateImport(id, { status: 'failed', error_message: message });
    throw e;
  }
  return (await store.getImport(id))!;
}

export async function cancelImport(store: ImportStore, id: string): Promise<WorkbookImport> {
  const imp = await store.getImport(id);
  if (!imp) throw new Error('Import not found.');
  if (imp.status === 'applied') throw new Error('This import has already been applied and cannot be cancelled.');
  if (imp.source_run_id) {
    await store.deleteStaged(imp.source_run_id);
    await store.finishRun(imp.source_run_id, { status: 'failed', errorMessage: 'Import preview cancelled before applying.', metadata: { import_id: id, cancelled: true } });
  }
  await store.updateImport(id, { status: 'cancelled' });
  return (await store.getImport(id))!;
}

// --- Supabase implementation -----------------------------------------------------

const CLUB_FIELDS = 'id,club_name,sport,state,suburb,postcode,lga,website_url,contact_email,phone,good_sports_status,organisation_class,abn,record_status';

export function supabaseImportStore(db: Db): ImportStore {
  return {
    async getSourceId() {
      const { data, error } = await db.from('source_registry').select('id').eq('connector_key', 'workbook_import').maybeSingle();
      if (error || !data) throw new Error('Workbook import source is not registered. Run the workbook import migration first.');
      return data.id;
    },
    async createImport(rec) {
      const { data, error } = await db.from('workbook_imports').insert({
        file_name: rec.fileName, file_size_bytes: rec.fileSize, uploaded_by: rec.uploadedBy,
        status: 'parsed', mapping: rec.mapping, payload: rec.payload,
      }).select('*').single();
      if (error || !data) throw new Error(error?.message || 'Could not save the upload.');
      return data as WorkbookImport;
    },
    async getImport(id) {
      const { data, error } = await db.from('workbook_imports').select('*').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as WorkbookImport) || null;
    },
    async updateImport(id, patch) {
      const { error } = await db.from('workbook_imports').update(patch).eq('id', id);
      if (error) throw new Error(error.message);
    },
    async listImports(limit) {
      const { data, error } = await db.from('workbook_imports')
        .select('id,source_run_id,file_name,file_size_bytes,uploaded_by,status,mapping,result,error_message,created_at,previewed_at,applied_at')
        .order('created_at', { ascending: false }).limit(limit);
      if (error) throw new Error(error.message);
      return data || [];
    },
    async createRun(sourceId, metadata) {
      const { data, error } = await db.from('source_runs')
        .insert({ source_id: sourceId, status: 'running', trigger: 'manual', run_metadata: metadata }).select('id').single();
      if (error || !data) throw new Error(error?.message || 'Could not start the import run.');
      return data.id;
    },
    async clearStaged(sourceId) {
      const { error } = await db.from('source_records').delete().eq('source_id', sourceId).eq('processing_status', 'staged');
      if (error) throw new Error(error.message);
      await db.from('workbook_imports').update({ status: 'cancelled' }).eq('status', 'previewed');
    },
    async stageRecords(sourceId, runId, rows, fileName) {
      let staged = 0;
      for (let i = 0; i < rows.length; i += 400) {
        const batch = rows.slice(i, i + 400).map((r) => ({ ...toSourceRow(sourceId, runId, rowToFoundRecord(r, fileName)), processing_status: 'staged' }));
        const { data, error } = await db.from('source_records')
          .upsert(batch, { onConflict: 'source_id,content_hash', ignoreDuplicates: true }).select('id');
        if (error) throw new Error(error.message);
        staged += data?.length ?? 0;
      }
      return staged;
    },
    async fetchClubs() {
      const clubs: UniverseClub[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await db.from('clubs').select(CLUB_FIELDS)
          .neq('record_status', 'merged').order('id').range(offset, offset + 999);
        if (error) throw new Error(error.message);
        clubs.push(...((data || []) as UniverseClub[]));
        if (!data || data.length < 1000) break;
      }
      return clubs;
    },
    async fetchImportedHashes(sourceId) {
      const hashes = new Set<string>();
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await db.from('source_records').select('content_hash')
          .eq('source_id', sourceId).neq('processing_status', 'staged').order('id').range(offset, offset + 999);
        if (error) throw new Error(error.message);
        for (const r of data || []) hashes.add(r.content_hash);
        if (!data || data.length < 1000) break;
      }
      return hashes;
    },
    async flipStaged(runId) {
      const { data, error } = await db.from('source_records')
        .update({ processing_status: 'pending' }).eq('run_id', runId).eq('processing_status', 'staged').select('id');
      if (error) throw new Error(error.message);
      return data?.length ?? 0;
    },
    async processRun(runId) {
      const result: Record<string, number> = {};
      for (let i = 0; i < 60; i++) {
        const { data, error } = await db.rpc('process_pending_records', { p_run_id: runId, p_limit: 250 });
        if (error) throw new Error(error.message);
        const batch = data as Record<string, number>;
        for (const [k, v] of Object.entries(batch)) result[k] = (result[k] || 0) + v;
        if (Object.values(batch).reduce((x, y) => x + y, 0) - (batch.contact_updates || 0) < 250) break;
      }
      await db.rpc('refresh_run_totals', { p_run_id: runId });
      await db.rpc('detect_duplicate_clubs', { p_min_similarity: 0.8 });
      await db.rpc('refresh_club_scores');
      return result;
    },
    async finishRun(runId, patch) {
      const now = new Date().toISOString();
      const { data: run } = await db.from('source_runs').select('source_id,records_seen').eq('id', runId).maybeSingle();
      const { error } = await db.from('source_runs').update({
        status: patch.status, completed_at: now, error_message: patch.errorMessage ?? null,
        ...(patch.metadata ? { run_metadata: patch.metadata } : {}),
      }).eq('id', runId);
      if (error) throw new Error(error.message);
      if (patch.status === 'succeeded' && run) {
        await db.from('source_registry').update({ last_scanned_at: now }).eq('id', run.source_id);
      }
    },
    async deleteStaged(runId) {
      const { error } = await db.from('source_records').delete().eq('run_id', runId).eq('processing_status', 'staged');
      if (error) throw new Error(error.message);
    },
  };
}
