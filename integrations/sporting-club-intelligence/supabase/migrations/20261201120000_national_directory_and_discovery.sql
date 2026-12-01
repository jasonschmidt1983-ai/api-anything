-- National directory, organisation classification, discovery matching and evidence-backed contact refresh.
-- Additive only: no existing columns or rows are removed; legacy organisation_type is preserved.

-- 1. Club columns -------------------------------------------------------------
alter table intelligence.clubs
  add column if not exists organisation_class text,
  add column if not exists is_grassroots boolean,
  add column if not exists alternative_names text[] not null default '{}',
  add column if not exists abn text,
  add column if not exists external_ids jsonb not null default '{}'::jsonb,
  add column if not exists origin text not null default 'legacy_import',
  add column if not exists discovered_at timestamptz,
  add column if not exists discovered_source_id uuid references intelligence.source_registry(id),
  add column if not exists last_verified_at timestamptz,
  add column if not exists verification_status text not null default 'unverified';

do $$ begin
  alter table intelligence.clubs add constraint clubs_origin_check check (origin in ('legacy_import','discovered','manual'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table intelligence.clubs add constraint clubs_verification_status_check check (verification_status in ('unverified','source_verified','contact_verified','needs_review','stale'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table intelligence.clubs add constraint clubs_organisation_class_check check (organisation_class is null or organisation_class in (
    'grassroots_club','junior_club','senior_club','junior_senior_club','womens_club','inclusive_organisation',
    'state_sporting_organisation','regional_association','local_association','league_competition',
    'sporting_facility','community_organisation','school_program','inactive_dissolved'));
exception when duplicate_object then null; end $$;

-- Contact completeness (0-3) as a generated column for cheap filtering.
alter table intelligence.clubs add column if not exists contact_score smallint
  generated always as ((website_url is not null)::int + (contact_email is not null)::int + (phone is not null)::int) stored;

create index if not exists clubs_state_sport_name_idx on intelligence.clubs (state, sport, club_name);
create index if not exists clubs_class_idx on intelligence.clubs (organisation_class);
create index if not exists clubs_origin_idx on intelligence.clubs (origin, discovered_at desc);
create index if not exists clubs_contact_score_idx on intelligence.clubs (contact_score);
create index if not exists clubs_suburb_idx on intelligence.clubs (suburb);
create index if not exists clubs_lga_idx on intelligence.clubs (lga);
create index if not exists clubs_abn_idx on intelligence.clubs (abn) where abn is not null;
create index if not exists clubs_club_name_trgm_idx on intelligence.clubs using gin (club_name extensions.gin_trgm_ops);

-- 2. Source register audit columns -------------------------------------------
alter table intelligence.source_registry
  add column if not exists access_status text not null default 'untested',
  add column if not exists access_method text,
  add column if not exists licence text,
  add column if not exists robots_status text,
  add column if not exists audit_notes text,
  add column if not exists audited_at timestamptz,
  add column if not exists connector_key text,
  add column if not exists trust_level text not null default 'open_community',
  add column if not exists record_yield integer;
do $$ begin
  alter table intelligence.source_registry add constraint source_registry_access_status_check check (access_status in (
    'integrated','accessible_not_integrated','requires_permission','blocked','not_club_level','untested','retired'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table intelligence.source_registry add constraint source_registry_trust_level_check check (trust_level in (
    'official_register','governing_body','open_community','manual'));
exception when duplicate_object then null; end $$;

-- 3. Run + record detail -------------------------------------------------------
alter table intelligence.source_runs
  add column if not exists trigger text not null default 'manual',
  add column if not exists records_contacts_updated integer not null default 0,
  add column if not exists records_review integer not null default 0,
  add column if not exists records_possible_duplicates integer not null default 0;

alter table intelligence.source_records
  add column if not exists extracted_phone text,
  add column if not exists extracted_address text,
  add column if not exists extracted_lga text,
  add column if not exists extracted_abn text,
  add column if not exists extracted_latitude double precision,
  add column if not exists extracted_longitude double precision,
  add column if not exists extracted_class text,
  add column if not exists match_class text,
  add column if not exists match_score numeric,
  add column if not exists created_club_id uuid references intelligence.clubs(id);
do $$ begin
  alter table intelligence.source_records add constraint source_records_match_class_check check (match_class is null or match_class in ('exact','high','possible','new','rejected'));
exception when duplicate_object then null; end $$;
create index if not exists source_records_match_class_idx on intelligence.source_records (match_class, processed_at desc);
create index if not exists source_records_created_club_idx on intelligence.source_records (created_club_id);

-- 4. Contact change log (contact history with evidence) ------------------------
create table if not exists intelligence.contact_change_log (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references intelligence.clubs(id),
  field_name text not null check (field_name in ('website_url','contact_email','phone','facebook_url','instagram_url')),
  old_value text,
  new_value text,
  action text not null check (action in ('filled','refreshed','confirmed','conflict','rejected','accepted')),
  review_status text not null default 'applied' check (review_status in ('applied','pending_review','accepted','rejected')),
  contact_kind text,
  source_id uuid references intelligence.source_registry(id),
  source_record_id uuid references intelligence.source_records(id),
  evidence_url text,
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists contact_change_log_club_idx on intelligence.contact_change_log (club_id, created_at desc);
create index if not exists contact_change_log_review_idx on intelligence.contact_change_log (review_status, created_at desc);
create index if not exists contact_change_log_source_record_idx on intelligence.contact_change_log (source_record_id);
create index if not exists contact_change_log_source_idx on intelligence.contact_change_log (source_id);
alter table intelligence.contact_change_log enable row level security;
revoke all on intelligence.contact_change_log from public, anon, authenticated;
grant select, insert, update, delete on intelligence.contact_change_log to service_role;
drop policy if exists service_role_full_access on intelligence.contact_change_log;
create policy service_role_full_access on intelligence.contact_change_log for all to service_role using (true) with check (true);

-- 5. Helper functions ------------------------------------------------------------
-- Matching-oriented name: expands common abbreviations and drops legal suffixes.
create or replace function intelligence.match_name(input text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    ' ' || regexp_replace(lower(replace(coalesce(input,''),'&',' and ')), '[^a-z0-9]+', ' ', 'g') || ' ',
    ' (the|inc|incorporated|ltd|limited|co|assn) ', ' ', 'g'),
    ' (the|inc|incorporated|ltd|limited|co|assn) ', ' ', 'g'),
    ' jrlfc ', ' junior rugby league football club ', 'g'),
    ' rlfc ', ' rugby league football club ', 'g'),
    ' rufc ', ' rugby union football club ', 'g'),
    ' (jfc|jafc|jsc) ', ' junior football club ', 'g'),
    ' (fc|afc) ', ' football club ', 'g'),
    ' slsc ', ' surf life saving club ', 'g'),
    '\s+', ' ', 'g'));
$$;

-- Canonical sport key so "Australian Rules", "AFL" and "Football (Australian Rules)" compare equal.
create or replace function intelligence.sport_key(input text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when input is null or trim(input) = '' then null
    when lower(input) ~ 'australian rules|\mafl\M|aussie rules' then 'afl'
    when lower(input) ~ 'rugby league|league tag' then 'rugby_league'
    when lower(input) ~ 'rugby union|^rugby$|rugby 7' then 'rugby_union'
    when lower(input) ~ 'touch' then 'touch'
    when lower(input) ~ 'oztag' then 'oztag'
    when lower(input) ~ 'futsal' then 'futsal'
    when lower(input) ~ 'soccer|^football$|football \(soccer\)' then 'football'
    when lower(input) ~ 'surf life|lifesaving|life saving' then 'surf_life_saving'
    when lower(input) ~ 'little athletics|athletic' then 'athletics'
    when lower(input) ~ 'swim' then 'swimming'
    when lower(input) ~ 'lawn bowl|^bowls' then 'bowls'
    when lower(input) ~ 'netball' then 'netball'
    else trim(regexp_replace(lower(input), '[^a-z0-9]+', '_', 'g'), '_')
  end;
$$;

-- Organisation classification from name, sport and legacy type (heuristic; marked as such in the UI).
create or replace function intelligence.classify_organisation(p_name text, p_sport text, p_legacy_type text default null, p_activity text default null)
returns text language sql immutable parallel safe set search_path = '' as $$
  with n as (select ' ' || lower(coalesce(p_name,'')) || ' ' as v, lower(coalesce(p_sport,'')) as s, lower(coalesce(p_legacy_type,'')) as t)
  select case
    when n.v ~ '\m(dissolved|defunct|wound up|in liquidation)\M' then 'inactive_dissolved'
    when n.t like 'state sporting%' then 'state_sporting_organisation'
    when n.v ~ '\m(nsw|new south wales|act|queensland|victoria|tasmania|south australia|western australia|northern territory|australia|australian)\M' and n.v ~ '\m(association|federation|incorporated|inc|limited|ltd|council|union)\M'
         and n.v !~ '\m(club|district|junior|regional|zone)\M' and length(n.v) < 60 then 'state_sporting_organisation'
    when n.v ~ '\m(pcyc|police citizens|community centre|neighbourhood|scout|rotary|lions club|rsl)\M' or n.s ~ 'police citizens|community centre' then 'community_organisation'
    when n.v ~ '\m(stadium|leisure centre|aquatic centre|sports centre|sports complex|recreation centre|showground|racecourse|golf course|indoor sports)\M' then 'sporting_facility'
    when n.v ~ '\m(school|college|university sport)\M' and n.v !~ '\m(old|past)\M' then 'school_program'
    when n.v ~ '\m(league|competition|premiership|tournament)\M' and n.v !~ '\m(club|rlfc|football club)\M' then 'league_competition'
    when n.v ~ '\m(regional|region|zone|district association|district council)\M' and n.v ~ '\m(association|council|league|inc)\M' and n.v !~ '\mclub\M' then 'regional_association'
    when n.v ~ '\m(association|assoc|umpires)\M' and n.v !~ '\mclub\M' then 'local_association'
    when n.v ~ '\m(all abilities|inclusive|disab|special needs|special olympics|deaf|blind|vision impaired|wheelchair|para |paralympic|riding for the disabled)\M' or n.s ~ 'disab' then 'inclusive_organisation'
    when n.v ~ '\m(women|womens|ladies|girls)\M' then 'womens_club'
    when n.v ~ '\m(junior|juniors|jnr|jfc|jrlfc|youth|minis|little athletics|netsetgo|auskick|nippers)\M' then 'junior_club'
    when n.v ~ '\m(senior|seniors|masters|veterans|vets|over 35|over 40|golden oldies)\M' then 'senior_club'
    else 'grassroots_club'
  end from n;
$$;

create or replace function intelligence.is_grassroots_class(p_class text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_class in ('grassroots_club','junior_club','senior_club','junior_senior_club','womens_club','inclusive_organisation');
$$;

-- Normalised contact values for comparison.
create or replace function intelligence.norm_website(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select nullif(regexp_replace(regexp_replace(lower(trim(coalesce(v,''))), '^(https?://)?(www\.)?', ''), '/+$', ''), '');
$$;
create or replace function intelligence.web_domain(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select nullif(split_part(intelligence.norm_website(v), '/', 1), '');
$$;
create or replace function intelligence.norm_phone(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select nullif(regexp_replace(regexp_replace(coalesce(v,''), '[^0-9+]', '', 'g'), '^\+?61', '0'), '');
$$;
-- Domains that host many unrelated clubs, so a shared domain is not identity evidence.
create or replace function intelligence.is_shared_host(domain text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(domain,'') = '' or domain ~ '(facebook\.com|fb\.com|instagram\.com|sportstg\.com|revolutionise\.com\.au|teamapp\.com|wixsite\.com|wordpress\.com|blogspot\.|weebly\.com|squarespace\.com|sites\.google\.com|google\.com|playhq\.com|mysportsite|clubspark|sportsground|acnc\.gov\.au|gmail\.com|bigpond|hotmail|outlook\.com|yahoo|optusnet|iinet|tpg\.com\.au|live\.com|icloud\.com|play\.afl|cricket\.com\.au|netball\.com\.au)';
$$;
create or replace function intelligence.email_kind(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when v is null then null
    when lower(split_part(v,'@',2)) ~ '(gmail|bigpond|hotmail|outlook|yahoo|optusnet|iinet|tpg|live\.com|icloud|internode|westnet|aapt)' then
      case when lower(split_part(v,'@',1)) ~ '(club|fc|football|cricket|netball|rugby|hockey|tennis|sport|swim|athletic|soccer|junior|bowl|league|assoc|team|united|secretary|president|registrar|info)' then 'club_named_mailbox' else 'personal_domain' end
    when lower(split_part(v,'@',1)) ~ '^(info|admin|enquiries|enquiry|contact|office|secretary|president|registrar|registrations|juniors|seniors|membership|members|treasurer|hello|club)' then 'role_based'
    else 'club_domain' end;
$$;

alter table intelligence.clubs add column if not exists match_key text generated always as (intelligence.match_name(club_name)) stored;
create index if not exists clubs_match_key_trgm_idx on intelligence.clubs using gin (match_key extensions.gin_trgm_ops);
create index if not exists clubs_web_domain_idx on intelligence.clubs (intelligence.web_domain(website_url)) where website_url is not null;
create index if not exists clubs_email_idx on intelligence.clubs (lower(contact_email)) where contact_email is not null;

-- Backfill classification for existing records (does not alter organisation_type).
update intelligence.clubs set
  organisation_class = intelligence.classify_organisation(club_name, sport, organisation_type, activity_status),
  is_grassroots = intelligence.is_grassroots_class(intelligence.classify_organisation(club_name, sport, organisation_type, activity_status))
where organisation_class is null;

-- 6. Contact refresh ---------------------------------------------------------------
create or replace function intelligence.apply_contact_value(
  p_club_id uuid, p_field text, p_new text, p_source_id uuid, p_source_record_id uuid, p_evidence_url text, p_trust text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_old text; v_old_n text; v_new_n text; v_has_evidence boolean; v_action text; v_kind text;
begin
  if p_new is null or trim(p_new) = '' then return null; end if;
  execute format('select %I from intelligence.clubs where id = $1', p_field) into v_old using p_club_id;
  if p_field = 'website_url' then v_old_n := intelligence.norm_website(v_old); v_new_n := intelligence.norm_website(p_new);
  elsif p_field = 'phone' then v_old_n := intelligence.norm_phone(v_old); v_new_n := intelligence.norm_phone(p_new);
  else v_old_n := lower(trim(v_old)); v_new_n := lower(trim(p_new)); end if;
  if v_new_n is null then return null; end if;
  v_kind := case when p_field = 'contact_email' then intelligence.email_kind(p_new) else null end;

  if v_old_n is null then
    execute format('update intelligence.clubs set %I = $1, updated_at = now() where id = $2', p_field) using trim(p_new), p_club_id;
    v_action := 'filled';
  elsif v_old_n = v_new_n then
    v_action := 'confirmed';
  else
    -- Existing value counts as reliable if any source has already evidenced it.
    select exists(select 1 from intelligence.contact_change_log l where l.club_id = p_club_id and l.field_name = p_field
                  and l.review_status in ('applied','accepted') and lower(trim(l.new_value)) = lower(trim(v_old))) into v_has_evidence;
    if not v_has_evidence and p_trust in ('official_register','governing_body') then
      execute format('update intelligence.clubs set %I = $1, updated_at = now() where id = $2', p_field) using trim(p_new), p_club_id;
      v_action := 'refreshed';
    else
      v_action := 'conflict';
    end if;
  end if;

  insert into intelligence.contact_change_log (club_id, field_name, old_value, new_value, action, review_status, contact_kind, source_id, source_record_id, evidence_url, confidence)
  values (p_club_id, p_field, v_old, trim(p_new), v_action, case when v_action = 'conflict' then 'pending_review' else 'applied' end, v_kind,
          p_source_id, p_source_record_id, p_evidence_url,
          case p_trust when 'official_register' then 0.9 when 'governing_body' then 0.85 when 'manual' then 0.8 else 0.6 end);
  return v_action;
end $$;

-- 7. Match + process a single source record ----------------------------------------
create or replace function intelligence.process_source_record(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r intelligence.source_records%rowtype;
  v_trust text;
  v_name text; v_sport_key text; v_domain text; v_email text;
  v_best record; v_class text := 'new'; v_score numeric := 0; v_club uuid; v_reasons jsonb;
  v_updates int := 0; v_act text; v_org_class text; v_new_status text;
begin
  select * into r from intelligence.source_records where id = p_record_id for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  select trust_level into v_trust from intelligence.source_registry where id = r.source_id;

  if r.extracted_name is null or length(trim(r.extracted_name)) < 3 then
    update intelligence.source_records set processing_status = 'rejected', match_class = 'rejected', processed_at = now() where id = r.id;
    return jsonb_build_object('class','rejected');
  end if;

  v_name := intelligence.match_name(r.extracted_name);
  v_sport_key := intelligence.sport_key(r.extracted_sport);
  v_domain := intelligence.web_domain(r.extracted_website);
  v_email := lower(trim(r.extracted_email));

  -- Exact: same external id previously linked from this source, ABN, distinctive website domain, or email.
  select c.id as club_id, 'external_id'::text as why into v_best
  from intelligence.club_source_links l join intelligence.clubs c on c.id = l.club_id
  where r.external_id is not null and l.source_id = r.source_id and l.external_id = r.external_id and c.record_status <> 'merged' limit 1;
  if v_best.club_id is null and r.extracted_abn is not null then
    select c.id as club_id, 'abn'::text as why into v_best from intelligence.clubs c
    where c.abn = regexp_replace(r.extracted_abn,'\D','','g') and c.record_status <> 'merged' limit 1;
  end if;
  if v_best.club_id is null and v_domain is not null and not intelligence.is_shared_host(v_domain) then
    select c.id as club_id, 'website_domain'::text as why into v_best from intelligence.clubs c
    where intelligence.web_domain(c.website_url) = v_domain and c.record_status <> 'merged'
      and (r.extracted_state is null or c.state is null or c.state = upper(r.extracted_state)) limit 1;
  end if;
  if v_best.club_id is null and v_email is not null and intelligence.email_kind(v_email) in ('club_domain','role_based','club_named_mailbox') then
    select c.id as club_id, 'email'::text as why into v_best from intelligence.clubs c
    where lower(c.contact_email) = v_email and c.record_status <> 'merged' limit 1;
  end if;

  if v_best.club_id is not null then
    v_class := 'exact'; v_score := 100; v_club := v_best.club_id;
    v_reasons := jsonb_build_array(jsonb_build_object('factor', v_best.why, 'matched', true));
  else
    -- Fuzzy: name similarity within the same state, with sport and locality agreement.
    select c.id as club_id,
      round(least(100, greatest(0,
        extensions.similarity(c.match_key, v_name) * 75
        + case when v_sport_key is not null and intelligence.sport_key(c.sport) = v_sport_key then 15
               when v_sport_key is not null and c.sport is not null and intelligence.sport_key(c.sport) <> v_sport_key
                    and not (intelligence.sport_key(c.sport) like '%' || v_sport_key || '%') then -15 else 0 end
        + case when r.extracted_postcode is not null and c.postcode = r.extracted_postcode then 10
               when r.extracted_suburb is not null and lower(c.suburb) = lower(r.extracted_suburb) then 10
               when r.extracted_postcode is not null and c.postcode is not null and left(c.postcode,3) <> left(r.extracted_postcode,3) then -10 else 0 end
        + case when c.match_key = v_name then 10 else 0 end
      ))::numeric, 2) as score,
      c.match_key = v_name as same_name,
      c.postcode, c.sport
    into v_best
    from intelligence.clubs c
    where c.record_status <> 'merged'
      and (r.extracted_state is null or c.state is null or c.state = upper(r.extracted_state))
      and c.match_key operator(extensions.%) v_name
    order by 2 desc limit 1;

    if v_best.club_id is not null then
      v_score := v_best.score; v_club := v_best.club_id;
      v_reasons := jsonb_build_array(
        jsonb_build_object('factor','name_similarity','matched', v_best.same_name),
        jsonb_build_object('factor','sport','matched', v_sport_key is not null and intelligence.sport_key(v_best.sport) = v_sport_key),
        jsonb_build_object('factor','postcode','matched', r.extracted_postcode is not null and v_best.postcode = r.extracted_postcode));
      if v_best.same_name and v_score >= 85 then v_class := 'exact';
      elsif v_score >= 85 then v_class := 'high';
      elsif v_score >= 62 then v_class := 'possible';
      else v_class := 'new'; end if;
    end if;
  end if;

  if v_class in ('exact','high') then
    insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id)
    values (v_club, r.source_id, r.id, r.source_url, r.external_id)
    on conflict (club_id, source_id, source_url) do update set last_seen_at = now(), source_record_id = excluded.source_record_id, external_id = coalesce(excluded.external_id, intelligence.club_source_links.external_id);
    insert into intelligence.match_candidates (source_record_id, candidate_club_id, match_score, match_reasons, decision, reviewed_at)
    values (r.id, v_club, v_score, coalesce(v_reasons,'[]'::jsonb), 'accepted', now())
    on conflict (source_record_id, candidate_club_id) do update set match_score = excluded.match_score, decision = 'accepted';
    for v_act in
      select intelligence.apply_contact_value(v_club, x.f, x.val, r.source_id, r.id, r.source_url, v_trust)
      from (values ('website_url', r.extracted_website), ('contact_email', r.extracted_email), ('phone', r.extracted_phone)) x(f, val)
    loop
      if v_act in ('filled','refreshed') then v_updates := v_updates + 1; end if;
    end loop;
    update intelligence.clubs set last_seen_at = now(), last_verified_at = now(),
      verification_status = case when verification_status = 'unverified' then 'source_verified' else verification_status end,
      suburb = coalesce(suburb, initcap(r.extracted_suburb)),
      latitude = coalesce(latitude, r.extracted_latitude), longitude = coalesce(longitude, r.extracted_longitude),
      abn = coalesce(abn, nullif(regexp_replace(coalesce(r.extracted_abn,''),'\D','','g'),'')),
      alternative_names = case when lower(r.extracted_name) <> lower(club_name) and not (r.extracted_name = any(alternative_names))
                               then array_append(alternative_names, r.extracted_name) else alternative_names end
    where id = v_club;
    update intelligence.source_records set processing_status = 'matched', match_class = v_class, match_score = v_score,
      matched_club_id = v_club, processed_at = now() where id = r.id;

  elsif v_class = 'possible' then
    insert into intelligence.match_candidates (source_record_id, candidate_club_id, match_score, match_reasons, decision)
    values (r.id, v_club, v_score, coalesce(v_reasons,'[]'::jsonb), 'human_review')
    on conflict (source_record_id, candidate_club_id) do update set match_score = excluded.match_score, decision = 'human_review';
    update intelligence.source_records set processing_status = 'review', match_class = 'possible', match_score = v_score,
      matched_club_id = null, processed_at = now() where id = r.id;

  else
    -- New organisation: create it, keeping provenance. Lower-trust sources land in needs_review.
    v_org_class := coalesce(r.extracted_class, intelligence.classify_organisation(r.extracted_name, r.extracted_sport));
    v_new_status := case when v_trust in ('official_register','governing_body') then 'active' else 'needs_review' end;
    insert into intelligence.clubs (club_name, sport, state, lga, suburb, postcode, website_url, contact_email, phone, latitude, longitude,
      abn, identity_key, record_status, origin, discovered_at, discovered_source_id, organisation_class, is_grassroots,
      last_verified_at, verification_status, first_seen_at, last_seen_at)
    values (trim(r.extracted_name), r.extracted_sport, upper(r.extracted_state), r.extracted_lga, initcap(r.extracted_suburb), r.extracted_postcode,
      nullif(trim(r.extracted_website),''), nullif(trim(r.extracted_email),''), nullif(trim(r.extracted_phone),''), r.extracted_latitude, r.extracted_longitude,
      nullif(regexp_replace(coalesce(r.extracted_abn,''),'\D','','g'),''),
      'disc:' || md5(r.source_id::text || ':' || coalesce(r.external_id, v_name || ':' || coalesce(r.extracted_postcode,''))),
      v_new_status, 'discovered', now(), r.source_id, v_org_class, intelligence.is_grassroots_class(v_org_class),
      now(), case when v_trust in ('official_register','governing_body') then 'source_verified' else 'needs_review' end, now(), now())
    on conflict (identity_key) do update set last_seen_at = now()
    returning id into v_club;
    insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id)
    values (v_club, r.source_id, r.id, r.source_url, r.external_id)
    on conflict (club_id, source_id, source_url) do update set last_seen_at = now();
    insert into intelligence.contact_change_log (club_id, field_name, old_value, new_value, action, review_status, contact_kind, source_id, source_record_id, evidence_url, confidence)
    select v_club, x.f, null, trim(x.val), 'filled', 'applied', case when x.f = 'contact_email' then intelligence.email_kind(x.val) end, r.source_id, r.id, r.source_url,
           case v_trust when 'official_register' then 0.9 when 'governing_body' then 0.85 else 0.6 end
    from (values ('website_url', r.extracted_website), ('contact_email', r.extracted_email), ('phone', r.extracted_phone)) x(f, val)
    where x.val is not null and trim(x.val) <> '';
    update intelligence.source_records set processing_status = 'new_club', match_class = 'new', match_score = v_score,
      created_club_id = v_club, matched_club_id = v_club, processed_at = now() where id = r.id;
  end if;

  return jsonb_build_object('class', v_class, 'score', v_score, 'club_id', v_club, 'contact_updates', v_updates);
end $$;

-- Process every pending record for a run (or all pending) and roll results up onto the run.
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
  end loop;
  if p_run_id is not null then
    update intelligence.source_runs set records_new = n_new, records_matched = n_exact + n_high,
      records_possible_duplicates = n_possible, records_review = n_possible, records_contacts_updated = n_upd
    where id = p_run_id;
  end if;
  return jsonb_build_object('exact', n_exact, 'high', n_high, 'possible', n_possible, 'new', n_new, 'rejected', n_rej, 'contact_updates', n_upd);
end $$;

-- Human decision on a possible match: link to the candidate club, or create as a new club.
create or replace function intelligence.resolve_match(p_source_record_id uuid, p_decision text, p_club_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_trust text; r intelligence.source_records%rowtype; v_upd int := 0; v_act text;
begin
  select * into r from intelligence.source_records where id = p_source_record_id for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  select trust_level into v_trust from intelligence.source_registry where id = r.source_id;
  if p_decision = 'accept' then
    if p_club_id is null then return jsonb_build_object('error','club_required'); end if;
    insert into intelligence.match_candidates (source_record_id, candidate_club_id, match_score, decision, reviewed_at)
    values (r.id, p_club_id, coalesce(r.match_score, 0), 'accepted', now())
    on conflict (source_record_id, candidate_club_id) do update set decision = 'accepted', reviewed_at = now();
    update intelligence.match_candidates set decision = 'rejected', reviewed_at = now() where source_record_id = r.id and candidate_club_id <> p_club_id;
    insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id)
    values (p_club_id, r.source_id, r.id, r.source_url, r.external_id) on conflict (club_id, source_id, source_url) do update set last_seen_at = now();
    for v_act in select intelligence.apply_contact_value(p_club_id, x.f, x.val, r.source_id, r.id, r.source_url, v_trust)
      from (values ('website_url', r.extracted_website), ('contact_email', r.extracted_email), ('phone', r.extracted_phone)) x(f, val) loop
      if v_act in ('filled','refreshed') then v_upd := v_upd + 1; end if;
    end loop;
    update intelligence.clubs set last_verified_at = now(), last_seen_at = now(),
      verification_status = case when verification_status = 'unverified' then 'source_verified' else verification_status end where id = p_club_id;
    update intelligence.source_records set processing_status = 'matched', match_class = 'high', matched_club_id = p_club_id, processed_at = now() where id = r.id;
    return jsonb_build_object('linked', p_club_id, 'contact_updates', v_upd);
  elsif p_decision = 'new' then
    update intelligence.match_candidates set decision = 'rejected', reviewed_at = now() where source_record_id = r.id;
    return intelligence.create_club_from_record(r.id);
  elsif p_decision = 'reject' then
    update intelligence.match_candidates set decision = 'rejected', reviewed_at = now() where source_record_id = r.id;
    update intelligence.source_records set processing_status = 'rejected', match_class = 'rejected', processed_at = now() where id = r.id;
    return jsonb_build_object('rejected', true);
  end if;
  return jsonb_build_object('error','unknown_decision');
end $$;

create or replace function intelligence.create_club_from_record(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r intelligence.source_records%rowtype; v_club uuid; v_cls text;
begin
  select * into r from intelligence.source_records where id = p_record_id;
  v_cls := coalesce(r.extracted_class, intelligence.classify_organisation(r.extracted_name, r.extracted_sport));
  insert into intelligence.clubs (club_name, sport, state, lga, suburb, postcode, website_url, contact_email, phone, latitude, longitude, abn,
    identity_key, record_status, origin, discovered_at, discovered_source_id, organisation_class, is_grassroots, last_verified_at, verification_status)
  values (trim(r.extracted_name), r.extracted_sport, upper(r.extracted_state), r.extracted_lga, initcap(r.extracted_suburb), r.extracted_postcode,
    nullif(trim(r.extracted_website),''), nullif(trim(r.extracted_email),''), nullif(trim(r.extracted_phone),''), r.extracted_latitude, r.extracted_longitude,
    nullif(regexp_replace(coalesce(r.extracted_abn,''),'\D','','g'),''),
    'disc:' || md5(r.id::text), 'active', 'discovered', now(), r.source_id, v_cls, intelligence.is_grassroots_class(v_cls), now(), 'source_verified')
  returning id into v_club;
  insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id)
  values (v_club, r.source_id, r.id, r.source_url, r.external_id) on conflict do nothing;
  update intelligence.source_records set processing_status = 'new_club', match_class = 'new', created_club_id = v_club, matched_club_id = v_club, processed_at = now() where id = r.id;
  return jsonb_build_object('created', v_club);
end $$;

-- Decide a pending contact conflict.
create or replace function intelligence.resolve_contact_conflict(p_log_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l intelligence.contact_change_log%rowtype;
begin
  select * into l from intelligence.contact_change_log where id = p_log_id and review_status = 'pending_review' for update;
  if not found then return jsonb_build_object('error','not_pending'); end if;
  if p_accept then
    execute format('update intelligence.clubs set %I = $1, updated_at = now(), last_verified_at = now() where id = $2', l.field_name) using l.new_value, l.club_id;
    update intelligence.contact_change_log set review_status = 'accepted', reviewed_at = now() where id = l.id;
  else
    update intelligence.contact_change_log set review_status = 'rejected', reviewed_at = now() where id = l.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 8. Directory search (server-side filtering + pagination) -------------------------
create or replace function intelligence.search_clubs(
  p_q text default null, p_state text default null, p_sport text default null, p_lga text default null, p_suburb text default null,
  p_good_sports text default null, p_class text default null, p_contact text default null, p_verified text default null,
  p_origin text default null, p_record_status text default null, p_sort text default 'name', p_limit integer default 50, p_offset integer default 0)
returns jsonb language sql stable security definer set search_path = '' as $$
  with f as (
    select c.* from intelligence.clubs c
    where c.record_status <> 'merged'
      and (p_q is null or p_q = '' or c.club_name ilike '%' || p_q || '%' or c.normalized_name ilike '%' || intelligence.normalise_name(p_q) || '%'
           or c.suburb ilike p_q || '%' or c.postcode = p_q or c.lga ilike p_q || '%' or p_q = any(c.alternative_names))
      and (p_state is null or p_state = '' or c.state = p_state)
      and (p_sport is null or p_sport = '' or c.sport = p_sport)
      and (p_lga is null or p_lga = '' or c.lga = p_lga)
      and (p_suburb is null or p_suburb = '' or c.suburb ilike p_suburb || '%' or c.postcode = p_suburb)
      and (p_good_sports is null or p_good_sports = '' or (p_good_sports = 'none' and c.good_sports_status is null) or c.good_sports_status = p_good_sports)
      and (p_class is null or p_class = '' or (p_class = 'grassroots' and c.is_grassroots) or (p_class = 'non_grassroots' and not coalesce(c.is_grassroots,false)) or c.organisation_class = p_class)
      and (p_contact is null or p_contact = '' or (p_contact = 'none' and c.contact_score = 0) or (p_contact = 'partial' and c.contact_score between 1 and 2)
           or (p_contact = 'complete' and c.contact_score = 3) or (p_contact = 'has_email' and c.contact_email is not null)
           or (p_contact = 'has_phone' and c.phone is not null) or (p_contact = 'has_website' and c.website_url is not null))
      and (p_verified is null or p_verified = '' or (p_verified = 'never' and c.last_verified_at is null)
           or (p_verified = '30d' and c.last_verified_at >= now() - interval '30 days')
           or (p_verified = '90d' and c.last_verified_at >= now() - interval '90 days')
           or (p_verified = 'stale' and c.last_verified_at < now() - interval '365 days'))
      and (p_origin is null or p_origin = '' or c.origin = p_origin)
      and (p_record_status is null or p_record_status = '' or c.record_status = p_record_status)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select f.id, f.club_name, f.sport, f.state, f.lga, f.suburb, f.postcode, f.good_sports_status, f.organisation_type, f.organisation_class,
             f.is_grassroots, f.website_url, f.contact_email, f.phone, f.contact_score, f.last_verified_at, f.verification_status,
             f.origin, f.record_status, f.discovered_at, s.total_score, s.priority_band
      from f left join intelligence.club_scores s on s.club_id = f.id
      order by
        case when p_sort = 'score' then s.total_score end desc nulls last,
        case when p_sort = 'recent' then f.discovered_at end desc nulls last,
        case when p_sort = 'verified' then f.last_verified_at end desc nulls last,
        f.club_name
      limit greatest(1, least(coalesce(p_limit,50), 200)) offset greatest(0, coalesce(p_offset,0))
    ) x), '[]'::jsonb));
$$;

-- 9. Dashboard statistics (computed in the database, one round trip) ----------------
create or replace function intelligence.dashboard_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from intelligence.clubs where record_status <> 'merged'),
    'grassroots', (select count(*) from intelligence.clubs where record_status <> 'merged' and is_grassroots),
    'legacy', (select count(*) from intelligence.clubs where origin = 'legacy_import'),
    'discovered', (select count(*) from intelligence.clubs where origin = 'discovered'),
    'discovered_30d', (select count(*) from intelligence.clubs where origin = 'discovered' and discovered_at >= now() - interval '30 days'),
    'needs_review_clubs', (select count(*) from intelligence.clubs where record_status = 'needs_review'),
    'with_email', (select count(*) from intelligence.clubs where contact_email is not null and record_status <> 'merged'),
    'with_phone', (select count(*) from intelligence.clubs where phone is not null and record_status <> 'merged'),
    'with_website', (select count(*) from intelligence.clubs where website_url is not null and record_status <> 'merged'),
    'no_contact', (select count(*) from intelligence.clubs where contact_score = 0 and record_status <> 'merged'),
    'verified_contacts', (select count(distinct club_id) from intelligence.contact_change_log where review_status in ('applied','accepted')),
    'named_contacts', (select count(*) from intelligence.club_contacts),
    'source_verified', (select count(*) from intelligence.clubs where last_verified_at is not null),
    'needs_verification', (select count(*) from intelligence.clubs where last_verified_at is null and record_status <> 'merged'),
    'possible_duplicates', (select count(*) from intelligence.source_records where match_class = 'possible' and processing_status = 'review'),
    'legacy_review', (select count(*) from intelligence.source_records where processing_status in ('review','pending') and match_class is null),
    'contact_conflicts', (select count(*) from intelligence.contact_change_log where review_status = 'pending_review'),
    'contact_updates', (select count(*) from intelligence.contact_change_log where action in ('filled','refreshed')),
    'sources_total', (select count(*) from intelligence.source_registry),
    'sources_integrated', (select count(*) from intelligence.source_registry where access_status = 'integrated'),
    'sources_enabled', (select count(*) from intelligence.source_registry where enabled),
    'source_records', (select count(*) from intelligence.source_records),
    'runs', (select count(*) from intelligence.source_runs),
    'last_run_at', (select max(started_at) from intelligence.source_runs),
    'portfolio', (select count(*) from intelligence.club_portfolio_assignments where assignment_status = 'active'),
    'opportunities', (select count(*) from intelligence.club_opportunities),
    'by_state', (select coalesce(jsonb_agg(jsonb_build_object('state', coalesce(state,'Unknown'), 'n', n, 'discovered', d, 'contact', ct) order by n desc), '[]')
                 from (select state, count(*) n, count(*) filter (where origin='discovered') d, count(*) filter (where contact_score > 0) ct
                       from intelligence.clubs where record_status <> 'merged' group by state) s),
    'by_sport', (select coalesce(jsonb_agg(jsonb_build_object('sport', sport, 'n', n) order by n desc), '[]')
                 from (select coalesce(sport,'Not recorded') sport, count(*) n from intelligence.clubs where record_status <> 'merged' group by 1 order by 2 desc limit 15) s),
    'by_class', (select coalesce(jsonb_agg(jsonb_build_object('class', organisation_class, 'n', n) order by n desc), '[]')
                 from (select coalesce(organisation_class,'unclassified') organisation_class, count(*) n from intelligence.clubs where record_status <> 'merged' group by 1) s),
    'by_good_sports', (select coalesce(jsonb_agg(jsonb_build_object('status', st, 'n', n) order by n desc), '[]')
                 from (select coalesce(good_sports_status,'Not in Good Sports') st, count(*) n from intelligence.clubs where record_status <> 'merged' group by 1) s)
  );
$$;

create or replace function intelligence.filter_options()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'states', (select coalesce(jsonb_agg(state order by state), '[]') from (select distinct state from intelligence.clubs where state is not null) s),
    'sports', (select coalesce(jsonb_agg(sport order by sport), '[]') from (select distinct sport from intelligence.clubs where sport is not null) s),
    'lgas', (select coalesce(jsonb_agg(jsonb_build_object('lga', lga, 'state', state) order by lga), '[]') from (select distinct lga, state from intelligence.clubs where lga is not null) s),
    'good_sports', (select coalesce(jsonb_agg(good_sports_status order by good_sports_status), '[]') from (select distinct good_sports_status from intelligence.clubs where good_sports_status is not null) s)
  );
$$;

-- 10. Lock down every new function to the server-side service role. ---------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'intelligence' and p.proname in ('match_name','sport_key','classify_organisation','is_grassroots_class','norm_website','web_domain',
             'norm_phone','is_shared_host','email_kind','apply_contact_value','process_source_record','process_pending_records','resolve_match',
             'create_club_from_record','resolve_contact_conflict','search_clubs','dashboard_stats','filter_options') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
