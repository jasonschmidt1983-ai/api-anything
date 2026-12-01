-- Source audit (1 Dec 2026) and connector registration. Statuses reflect what was actually tested, not intent.
alter table intelligence.source_records add column if not exists extracted_attributes jsonb not null default '{}'::jsonb;

-- Licensed-venue directories populate licensed_venue_status on matched or newly created clubs (only where blank).
create or replace function intelligence.process_pending_records(p_run_id uuid default null, p_limit integer default 5000)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rec record; res jsonb; n_exact int := 0; n_high int := 0; n_possible int := 0; n_new int := 0; n_rej int := 0; n_upd int := 0;
begin
  for rec in select id from intelligence.source_records
             where processing_status = 'pending' and (p_run_id is null or run_id = p_run_id)
             order by discovered_at, id limit p_limit loop
    res := intelligence.process_source_record(rec.id);
    case res->>'class' when 'exact' then n_exact := n_exact + 1; when 'high' then n_high := n_high + 1;
      when 'possible' then n_possible := n_possible + 1; when 'new' then n_new := n_new + 1; else n_rej := n_rej + 1; end case;
    n_upd := n_upd + coalesce((res->>'contact_updates')::int, 0);
    update intelligence.clubs c set licensed_venue_status = sr.extracted_attributes->>'licensed_venue_status'
    from intelligence.source_records sr
    where sr.id = rec.id and c.id = sr.matched_club_id and c.licensed_venue_status is null
      and sr.extracted_attributes ? 'licensed_venue_status';
  end loop;
  if p_run_id is not null then
    update intelligence.source_runs set records_new = n_new, records_matched = n_exact + n_high,
      records_possible_duplicates = n_possible, records_review = n_possible, records_contacts_updated = n_upd
    where id = p_run_id;
  end if;
  return jsonb_build_object('exact', n_exact, 'high', n_high, 'possible', n_possible, 'new', n_new, 'rejected', n_rej, 'contact_updates', n_upd);
end $$;
revoke all on function intelligence.process_pending_records(uuid, integer) from public, anon, authenticated;
grant execute on function intelligence.process_pending_records(uuid, integer) to service_role;

-- New sources.
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, scan_frequency_hours, terms_url, enabled,
  access_status, access_method, licence, robots_status, audit_notes, audited_at, connector_key, trust_level)
values
 ('ClubsNSW - Your Local Club finder', 'Peak body licensed club directory', 'https://www.yourlocalclub.com.au/', 'Multi-sport', 'NSW', array['NSW','ACT'], 'api', 168,
  'https://www.clubsnsw.com.au/privacy-policy', true, 'integrated',
  'Public WP Store Locator search endpoint used by the site''s own club finder (admin-ajax store_search), 4 searches per scan',
  'Public directory; no reuse licence stated', 'Allowed (admin-ajax explicitly allowed; Crawl-delay 10s on clubsnsw.com.au respected)',
  '1,091 ClubsNSW member clubs with address, coordinates, phone and website. Licensed venues: sporting clubs (bowls, golf, sailing) plus RSL/leagues/community clubs, classified separately.',
  now(), 'clubsnsw_your_local_club', 'governing_body'),
 ('ACNC Charity Register (data.gov.au)', 'Government register (open data)', 'https://data.gov.au/data/dataset/acnc-register', 'Multi-sport', 'Australia', array['NSW','ACT'], 'api', 720,
  'https://data.gov.au/data/dataset/acnc-register', true, 'integrated',
  'Bulk CSV download (CKAN resource), filtered to NSW/ACT sporting organisations by name', 'CC BY 3.0 AU', 'Allowed',
  'Refreshed by ACNC weekly. Gives ABN, legal name, street address and website for clubs registered as charities.',
  now(), 'acnc_register_nsw_act', 'official_register'),
 ('OpenStreetMap - Overpass API', 'Open community map data', 'https://overpass-api.de/', 'Multi-sport', 'NSW/ACT', array['NSW','ACT'], 'api', 720,
  'https://www.openstreetmap.org/copyright', true, 'untested',
  'Overpass QL query: club=sport or leisure=sports_club with a name, inside the NSW and ACT boundaries', 'ODbL 1.0 (attribution required)', 'API intended for this use',
  'Connector built. Not reachable from the build workspace (proxy timeout); runs from the Vercel server. New clubs from this lower-trust source are created as needs_review.',
  now(), 'osm_overpass_nsw_act', 'open_community'),
 ('SA Sports Vouchers - registered club venues (data.sa.gov.au)', 'Government register (open data)', 'https://data.sa.gov.au/data/dataset/sports-and-activity-providers-registered-for-sport-vouchers', 'Multi-sport', 'SA', array['SA'], 'api', 720,
  null, false, 'accessible_not_integrated', 'CSV download', 'CC BY 4.0', 'Allowed',
  'Verified 1,737 SA club venues with sport, address, email and website. Not loaded: outside the current NSW/ACT focus.', now(), null, 'official_register'),
 ('QLD Get Started / Active Clubs registers (data.qld.gov.au)', 'Government register (open data)', 'https://www.data.qld.gov.au/dataset/get-started-registered-clubs', 'Multi-sport', 'QLD', array['QLD'], 'api', 720,
  null, false, 'accessible_not_integrated', 'XLSX download', 'CC BY 4.0', 'Download returned HTTP 202 challenge to automated client',
  'Listed QLD clubs registered for Get Started vouchers and Active Clubs grants. Outside NSW/ACT focus; retry from server later.', now(), null, 'official_register')
on conflict (source_name) do update set access_status = excluded.access_status, access_method = excluded.access_method, licence = excluded.licence,
  robots_status = excluded.robots_status, audit_notes = excluded.audit_notes, audited_at = excluded.audited_at, connector_key = excluded.connector_key,
  trust_level = excluded.trust_level, enabled = excluded.enabled;

-- Existing sources: integrated connectors.
update intelligence.source_registry set connector_key = 'clubsact_member_clubs', trust_level = 'governing_body', enabled = true, access_status = 'integrated',
  access_method = 'WordPress REST list (/wp-json/wp/v2/club) plus each public club page for website and phone', robots_status = 'Allowed',
  licence = 'Public directory; no reuse licence stated', audited_at = now(),
  audit_notes = '41 ClubsACT member clubs (licensed venues).'
where source_name = 'Clubs ACT - Member Club Directory';
update intelligence.source_registry set connector_key = 'capital_football_directory', trust_level = 'governing_body', enabled = true, access_status = 'integrated',
  scan_method = 'html', access_method = 'Public HTML club directory (one block per club with website or email link)', robots_status = 'Allowed (Allow: /)', audited_at = now(),
  audit_notes = '41 affiliated football clubs in the ACT and southern NSW. State inferred from town names.'
where source_name = 'Capital Football - Club Directory';

-- Existing sources: audit outcomes.
update intelligence.source_registry s set access_status = v.status, access_method = v.method, robots_status = v.robots, audit_notes = v.notes, audited_at = now(),
  trust_level = coalesce(v.trust, s.trust_level)
from (values
 ('ACT Government - Find a Sport or Recreation Organisation', 'blocked', 'HTML directory', 'HTTP 403 to automated requests (web application firewall)', '64 records were captured manually earlier and are processed through matching. Ask ACT Sport and Recreation for a data extract.', 'official_register'),
 ('NSW Government - Recognised Sporting Organisations', 'not_club_level', 'HTML list', 'Not tested', 'Lists state sporting organisations, not clubs. 15 records captured manually earlier.', 'official_register'),
 ('Australian Sports Commission - Australian Sports Directory', 'not_club_level', 'HTML directory', 'Allowed (Crawl-delay 500s)', 'National sporting organisations only.', 'official_register'),
 ('Sport Integrity Australia - National Integrity Framework Signatories', 'not_club_level', 'HTML list', 'Not tested', 'National sporting organisations only.', 'official_register'),
 ('Touch Football Australia - Club Directory', 'not_club_level', 'HTML page', 'Allowed', 'Verified: page lists state Touch bodies only, not clubs.', null),
 ('Capital Football', 'not_club_level', 'Association website', 'Allowed', 'Use the Capital Football - Club Directory source instead.', null),
 ('PlayCricket - Club and Program Search', 'requires_permission', 'Undocumented vendor search API (pulselive ca-search) behind the website', 'Allowed', 'No published API or reuse terms. Request a club extract or API access from Cricket Australia / Cricket NSW.', null),
 ('PlayHQ', 'requires_permission', 'Official PlayHQ API requires a tenant API key issued via a sport partner', 'Public pages allowed; AI user-agents restricted on registration paths', 'Ask a governing body that uses PlayHQ to grant read access to organisation data.', null),
 ('PlayHQ - Public Organisation Discovery', 'requires_permission', 'See PlayHQ', 'See PlayHQ', 'Duplicate of PlayHQ entry.', null),
 ('RevolutioniseSPORT', 'requires_permission', 'No public directory API', 'Not tested', 'Club data held per association; needs partner access.', null),
 ('Play AFL - Canberra Club Directory', 'requires_permission', 'Undocumented API (api.play.afl) behind the club finder', 'Public pages allowed', '3 named contacts were captured manually earlier. Request access from AFL NSW/ACT.', null),
 ('Netball NSW - Club Finder', 'accessible_not_integrated', 'JavaScript map; data endpoint not yet identified', 'Allowed for public pages', 'Next candidate connector for NSW netball clubs.', null),
 ('Tennis ACT - Annual Report 2024-25 Affiliates', 'accessible_not_integrated', 'PDF annual report', 'Not tested', 'Manual extraction only.', null)
) as v(name, status, method, robots, notes, trust)
where s.source_name = v.name;

-- Earlier manual captures: queue them for the new matching pipeline (they were sitting in review with no match decision).
update intelligence.source_records set processing_status = 'pending' where processing_status = 'review' and match_class is null;
