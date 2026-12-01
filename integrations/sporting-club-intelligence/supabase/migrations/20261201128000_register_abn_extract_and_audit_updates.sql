insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, scan_frequency_hours, terms_url, enabled,
  access_status, access_method, licence, robots_status, audit_notes, audited_at, connector_key, trust_level)
values ('ABN Bulk Extract (data.gov.au)', 'Government register (open data)', 'https://data.gov.au/data/dataset/abn-bulk-extract', 'Multi-sport', 'Australia', array['NSW','ACT'], 'directory', 168,
  'https://data.gov.au/data/dataset/abn-bulk-extract', false, 'integrated',
  'Weekly bulk XML extract (~1 GB), processed offline with src/abn-bulk-extract.py: active, non-individual NSW/ACT entities whose names indicate a sporting organisation',
  'CC BY 3.0 AU', 'Allowed (bulk download)',
  'Authoritative for existence, legal name, ABN, entity type, state and postcode. No contact details. Too large to run inside a Vercel function.', now(), null, 'official_register')
on conflict (source_name) do nothing;
update intelligence.source_registry set access_status = 'requires_permission', audited_at = now(),
  access_method = 'Club finder is a PlayHQ widget (clubfinder-phqwidgets.codeware.com.au); data comes from PlayHQ',
  audit_notes = 'Same route as PlayHQ: request organisation data access from Netball NSW.'
where source_name = 'Netball NSW - Club Finder';
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, enabled, access_status, access_method, robots_status, audit_notes, audited_at, trust_level)
values ('Play Rugby League / MySideline club search', 'Registration platform club finder', 'https://www.playrugbyleague.com/', 'Football (Rugby League)', 'Australia', array['NSW','ACT'], 'manual', false,
  'requires_permission', 'Club search runs on MySideline (profile.mysideline.com.au), a registration platform', 'Allowed for playrugbyleague.com',
  'Request club list access from NSWRL / NRL community football.', now(), 'governing_body')
on conflict (source_name) do nothing;
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, enabled, access_status, access_method, robots_status, audit_notes, audited_at, trust_level)
values ('Football NSW - Clubs directory', 'State sporting organisation club directory', 'https://footballnsw.com.au/clubs-directory/', 'Football (Soccer)', 'NSW', array['NSW'], 'manual', false,
 'accessible_not_integrated', 'Curated transcription (checked 30 Nov 2026) held in the Interactive-Seasonal-Sports-Timeline-Planner repo; no automated connector yet', 'Not tested from this workspace (host not on allowlist)',
 '38 NSW League / NPL / academy clubs loaded from the curated seed. Community clubs sit under 30+ associations; a live connector needs footballnsw.com.au access.', now(), 'governing_body')
on conflict (source_name) do nothing;
