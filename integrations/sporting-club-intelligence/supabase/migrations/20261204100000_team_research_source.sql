-- Team-researched data (trust level 'manual') is treated like an official source: new clubs are active and it may refresh unevidenced contacts.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_source_record(uuid)'::regprocedure);
  def := replace(def, 'v_trust in (''official_register'',''governing_body'') then ''active''', 'v_trust in (''official_register'',''governing_body'',''manual'') then ''active''');
  def := replace(def, 'v_trust in (''official_register'',''governing_body'') then ''source_verified''', 'v_trust in (''official_register'',''governing_body'',''manual'') then ''source_verified''');
  if position('''governing_body'',''manual'') then ''active''' in def) = 0 then raise exception 'process patch did not apply'; end if;
  execute def;
  def := pg_get_functiondef('intelligence.apply_contact_value(uuid,text,text,uuid,uuid,text,text)'::regprocedure);
  def := replace(def, 'p_trust in (''official_register'',''governing_body'',''club_self_published'')', 'p_trust in (''official_register'',''governing_body'',''club_self_published'',''manual'')');
  if position('''club_self_published'',''manual'')' in def) = 0 then raise exception 'contact patch did not apply'; end if;
  execute def;
end $$;

insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, enabled, access_status, access_method,
  licence, robots_status, audit_notes, audited_at, trust_level)
values ('ACT club contacts (team research, Dec 2026)', 'Team research spreadsheet', 'https://www.sport.act.gov.au/', 'Multi-sport', 'ACT', array['ACT'], 'manual', false,
  'integrated', 'Spreadsheet ACT_sporting_clubs_contacts.xlsx: ACT Government sport organisation list plus each organisation''s own site; checked by hand',
  'Public information', 'n/a (manual research)',
  '367 community clubs and 78 peak bodies with website, email, phone and contact page. School clubs (48) excluded by the researcher. No emails or phones were guessed.',
  now(), 'manual')
on conflict (source_name) do nothing;
