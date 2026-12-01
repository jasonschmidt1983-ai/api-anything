import { createHash } from 'node:crypto';
import type { Db } from './server';
import { CONNECTORS, type FoundRecord } from './connectors';

export function toSourceRow(sourceId: string, runId: string | null, r: FoundRecord) {
  const payload = {
    name: r.name, sport: r.sport ?? null, state: r.state ?? null, suburb: r.suburb ?? null, postcode: r.postcode ?? null,
    address: r.address ?? null, website: r.website ?? null, email: r.email ?? null, phone: r.phone ?? null, abn: r.abn ?? null,
    attributes: r.attributes ?? {},
  };
  return {
    source_id: sourceId, run_id: runId, external_id: r.external_id, source_url: r.source_url, raw_payload: payload,
    extracted_name: r.name, extracted_sport: r.sport ?? null, extracted_suburb: r.suburb ?? null, extracted_state: r.state ?? null,
    extracted_postcode: r.postcode ?? null, extracted_email: r.email ?? null, extracted_website: r.website ?? null,
    extracted_phone: r.phone ?? null, extracted_address: r.address ?? null, extracted_lga: r.lga ?? null, extracted_abn: r.abn ?? null,
    extracted_latitude: r.latitude ?? null, extracted_longitude: r.longitude ?? null, extracted_class: r.org_class ?? null,
    extracted_attributes: r.attributes ?? {},
    // Unchanged records hash identically, so a rescan only re-matches what actually changed at the source.
    content_hash: createHash('sha256').update(JSON.stringify([r.external_id, payload])).digest('hex'),
  };
}

export type ScanSummary = { run_id: string; status: string; seen: number; stored: number; result: Record<string, number>; notes: string[]; error?: string };

export async function runScan(db: Db, sourceId: string, trigger: 'manual' | 'scheduled'): Promise<ScanSummary> {
  const { data: src, error: srcErr } = await db.from('source_registry').select('id,source_name,connector_key').eq('id', sourceId).maybeSingle();
  if (srcErr || !src) throw new Error(srcErr?.message || 'Source not found.');
  const connector = src.connector_key ? CONNECTORS[src.connector_key] : undefined;
  if (!connector) throw new Error(`${src.source_name} has no working connector yet.`);

  const { data: run, error: runErr } = await db.from('source_runs')
    .insert({ source_id: sourceId, status: 'running', trigger, run_metadata: { connector: connector.key } }).select('id').single();
  if (runErr || !run) throw new Error(runErr?.message || 'Could not start run.');

  try {
    const { records, notes } = await connector.run();
    let stored = 0;
    for (let i = 0; i < records.length; i += 400) {
      const rows = records.slice(i, i + 400).map((r) => toSourceRow(sourceId, run.id, r));
      const { data, error } = await db.from('source_records')
        .upsert(rows, { onConflict: 'source_id,content_hash', ignoreDuplicates: true }).select('id');
      if (error) throw new Error(error.message);
      stored += data?.length ?? 0;
    }
    // Match in batches so each database call stays short; totals are then derived from the run's records.
    const result: Record<string, number> = {};
    for (let i = 0; i < 40; i++) {
      const { data, error: procErr } = await db.rpc('process_pending_records', { p_run_id: run.id, p_limit: 250 });
      if (procErr) throw new Error(procErr.message);
      const batch = data as Record<string, number>;
      for (const [k, v] of Object.entries(batch)) result[k] = (result[k] || 0) + v;
      if (Object.values(batch).reduce((x, y) => x + y, 0) - (batch.contact_updates || 0) < 250) break;
    }
    await db.rpc('refresh_run_totals', { p_run_id: run.id });
    // New records can reveal duplicates already in the database; scores pick up new contact details.
    await db.rpc('detect_duplicate_clubs', { p_min_similarity: 0.8 });
    await db.rpc('refresh_club_scores');
    const now = new Date().toISOString();
    await db.from('source_runs').update({
      status: 'succeeded', completed_at: now, records_seen: records.length,
      run_metadata: { connector: connector.key, notes, unchanged: records.length - stored, result },
    }).eq('id', run.id);
    await db.from('source_registry').update({ last_scanned_at: now, record_yield: records.length, access_status: 'integrated' }).eq('id', sourceId);
    return { run_id: run.id, status: 'succeeded', seen: records.length, stored, result, notes };
  } catch (e) {
    const message = (e as Error).message;
    await db.from('source_runs').update({ status: 'failed', completed_at: new Date().toISOString(), error_message: message }).eq('id', run.id);
    return { run_id: run.id, status: 'failed', seen: 0, stored: 0, result: {}, notes: [], error: message };
  }
}
