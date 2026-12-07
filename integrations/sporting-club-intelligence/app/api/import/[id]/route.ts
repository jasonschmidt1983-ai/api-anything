import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../../lib/server';
import { applyImport, cancelImport, previewImport, supabaseImportStore } from '../../../../lib/import-service';
import { importView } from '../route';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// One import: current state plus a page of dry-run rows (?category=add&offset=0&limit=50).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { id } = await params;
  try {
    const imp = await supabaseImportStore(g.db).getImport(id);
    if (!imp) return fail('Import not found.', 404);
    const sp = request.nextUrl.searchParams;
    return NextResponse.json(importView(imp, {
      category: sp.get('category') || 'add',
      offset: Math.max(Number(sp.get('offset')) || 0, 0),
      limit: Math.min(Number(sp.get('limit')) || 50, 200),
    }));
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}

// Actions: preview (dry-run diff with the confirmed mapping), apply (write), cancel (discard staging).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, any>;
  const store = supabaseImportStore(g.db);
  try {
    if (body.action === 'preview') {
      if (!body.mapping || typeof body.mapping !== 'object') return fail('Confirm the column mapping first.');
      const imp = await previewImport(store, id, body.mapping);
      return NextResponse.json(importView(imp));
    }
    if (body.action === 'apply') {
      const imp = await applyImport(store, id);
      return NextResponse.json(importView(imp));
    }
    if (body.action === 'cancel') {
      const imp = await cancelImport(store, id);
      return NextResponse.json(importView(imp));
    }
    return fail('Unknown action.');
  } catch (e) {
    return fail((e as Error).message, 400);
  }
}
