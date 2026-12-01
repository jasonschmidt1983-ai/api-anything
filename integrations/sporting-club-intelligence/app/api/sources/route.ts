import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { db } = g;
  const [sources, runs, links] = await Promise.all([
    db.from('source_registry').select('id,source_name,source_type,base_url,sport,region,state_scope,scan_method,scan_frequency_hours,terms_url,enabled,last_scanned_at,access_status,access_method,licence,robots_status,audit_notes,audited_at,connector_key,trust_level,record_yield').order('source_name'),
    db.from('source_runs').select('id,source_id,status,trigger,started_at,completed_at,records_seen,records_new,records_matched,records_contacts_updated,records_possible_duplicates,records_review,error_message,run_metadata,source_registry(source_name)').order('started_at', { ascending: false }).limit(40),
    db.from('club_source_links').select('source_id'),
  ]);
  const err = sources.error || runs.error || links.error;
  if (err) return fail(err.message, 500);
  const linkCount: Record<string, number> = {};
  for (const l of links.data || []) linkCount[l.source_id] = (linkCount[l.source_id] || 0) + 1;
  return NextResponse.json({
    sources: (sources.data || []).map((s) => ({ ...s, linked_clubs: linkCount[s.id] || 0 })),
    runs: runs.data,
    cron: !!process.env.CRON_SECRET,
  });
}
