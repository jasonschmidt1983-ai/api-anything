import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
import { createParsedImport, supabaseImportStore, type WorkbookImport } from '../../../lib/import-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_BYTES = 20 * 1024 * 1024;

/** Shape the import for the UI: sheet structure and mapping, without the full row payload. */
export function importView(imp: WorkbookImport, diffPage?: { category: string; offset: number; limit: number }) {
  const sheets = imp.payload.sheets.map((s) => ({
    name: s.name,
    headers: s.headers,
    rowCount: s.rows.length,
    sample: s.rows.slice(0, 5),
  }));
  let diff: unknown = null;
  if (imp.diff) {
    const category = diffPage?.category || 'add';
    const offset = diffPage?.offset || 0;
    const limit = diffPage?.limit || 50;
    const rows = imp.diff.rows.filter((r) => r.outcome === category);
    diff = {
      counts: imp.diff.counts,
      bySheet: imp.diff.bySheet,
      category,
      total: rows.length,
      offset,
      rows: rows.slice(offset, offset + limit),
    };
  }
  return {
    id: imp.id, file_name: imp.file_name, file_size_bytes: imp.file_size_bytes, uploaded_by: imp.uploaded_by,
    status: imp.status, mapping: imp.mapping, sheets, diff, result: imp.result,
    error_message: imp.error_message, created_at: imp.created_at, previewed_at: imp.previewed_at, applied_at: imp.applied_at,
  };
}

// Recent imports for the Import page history list.
export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  try {
    const imports = await supabaseImportStore(g.db).listImports(10);
    return NextResponse.json({ imports });
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

// Upload a workbook: parse it and return sheet structure + default column mapping.
// Nothing is staged or applied at this step.
export async function POST(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return fail('Choose a workbook file (.xlsx or .csv) to upload.');
  if (!/\.(xlsx|csv)$/i.test(file.name)) return fail('That file type is not supported. Upload the clubs workbook as .xlsx or .csv.');
  if (file.size > MAX_BYTES) return fail('That file is over 20 MB. The clubs workbook should be well under that.');
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const imp = await createParsedImport(supabaseImportStore(g.db), file.name, buffer, g.email);
    return NextResponse.json(importView(imp));
  } catch (e) {
    return fail((e as Error).message, 400);
  }
}
