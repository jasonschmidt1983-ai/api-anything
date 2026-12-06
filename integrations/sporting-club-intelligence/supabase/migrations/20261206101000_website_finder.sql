-- Website finder: for clubs with no website, try a few addresses built from the club's name and keep one only when the page
-- clearly belongs to that club (distinctive name word + sport/club word + NSW/ACT locality, and not a parked domain).
-- Found sites only fill blanks (open_community trust); website enrichment then reads their contact details.
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, scan_frequency_hours, enabled,
  access_status, access_method, licence, robots_status, audit_notes, audited_at, trust_level)
values ('Website finder (name-based address check)', 'Derived: verified club websites', 'https://', 'Multi-sport', 'NSW/ACT', array['NSW','ACT'], 'html', 720, true,
  'integrated', 'Tries up to 5 addresses built from each club name (.com.au/.org.au) and keeps a site only if its page names the club, its sport and an NSW/ACT locality',
  'Public websites', 'Homepage only', 'Fills blank websites only; never overwrites. Parked and for-sale domains are rejected.', now(), 'open_community')
on conflict (source_name) do nothing;

create table if not exists intelligence.domain_checks (
  id bigserial primary key,
  club_id uuid not null references intelligence.clubs(id),
  url text not null,
  request_id bigint,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  status text,
  hops int not null default 0
);
create index if not exists domain_checks_club_idx on intelligence.domain_checks (club_id);
create index if not exists domain_checks_pending_idx on intelligence.domain_checks (processed_at) where processed_at is null;
alter table intelligence.domain_checks enable row level security;
revoke all on intelligence.domain_checks from public, anon, authenticated;
grant select, insert, update, delete on intelligence.domain_checks to service_role;

-- Candidate addresses from a club name.
create or replace function intelligence.candidate_domains(p_name text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  with w as (
    select array(select x from unnest(regexp_split_to_array(trim(regexp_replace(lower(replace(coalesce(p_name,''),'&',' and ')), '[^a-z0-9 ]', ' ', 'g')), '\s+')) x
                 where x <> '' and x !~ '^(inc|incorporated|limited|ltd|the|co|operative|cooperative|assn|association)$') a
  ), s as (
    select array_to_string(a, '') full_s,
           array_to_string(array(select x from unnest(a) x where x <> 'club'), '') noclub,
           replace(array_to_string(a, ''), 'footballclub', 'fc') fc
    from w where array_length(a, 1) between 2 and 7
  )
  select array(select distinct d from (values (full_s || '.com.au'), (noclub || '.com.au'), (full_s || '.org.au'), (noclub || '.org.au'), (fc || '.com.au')) v(d)
               where length(d) <= 60 and d !~ '^\.') from s;
$$;

create or replace function intelligence.enqueue_domain_checks(p_clubs integer default 60)
returns integer language plpgsql security definer set search_path = '' as $$
declare c record; d text; n int := 0; ua jsonb := '{"User-Agent":"SportingClubIntelligence/0.3 (club website check)"}';
begin
  for c in
    select cl.id, cl.club_name from intelligence.clubs cl
    where cl.website_url is null and cl.state in ('NSW','ACT') and cl.record_status = 'active'
      and not exists (select 1 from intelligence.domain_checks x where x.club_id = cl.id)
    order by cl.is_grassroots desc nulls last, cl.origin desc, cl.id
    limit p_clubs
  loop
    foreach d in array coalesce(intelligence.candidate_domains(c.club_name), '{}') loop
      insert into intelligence.domain_checks (club_id, url, request_id) values (c.id, 'https://' || d || '/', net.http_get('https://' || d || '/', '{}'::jsonb, ua, 15000));
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function intelligence.process_domain_checks(p_limit integer default 1500)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; resp record; cl record; body text; loc text; tok text; v_src uuid; n_found int := 0; n_done int := 0;
  ua jsonb := '{"User-Agent":"SportingClubIntelligence/0.3 (club website check)"}';
begin
  select id into v_src from intelligence.source_registry where source_name = 'Website finder (name-based address check)';
  for r in select * from intelligence.domain_checks where processed_at is null
           and (exists (select 1 from net._http_response x where x.id = request_id) or requested_at < now() - interval '15 minutes')
           order by id limit p_limit loop
    select * into resp from net._http_response x where x.id = r.request_id;
    n_done := n_done + 1;
    if resp.id is null or resp.status_code is null then
      update intelligence.domain_checks set processed_at = now(), status = 'no_site' where id = r.id; continue;
    end if;
    -- Follow one or two same-site redirects (http->https, bare->www, landing paths).
    if resp.status_code between 300 and 399 and r.hops < 2 then
      loc := resp.headers->>'Location';
      if loc is null then loc := resp.headers->>'location'; end if;
      if loc is not null and loc ~* '^https?://' and intelligence.web_domain(loc) like '%' || replace(intelligence.web_domain(r.url), 'www.', '') then
        insert into intelligence.domain_checks (club_id, url, request_id, hops) values (r.club_id, loc, net.http_get(loc, '{}'::jsonb, ua, 15000), r.hops + 1);
      end if;
      update intelligence.domain_checks set processed_at = now(), status = 'redirect' where id = r.id; continue;
    end if;
    if resp.status_code <> 200 then
      update intelligence.domain_checks set processed_at = now(), status = 'http_' || resp.status_code where id = r.id; continue;
    end if;
    select * into cl from intelligence.clubs where id = r.club_id;
    if cl.website_url is not null then
      update intelligence.domain_checks set processed_at = now(), status = 'already_has_site' where id = r.id; continue;
    end if;
    body := lower(left(coalesce(resp.content, ''), 300000));
    -- Distinctive word: the first name word of 4+ letters that is not a generic club/sport/direction word.
    select x into tok from unnest(regexp_split_to_array(lower(regexp_replace(cl.club_name, '[^A-Za-z ]', ' ', 'g')), '\s+')) with ordinality u(x, i)
      where length(x) >= 4 and x !~ '^(club|clubs|football|soccer|rugby|league|union|cricket|netball|hockey|tennis|bowling|bowls|golf|sports|sport|sporting|swimming|swim|athletics|little|junior|juniors|senior|association|incorporated|limited|north|south|east|west|central|upper|lower|city|district|valley|united|amateur|social|recreation|community|sailing|yacht|surf|life|saving|basketball|baseball|softball|touch|pony|riding|rifle|shooting|gymnastics|cycling|rowing|boat)$'
      order by i limit 1;
    if body ~ '(domain (name )?(is )?for sale|buy this domain|this domain (may be|is) for sale|domain has expired|parked (free|domain)|hugedomains|sedoparking|afternic|dan\.com|domain is parked|future home of)' then
      update intelligence.domain_checks set processed_at = now(), status = 'parked' where id = r.id; continue;
    end if;
    if tok is not null and position(tok in body) > 0
       and body ~ '(club|football|rugby|cricket|netball|hockey|tennis|bowl|golf|sport|swim|athletic|league|soccer|basketball|baseball|softball|touch|pony|rifle|sailing|yacht|surf|rowing|cycling|gymnastic)'
       and (body ~ '(\mnsw\M|new south wales|canberra|\mact\s+2[69][0-9]{2})'
            or (cl.postcode is not null and position(cl.postcode in body) > 0)
            or (cl.suburb is not null and position(lower(cl.suburb) in body) > 0)
            or (cl.lga is not null and position(lower(cl.lga) in body) > 0)) then
      perform intelligence.apply_contact_value(r.club_id, 'website_url', regexp_replace(r.url, '/+$', ''), v_src, null, r.url, 'open_community');
      update intelligence.domain_checks set processed_at = now(), status = 'verified' where id = r.id;
      n_found := n_found + 1;
    else
      update intelligence.domain_checks set processed_at = now(), status = 'not_this_club' where id = r.id;
    end if;
  end loop;
  return jsonb_build_object('checked', n_done, 'websites_found', n_found,
    'pending', (select count(*) from intelligence.domain_checks where processed_at is null));
end $$;

do $$ declare f text; begin
  foreach f in array array['intelligence.candidate_domains(text)','intelligence.enqueue_domain_checks(integer)','intelligence.process_domain_checks(integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
