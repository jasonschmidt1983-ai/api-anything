-- Refined heuristic: club-like names (RSL/PCYC clubs, "Rugby League" clubs) are not treated as community orgs or leagues.
create or replace function intelligence.classify_organisation(p_name text, p_sport text, p_legacy_type text default null, p_activity text default null)
returns text language sql immutable parallel safe set search_path = '' as $$
  with n as (select ' ' || regexp_replace(lower(coalesce(p_name,'')), '[^a-z0-9]+', ' ', 'g') || ' ' as raw,
                    regexp_replace(' ' || regexp_replace(lower(coalesce(p_name,'')), '[^a-z0-9]+', ' ', 'g') || ' ', ' (rugby league|league tag) ', ' rl ', 'g') as v,
                    lower(coalesce(p_sport,'')) as s, lower(coalesce(p_legacy_type,'')) as t),
  k as (select *, v ~ '\m(club|clubs|fc|afc|jfc|rlfc|jrlfc|rufc|slsc|sc|cc|hc|bc|nc|united|rovers|rangers|wanderers|tigers|lions|bulldogs|eagles|hawks|magpies|sharks|panthers|dragons|saints|blues|giants|swans|cats|bears|bombers|demons|kangaroos|roosters|rabbitohs|warriors|knights|storm|titans|cowboys|broncos|raiders)\M' as clubish from n)
  select case
    when v ~ '\m(dissolved|defunct|wound up|in liquidation)\M' then 'inactive_dissolved'
    when t like 'state sporting%' then 'state_sporting_organisation'
    when (v ~ '^ (nsw|act|new south wales|queensland|victoria|tasmania|western australia|south australia|northern territory|australian|australia) ' or v ~ ' (nsw|act|australia|queensland|victoria|tasmania|wa|sa|nt) (inc|incorporated|ltd|limited) ?$' or v ~ ' (nsw|act|australia|queensland|victoria|tasmania) $')
         and not clubish and v !~ '\m(district|junior|regional|zone|region|valley|city|northern|southern|western|eastern|central|north|south|east|west)\M' then 'state_sporting_organisation'
    when v ~ '\m(pcyc|police citizens|community centre|neighbourhood|scouts?|rotary)\M' and not clubish then 'community_organisation'
    when s ~ 'police citizens|community centre' and not clubish then 'community_organisation'
    when v ~ '\m(stadium|leisure centre|aquatic centre|sports centre|sports complex|recreation centre|showground|racecourse|indoor sports|aquatic)\M' and not clubish then 'sporting_facility'
    when v ~ '\m(school|college|university sport)\M' and v !~ '\m(old|past|old boys|old girls)\M' and not clubish then 'school_program'
    when (v ~ '\m(competition|premiership|tournament|group [0-9]+|zone)\M' or v ~ '\mleague\M') and not clubish then 'league_competition'
    when v ~ '\m(regional|region|district|zone|council)\M' and v ~ '\m(association|council|inc|incorporated)\M' and not clubish then 'regional_association'
    when v ~ '\m(association|assoc|umpires|referees|officials)\M' and not clubish then 'local_association'
    when v ~ '\m(all abilities|inclusive|disabled|disability|special needs|special olympics|deaf|blind|vision impaired|wheelchair|paralympic|riding for the disabled)\M' or s ~ 'disab' then 'inclusive_organisation'
    when v ~ '\m(women|womens|ladies|girls)\M' then 'womens_club'
    when v ~ '\m(junior|juniors|jnr|jfc|jrlfc|youth|minis|little athletics|netsetgo|auskick|nippers)\M' and v ~ '\m(senior|seniors)\M' then 'junior_senior_club'
    when v ~ '\m(junior|juniors|jnr|jfc|jrlfc|youth|minis|little athletics|netsetgo|auskick|nippers)\M' then 'junior_club'
    when v ~ '\m(senior|seniors|masters|veterans|vets|golden oldies)\M' then 'senior_club'
    else 'grassroots_club'
  end from k;
$$;
revoke all on function intelligence.classify_organisation(text,text,text,text) from public, anon, authenticated;
grant execute on function intelligence.classify_organisation(text,text,text,text) to service_role;
update intelligence.clubs set
  organisation_class = intelligence.classify_organisation(club_name, sport, organisation_type, activity_status),
  is_grassroots = intelligence.is_grassroots_class(intelligence.classify_organisation(club_name, sport, organisation_type, activity_status));
