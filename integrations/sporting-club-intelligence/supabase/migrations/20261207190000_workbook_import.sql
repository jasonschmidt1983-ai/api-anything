-- Workbook importer: seed and refresh the directory from the team's clubs workbook.
-- Adds origin 'workbook_import', a 'staged' record status for dry-run previews (staged rows
-- are scratch space: invisible to the directory and never processed until flipped to pending),
-- an import audit table, the workbook source registration, and matching updates so workbook
-- rows stamp their origin and fill descriptive blanks (LGA, postcode, sport, state,
-- Good Sports status) on matched clubs. Contact values still go through apply_contact_value,
-- so conflicts keep routing to the review queue and blanks never overwrite.

-- 1. Origin + staged status ----------------------------------------------------
alter table intelligence.clubs drop constraint if exists clubs_origin_check;
alter table intelligence.clubs add constraint clubs_origin_check
  check (origin in ('legacy_import','discovered','manual','workbook_import'));

alter table intelligence.source_records drop constraint if exists source_records_processing_status_check;
do $$ begin
  alter table intelligence.source_records add constraint source_records_processing_status_check
    check (processing_status in ('pending','staged','matched','new_club','duplicate','rejected','review'));
exception when duplicate_object then null; end $$;

-- 2. Import audit table ----------------------------------------------------------
create table if not exists intelligence.workbook_imports (
  id uuid primary key default gen_random_uuid(),
  source_run_id uuid references intelligence.source_runs(id),
  file_name text not null,
  file_size_bytes integer,
  uploaded_by text,
  status text not null default 'parsed'
    check (status in ('parsed','previewed','applying','applied','cancelled','failed')),
  mapping jsonb not null default '{}'::jsonb,
  payload jsonb not null default '{}'::jsonb,
  diff jsonb,
  result jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  previewed_at timestamptz,
  applied_at timestamptz
);
create index if not exists workbook_imports_created_idx on intelligence.workbook_imports (created_at desc);
alter table intelligence.workbook_imports enable row level security;
revoke all on intelligence.workbook_imports from public, anon, authenticated;
grant select, insert, update, delete on intelligence.workbook_imports to service_role;
drop policy if exists service_role_full_access on intelligence.workbook_imports;
create policy service_role_full_access on intelligence.workbook_imports for all to service_role using (true) with check (true);

-- 3. Workbook source registration --------------------------------------------------
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, enabled, access_status, access_method,
  licence, robots_status, audit_notes, audited_at, trust_level, connector_key)
values ('Good Sports clubs workbook (team research)', 'Team research workbook', null, 'Multi-sport', 'ACT/NSW', array['ACT','NSW'], 'manual', false,
  'integrated', 'Workbook upload in the dashboard (Workbook Import): .xlsx/.csv with column mapping and a dry-run diff before anything is applied',
  'Team research file', 'n/a (manual upload)',
  'ACT/NSW community clubs workbook maintained by the team: community clubs only, school clubs excluded, LGA for every row. Imported rows keep workbook provenance (origin workbook_import) and contact conflicts route to review.',
  now(), 'manual', 'workbook_import')
on conflict (source_name) do update set connector_key = excluded.connector_key, trust_level = excluded.trust_level;

-- 4. Descriptive fills from workbook rows -------------------------------------------
-- Extends the attribute application so matched clubs pick up workbook LGA/postcode/sport/
-- state/Good Sports status where the club record is blank. Existing values are kept.
create or replace function intelligence.apply_record_attributes(p_record_id uuid)
returns void language sql security definer set search_path = '' as $$
  update intelligence.clubs c set
    street_address = coalesce(c.street_address, sr.extracted_address),
    licensed_venue_status = coalesce(c.licensed_venue_status, sr.extracted_attributes->>'licensed_venue_status'),
    lga = coalesce(c.lga, sr.extracted_lga),
    postcode = coalesce(c.postcode, sr.extracted_postcode),
    sport = coalesce(c.sport, sr.extracted_sport),
    state = coalesce(c.state, upper(sr.extracted_state)),
    good_sports_status = coalesce(c.good_sports_status, nullif(sr.extracted_attributes->>'good_sports_status',''))
  from intelligence.source_records sr
  where sr.id = p_record_id and c.id = sr.matched_club_id;
$$;
revoke all on function intelligence.apply_record_attributes(uuid) from public, anon, authenticated;
grant execute on function intelligence.apply_record_attributes(uuid) to service_role;

-- 5. process_source_record: full replacement carrying every earlier patch -----------
-- (20261201123000 domain/email similarity guard, 20261201129000 qualifier guard,
--  20261201130000 same-name+postcode exact, 20261204100000 manual trust) plus:
-- workbook rows stamp origin 'workbook_import' and new clubs carry Good Sports status.
create or replace function intelligence.process_source_record(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r intelligence.source_records%rowtype;
  v_trust text; v_connector text; v_origin text;
  v_name text; v_sport_key text; v_domain text; v_email text;
  v_best record; v_class text := 'new'; v_score numeric := 0; v_club uuid; v_reasons jsonb;
  v_updates int := 0; v_act text; v_org_class text; v_new_status text;
begin
  select * into r from intelligence.source_records where id = p_record_id for update;
  if not found then return jsonb_build_object('error','not_found'); end if;
  select trust_level, connector_key into v_trust, v_connector from intelligence.source_registry where id = r.source_id;
  v_origin := case when v_connector = 'workbook_import' then 'workbook_import' else 'discovered' end;

  if r.extracted_name is null or length(trim(r.extracted_name)) < 3 then
    update intelligence.source_records set processing_status = 'rejected', match_class = 'rejected', processed_at = now() where id = r.id;
    return jsonb_build_object('class','rejected');
  end if;

  v_name := intelligence.match_name(r.extracted_name);
  v_sport_key := intelligence.sport_key(r.extracted_sport);
  v_domain := intelligence.web_domain(r.extracted_website);
  v_email := lower(trim(r.extracted_email));

  -- Exact: same external id previously linked from this source, ABN, distinctive website domain, or email.
  -- Domain/email identity also needs name similarity: club groups share domains and office emails.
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
      and (r.extracted_state is null or c.state is null or c.state = upper(r.extracted_state))
      and extensions.similarity(c.match_key, v_name) >= 0.45 limit 1;
  end if;
  if v_best.club_id is null and v_email is not null and intelligence.email_kind(v_email) in ('club_domain','role_based','club_named_mailbox') then
    select c.id as club_id, 'email'::text as why into v_best from intelligence.clubs c
    where lower(c.contact_email) = v_email and c.record_status <> 'merged'
      and extensions.similarity(c.match_key, v_name) >= 0.45 limit 1;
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
      c.match_key = v_name as same_name, c.match_key as cand_key,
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
      if v_best.same_name and (v_score >= 85 or (r.extracted_postcode is not null and v_best.postcode = r.extracted_postcode)) then v_class := 'exact';
      elsif v_score >= 85 then v_class := 'high';
      elsif v_score >= 62 then v_class := 'possible';
      else v_class := 'new'; end if;
      -- Junior/senior/women's variants are usually separate organisations: never auto-link them.
      if v_class in ('exact','high') and
         (v_name ~ '\m(junior|juniors|jnr|minor|senior|seniors|women|womens|ladies|girls|masters|veterans|youth)\M')
         <> (v_best.cand_key ~ '\m(junior|juniors|jnr|minor|senior|seniors|women|womens|ladies|girls|masters|veterans|youth)\M') then
        v_class := 'possible';
      end if;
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
      abn = coalesce(abn, nullif(regexp_replace(coalesce(r.extracted_abn,''),'\\D','','g'),'')),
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
    -- New organisation: create it, keeping provenance. Lower-trust sources land in needs_review;
    -- team-researched (manual) sources, including the workbook, land active.
    v_org_class := coalesce(r.extracted_class, intelligence.classify_organisation(r.extracted_name, r.extracted_sport));
    v_new_status := case when v_trust in ('official_register','governing_body','manual') then 'active' else 'needs_review' end;
    insert into intelligence.clubs (club_name, sport, state, lga, suburb, postcode, good_sports_status, website_url, contact_email, phone, latitude, longitude,
      abn, identity_key, record_status, origin, discovered_at, discovered_source_id, organisation_class, is_grassroots,
      last_verified_at, verification_status, first_seen_at, last_seen_at)
    values (trim(r.extracted_name), r.extracted_sport, upper(r.extracted_state), r.extracted_lga, initcap(r.extracted_suburb), r.extracted_postcode,
      nullif(r.extracted_attributes->>'good_sports_status',''),
      nullif(trim(r.extracted_website),''), nullif(trim(r.extracted_email),''), nullif(trim(r.extracted_phone),''), r.extracted_latitude, r.extracted_longitude,
      nullif(regexp_replace(coalesce(r.extracted_abn,''),'\\D','','g'),'')),
      'disc:' || md5(r.source_id::text || ':' || coalesce(r.external_id, v_name || ':' || coalesce(r.extracted_postcode,''))),
      v_new_status, v_origin, now(), r.source_id, v_org_class, intelligence.is_grassroots_class(v_org_class),
      now(), case when v_trust in ('official_register','governing_body','manual') then 'source_verified' else 'needs_review' end, now(), now())
    on conflict (identity_key) do update set last_seen_at = now()
    returning id into v_club;
    insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id)
    values (v_club, r.source_id, r.id, r.source_url, r.external_id)
    on conflict (club_id, source_id, source_url) do update set last_seen_at = now();
    insert into intelligence.contact_change_log (club_id, field_name, old_value, new_value, action, review_status, contact_kind, source_id, source_record_id, evidence_url, confidence)
    select v_club, x.f, null, trim(x.val), 'filled', 'applied', case when x.f = 'contact_email' then intelligence.email_kind(x.val) end, r.source_id, r.id, r.source_url,
           case v_trust when 'official_register' then 0.9 when 'governing_body' then 0.85 when 'manual' then 0.8 else 0.6 end
    from (values ('website_url', r.extracted_website), ('contact_email', r.extracted_email), ('phone', r.extracted_phone)) x(f, val)
    where x.val is not null and trim(x.val) <> '';
    update intelligence.source_records set processing_status = 'new_club', match_class = 'new', match_score = v_score,
      created_club_id = v_club, matched_club_id = v_club, processed_at = now() where id = r.id;
  end if;

  return jsonb_build_object('class', v_class, 'score', v_score, 'club_id', v_club, 'contact_updates', v_updates);
end $$;
revoke all on function intelligence.process_source_record(uuid) from public, anon, authenticated;
grant execute on function intelligence.process_source_record(uuid) to service_role;
