import { NextRequest, NextResponse } from 'next/server';
import { guard, fail } from '../../../lib/server';
export const dynamic = 'force-dynamic';

// The ACT pilot portfolio, kept as its own feature (it no longer limits the rest of the dashboard).
export async function GET(request: NextRequest) {
  const g = await guard(request);
  if (!g.ok) return g.res;
  const portfolio = request.nextUrl.searchParams.get('portfolio') || 'jasons-act-clubs';
  const { data, error } = await g.db.from('club_portfolio_assignments')
    .select('club_id,owner_label,cohort,assignment_status,assigned_at,clubs(id,club_name,sport,state,lga,suburb,postcode,good_sports_status,organisation_class,website_url,contact_email,phone,contact_score,last_verified_at,club_scores(total_score,priority_band))')
    .eq('portfolio_key', portfolio).eq('assignment_status', 'active');
  if (error) return fail(error.message, 500);
  const rows = (data || []).map((a: any) => ({ ...a.clubs, total_score: a.clubs?.club_scores?.total_score ?? null, priority_band: a.clubs?.club_scores?.priority_band ?? null, cohort: a.cohort, owner_label: a.owner_label }))
    .sort((x: any, y: any) => (y.total_score || 0) - (x.total_score || 0));
  return NextResponse.json({ portfolio, rows });
}
