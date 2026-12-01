import { NextRequest, NextResponse } from 'next/server';
import { guard, fail, isCron, serviceDb } from '../../../lib/server';
import { runScan } from '../../../lib/scan';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Manual scan from the dashboard.
export async function POST(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { source_id } = (await request.json().catch(() => ({}))) as { source_id?: string };
  if (!source_id) return fail('Choose a source to scan.');
  try {
    return NextResponse.json(await runScan(g.db, source_id, 'manual'));
  } catch (e) {
    return fail((e as Error).message, 400);
  }
}

// Scheduled scan (Vercel Cron): scans the enabled connector source that is most overdue.
export async function GET(request: NextRequest) {
  if (!isCron(request)) return fail('Scheduled scans need CRON_SECRET.', 401);
  const db = serviceDb();
  const { data, error } = await db.from('source_registry').select('id,source_name,last_scanned_at,scan_frequency_hours')
    .eq('enabled', true).not('connector_key', 'is', null).order('last_scanned_at', { ascending: true, nullsFirst: true }).limit(1);
  if (error) return fail(error.message, 500);
  const due = data?.[0];
  if (!due) return NextResponse.json({ skipped: 'No enabled connector sources.' });
  const ageHours = due.last_scanned_at ? (Date.now() - Date.parse(due.last_scanned_at)) / 36e5 : Infinity;
  if (ageHours < due.scan_frequency_hours) return NextResponse.json({ skipped: `${due.source_name} is not due yet.` });
  return NextResponse.json(await runScan(db, due.id, 'scheduled'));
}
