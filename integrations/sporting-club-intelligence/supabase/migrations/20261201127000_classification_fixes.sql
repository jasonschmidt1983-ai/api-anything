-- Classification fixes after reviewing discovered organisations.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.classify_organisation(text,text,text,text)'::regprocedure);
  def := replace(def, '    when v ~ ''\m(pcyc|police citizens|community centre|neighbourhood|scouts?|rotary)\M'' and not clubish then ''community_organisation''',
    '    when v ~ ''\m(riding for the disabled|rda|wheelchair|special olympics|deaf|blind|vision impaired|all abilities|disability|disabled|special needs|para)\M'' and v !~ ''\m(australia|australian)\M'' then ''inclusive_organisation''
    when v ~ ''\mbranch\M'' and not clubish then ''regional_association''
    when v ~ ''\m(pcyc|police citizens|community centre|neighbourhood|scouts?|rotary)\M'' and not clubish then ''community_organisation''');
  if def not like '%riding for the disabled|rda|wheelchair%' then raise exception 'patch did not apply'; end if;
  execute def;
end $$;

update intelligence.clubs c set organisation_class = intelligence.classify_organisation(c.club_name, c.sport, c.organisation_type, c.activity_status),
  is_grassroots = intelligence.is_grassroots_class(intelligence.classify_organisation(c.club_name, c.sport, c.organisation_type, c.activity_status))
where c.licensed_venue_status is null and c.record_status <> 'merged';

update intelligence.clubs set organisation_class = 'grassroots_club', is_grassroots = true, sport = coalesce(sport, 'Bowls')
where licensed_venue_status is not null and organisation_class = 'community_organisation'
  and club_name ~* '\mbowl(ing|s)?\M' and club_name !~* '(ten.?pin|rsl|services|workers|leagues|diggers)';

update intelligence.clubs set record_status = 'needs_review', verification_status = 'needs_review'
where origin = 'discovered' and club_name ~* '\m(theatre|theater|arts|music|musicians)\M' and licensed_venue_status is null;
