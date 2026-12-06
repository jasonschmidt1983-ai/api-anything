import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../../lib/server';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Unknown club.', 404);
  const { db } = g;
  const [club, links, history, contacts, observations, opportunities, activities, score, records, portfolio] = await Promise.all([
    db.from('clubs').select('*').eq('id', id).maybeSingle(),
    db.from('club_source_links').select('id,source_url,external_id,first_seen_at,last_seen_at,source_registry(source_name,source_type,trust_level,licence)').eq('club_id', id).order('last_seen_at', { ascending: false }),
    db.from('contact_change_log').select('id,field_name,old_value,new_value,action,review_status,contact_kind,evidence_url,confidence,created_at,source_registry(source_name)').eq('club_id', id).order('created_at', { ascending: false }).limit(100),
    db.from('club_contacts').select('*').eq('club_id', id).order('created_at', { ascending: false }),
    db.from('enrichment_observations').select('*').eq('club_id', id).order('observed_at', { ascending: false }).limit(50),
    db.from('club_opportunities').select('*').eq('club_id', id).order('created_at', { ascending: false }),
    db.from('outreach_activities').select('*').eq('club_id', id).order('activity_at', { ascending: false }).limit(30),
    db.from('club_scores').select('*').eq('club_id', id).maybeSingle(),
    db.from('source_records').select('id,extracted_name,match_class,match_score,processing_status,source_url,discovered_at,raw_payload,source_registry(source_name)').eq('matched_club_id', id).order('discovered_at', { ascending: false }).limit(20),
    db.from('club_portfolio_assignments').select('portfolio_key,owner_label,cohort,assignment_status,assigned_at').eq('club_id', id),
  ]);
  const err = club.error || links.error || history.error || contacts.error || observations.error || opportunities.error || activities.error || score.error || records.error || portfolio.error;
  if (err) return fail(err.message, 500);
  if (!club.data) return fail('Club not found.', 404);
  return NextResponse.json({
    club: club.data, links: links.data, history: history.data, contacts: contacts.data, observations: observations.data,
    opportunities: opportunities.data, activities: activities.data, score: score.data, records: records.data, portfolio: portfolio.data,
  });
}

// Staff edits: each change is logged with the signed-in editor's email as the source.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Unknown club.', 404);
  const body = (await request.json().catch(() => ({}))) as { changes?: Record<string, string | null> };
  if (!body.changes || typeof body.changes !== 'object') return fail('Nothing to save.');
  const { data, error } = await g.db.rpc('staff_update_club', { p_club_id: id, p_changes: body.changes, p_editor: g.email });
  if (error) return fail(error.message, 500);
  const res = data as { error?: string; updated?: number };
  if (res?.error === 'invalid_email') return fail('That email address does not look right.');
  if (res?.error) return fail('Could not save these changes.');
  return NextResponse.json(res);
}
