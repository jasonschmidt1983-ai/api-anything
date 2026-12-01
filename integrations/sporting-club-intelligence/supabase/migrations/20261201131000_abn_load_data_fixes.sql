-- Data fixes applied after loading the ABN Bulk Extract (1 Dec 2026). Re-runnable.
-- Junior/minor "League" clubs are rugby league clubs.
update intelligence.clubs set sport = 'Football (Rugby League)', organisation_class = case when club_name ~* '\m(junior|minor)\M' then 'junior_club' else organisation_class end,
  is_grassroots = true
where origin='discovered' and sport is null and club_name ~* '\m(junior|minor) league\M' and club_name !~* '(chess|safety|crime)';
-- ABN discoveries with no sport and no club cue go to review (approve or reject in Data Verification).
update intelligence.clubs set record_status = 'needs_review', verification_status = 'needs_review'
where origin='discovered' and discovered_source_id = (select id from intelligence.source_registry where source_name = 'ABN Bulk Extract (data.gov.au)')
  and sport is null and record_status = 'active'
  and club_name !~* '\m(football|club|sport|sports|sporting|fc|afc|united|athletic|athletics|recreation|aquatic|leagues)\M';
update intelligence.clubs set record_status = 'needs_review', verification_status = 'needs_review'
where origin='discovered' and record_status = 'active' and club_name ~* '(\mcouncil\M|sub.?bran|returned (and|&)? ?serv|victims of crime|political|spiritual|osteopath|chess|children.s safety|neighbourhood centre|catholic women|fire ?fighting|gaming)';
-- LGA for clubs with only a postcode, where the original database maps that postcode to one LGA (>= 80% of its clubs).
with pc_lga as (
  select postcode, lga from (
    select postcode, lga, count(*) n, sum(count(*)) over (partition by postcode) tot, row_number() over (partition by postcode order by count(*) desc) rn
    from intelligence.clubs where origin = 'legacy_import' and postcode is not null and lga is not null group by 1, 2) x
  where rn = 1 and n::numeric / tot >= 0.8)
update intelligence.clubs c set lga = p.lga from pc_lga p where c.lga is null and c.postcode = p.postcode;
