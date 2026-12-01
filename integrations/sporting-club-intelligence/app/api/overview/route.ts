import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { db } = g;
  const [stats, options, recent, runs] = await Promise.all([
    db.rpc('dashboard_stats'),
    db.rpc('filter_options'),
    db.from('clubs').select('id,club_name,sport,state,suburb,postcode,organisation_class,website_url,contact_email,phone,discovered_at,record_status,licensed_venue_status,source_registry:discovered_source_id(source_name)')
      .eq('origin', 'discovered').order('discovered_at', { ascending: false }).limit(8),
    db.from('source_runs').select('id,status,trigger,started_at,completed_at,records_seen,records_new,records_matched,records_contacts_updated,records_possible_duplicates,error_message,source_registry(source_name)')
      .order('started_at', { ascending: false }).limit(8),
  ]);
  const err = stats.error || options.error || recent.error || runs.error;
  if (err) return fail(err.message, 500);
  return NextResponse.json({ stats: stats.data, options: options.data, recent: recent.data, runs: runs.data, user: g.email });
}
