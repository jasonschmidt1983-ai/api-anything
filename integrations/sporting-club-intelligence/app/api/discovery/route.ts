import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
export const dynamic = 'force-dynamic';

const CLUB = 'id,club_name,sport,state,suburb,postcode,lga,website_url,contact_email,phone,good_sports_status,organisation_class';

export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { db } = g;
  const sp = request.nextUrl.searchParams;
  const state = sp.get('state') || null;
  const limit = Math.min(Number(sp.get('limit')) || 50, 200);
  const offset = Math.max(Number(sp.get('offset')) || 0, 0);

  let newQ = db.from('clubs').select('id,club_name,sport,state,suburb,postcode,organisation_class,is_grassroots,website_url,contact_email,phone,record_status,licensed_venue_status,discovered_at,source_registry:discovered_source_id(source_name,trust_level)', { count: 'exact' })
    .eq('origin', 'discovered').order('discovered_at', { ascending: false }).order('club_name').range(offset, offset + limit - 1);
  if (state) newQ = newQ.eq('state', state);
  const grassroots = sp.get('grassroots');
  if (grassroots === '1') newQ = newQ.eq('is_grassroots', true);
  if (grassroots === '0') newQ = newQ.eq('is_grassroots', false);

  let possQ = db.from('source_records').select(`id,extracted_name,extracted_sport,extracted_state,extracted_suburb,extracted_postcode,extracted_website,extracted_email,extracted_phone,match_score,source_url,discovered_at,source_registry(source_name),match_candidates(candidate_club_id,match_score,match_reasons,decision,clubs(${CLUB}))`, { count: 'exact' })
    .eq('match_class', 'possible').eq('processing_status', 'review').order('match_score', { ascending: false }).limit(100);
  if (state) possQ = possQ.eq('extracted_state', state);

  const DUP = 'id,club_name,sport,state,suburb,postcode,lga,website_url,contact_email,phone,good_sports_status,origin,abn';
  const [newClubs, possible, conflicts, updates, matched, dupes] = await Promise.all([
    newQ,
    possQ,
    db.from('contact_change_log').select(`id,field_name,old_value,new_value,contact_kind,evidence_url,confidence,created_at,source_registry(source_name),clubs(${CLUB})`, { count: 'exact' })
      .eq('review_status', 'pending_review').order('created_at', { ascending: false }).limit(100),
    db.from('contact_change_log').select(`id,field_name,old_value,new_value,action,contact_kind,evidence_url,created_at,source_registry(source_name),clubs!inner(id,club_name,sport,state,suburb,origin)`, { count: 'exact' })
      .in('action', ['filled', 'refreshed']).eq('clubs.origin', 'legacy_import').order('created_at', { ascending: false }).limit(100),
    db.from('source_records').select(`id,extracted_name,match_class,match_score,source_url,processed_at,source_registry(source_name),matched:clubs!source_records_matched_club_id_fkey(id,club_name,sport,state,origin)`, { count: 'exact' })
      .in('match_class', ['exact', 'high']).order('processed_at', { ascending: false }).limit(50),
    db.from('club_duplicate_candidates').select(`id,similarity,reasons,a:clubs!club_duplicate_candidates_club_a_fkey(${DUP}),b:clubs!club_duplicate_candidates_club_b_fkey(${DUP})`, { count: 'exact' })
      .eq('decision', 'pending').order('similarity', { ascending: false }).limit(100),
  ]);
  const err = newClubs.error || possible.error || conflicts.error || updates.error || matched.error || dupes.error;
  if (err) return fail(err.message, 500);
  return NextResponse.json({
    newClubs: { rows: newClubs.data, total: newClubs.count },
    possible: { rows: possible.data, total: possible.count },
    conflicts: { rows: conflicts.data, total: conflicts.count },
    updates: { rows: updates.data, total: updates.count },
    matched: { rows: matched.data, total: matched.count },
    dupes: { rows: dupes.data, total: dupes.count },
  });
}

// Review decisions. Every decision is recorded on the match/contact log; nothing is deleted.
export async function POST(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action === 'resolve_match') {
    const decision = String(body.decision);
    if (!['accept', 'new', 'reject'].includes(decision)) return fail('Unknown decision.');
    const { data, error } = await g.db.rpc('resolve_match', { p_source_record_id: body.source_record_id, p_decision: decision, p_club_id: body.club_id ?? null });
    if (error) return fail(error.message, 500);
    return NextResponse.json(data);
  }
  if (body.action === 'resolve_contact') {
    const { data, error } = await g.db.rpc('resolve_contact_conflict', { p_log_id: body.log_id, p_accept: !!body.accept });
    if (error) return fail(error.message, 500);
    return NextResponse.json(data);
  }
  if (body.action === 'resolve_duplicate') {
    const decision = String(body.decision);
    if (!['merge', 'distinct'].includes(decision)) return fail('Unknown decision.');
    const { data, error } = await g.db.rpc('resolve_duplicate', { p_candidate_id: body.pair_id, p_decision: decision, p_keep: body.keep_id ?? null });
    if (error) return fail(error.message, 500);
    return NextResponse.json(data);
  }
  if (body.action === 'approve_club' || body.action === 'reject_club') {
    const { error } = await g.db.from('clubs').update(body.action === 'approve_club'
      ? { record_status: 'active', verification_status: 'source_verified', last_verified_at: new Date().toISOString() }
      : { record_status: 'inactive', verification_status: 'needs_review' }).eq('id', body.club_id).eq('origin', 'discovered');
    if (error) return fail(error.message, 500);
    return NextResponse.json({ ok: true });
  }
  return fail('Unknown action.');
}
