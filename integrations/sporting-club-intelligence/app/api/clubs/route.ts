import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
export const dynamic = 'force-dynamic';

const FILTERS = ['q', 'state', 'sport', 'lga', 'suburb', 'good_sports', 'class', 'contact', 'verified', 'origin', 'record_status', 'sort'] as const;

export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const sp = request.nextUrl.searchParams;
  const args: Record<string, string | number | null> = {};
  for (const f of FILTERS) args[`p_${f}`] = sp.get(f)?.trim() || null;
  args.p_limit = Math.min(Number(sp.get('limit')) || 50, 200);
  args.p_offset = Math.max(Number(sp.get('offset')) || 0, 0);
  const { data, error } = await g.db.rpc('search_clubs', args);
  if (error) return fail(error.message, 500);
  return NextResponse.json(data);
}
