-- Duplicate organisations already in the database: candidate pairs for human review, and a non-destructive merge.
alter table intelligence.clubs add column if not exists merged_into_id uuid references intelligence.clubs(id);

create table if not exists intelligence.club_duplicate_candidates (
  id uuid primary key default gen_random_uuid(),
  club_a uuid not null references intelligence.clubs(id),
  club_b uuid not null references intelligence.clubs(id),
  similarity numeric not null,
  reasons jsonb not null default '[]',
  decision text not null default 'pending' check (decision in ('pending','merged','distinct')),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (club_a, club_b),
  check (club_a < club_b)
);
create index if not exists club_duplicate_candidates_pending_idx on intelligence.club_duplicate_candidates (decision, similarity desc);
create index if not exists club_duplicate_candidates_b_idx on intelligence.club_duplicate_candidates (club_b);
alter table intelligence.club_duplicate_candidates enable row level security;
revoke all on intelligence.club_duplicate_candidates from public, anon, authenticated;
grant select, insert, update, delete on intelligence.club_duplicate_candidates to service_role;
drop policy if exists service_role_full_access on intelligence.club_duplicate_candidates;
create policy service_role_full_access on intelligence.club_duplicate_candidates for all to service_role using (true) with check (true);

-- Name with qualifiers removed: "North Palm Beach" and "Palm Beach", or "X Juniors" and "X", are different organisations.
create or replace function intelligence.qualifier_stripped(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(coalesce(v,''), '\m(north|south|east|west|upper|lower|mid|far|central|inner|outer|junior|juniors|senior|seniors|women|womens|ladies|men|mens|masters|veterans|youth|girls|boys)\M', '', 'g'), '\s+', ' ', 'g'));
$$;

create or replace function intelligence.detect_duplicate_clubs(p_min_similarity numeric default 0.8)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform set_config('pg_trgm.similarity_threshold', p_min_similarity::text, true);
  insert into intelligence.club_duplicate_candidates (club_a, club_b, similarity, reasons)
  select least(a.id, b.id), greatest(a.id, b.id), round(extensions.similarity(a.match_key, b.match_key)::numeric, 3),
    jsonb_build_array(
      jsonb_build_object('factor','same_name','matched', a.match_key = b.match_key),
      jsonb_build_object('factor','same_postcode','matched', a.postcode is not null and a.postcode = b.postcode),
      jsonb_build_object('factor','same_sport','matched', intelligence.sport_key(a.sport) = intelligence.sport_key(b.sport)),
      jsonb_build_object('factor','origins','value', a.origin || '/' || b.origin))
  from intelligence.clubs a
  join intelligence.clubs b on b.id > a.id and b.state = a.state and b.match_key operator(extensions.%) a.match_key
  where a.record_status not in ('merged','inactive') and b.record_status not in ('merged','inactive')
    and (a.postcode is null or b.postcode is null or left(a.postcode, 3) = left(b.postcode, 3))
    and (a.sport is null or b.sport is null or intelligence.sport_key(a.sport) = intelligence.sport_key(b.sport))
    and regexp_replace(a.match_key, '[^0-9]', '', 'g') = regexp_replace(b.match_key, '[^0-9]', '', 'g')
    and not (a.match_key <> b.match_key and intelligence.qualifier_stripped(a.match_key) = intelligence.qualifier_stripped(b.match_key))
    and not exists (select 1 from intelligence.club_duplicate_candidates x where x.club_a = least(a.id, b.id) and x.club_b = greatest(a.id, b.id))
  on conflict (club_a, club_b) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function intelligence.resolve_duplicate(p_candidate_id uuid, p_decision text, p_keep uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d intelligence.club_duplicate_candidates%rowtype; keep uuid; gone uuid;
begin
  select * into d from intelligence.club_duplicate_candidates where id = p_candidate_id and decision = 'pending' for update;
  if not found then return jsonb_build_object('error','not_pending'); end if;
  if p_decision = 'distinct' then
    update intelligence.club_duplicate_candidates set decision = 'distinct', decided_at = now() where id = d.id;
    return jsonb_build_object('ok', true);
  end if;
  keep := coalesce(p_keep, d.club_a);
  if keep not in (d.club_a, d.club_b) then return jsonb_build_object('error','keep_must_be_in_pair'); end if;
  gone := case when keep = d.club_a then d.club_b else d.club_a end;
  update intelligence.clubs k set
    website_url = coalesce(k.website_url, g.website_url), contact_email = coalesce(k.contact_email, g.contact_email), phone = coalesce(k.phone, g.phone),
    street_address = coalesce(k.street_address, g.street_address), suburb = coalesce(k.suburb, g.suburb), postcode = coalesce(k.postcode, g.postcode),
    lga = coalesce(k.lga, g.lga), sport = coalesce(k.sport, g.sport), abn = coalesce(k.abn, g.abn), latitude = coalesce(k.latitude, g.latitude),
    longitude = coalesce(k.longitude, g.longitude), licensed_venue_status = coalesce(k.licensed_venue_status, g.licensed_venue_status),
    good_sports_status = coalesce(k.good_sports_status, g.good_sports_status),
    last_verified_at = greatest(k.last_verified_at, g.last_verified_at),
    alternative_names = coalesce((select array_agg(distinct x) from unnest(k.alternative_names || g.alternative_names || array[g.club_name]) x where x <> k.club_name), '{}'),
    updated_at = now()
  from intelligence.clubs g where k.id = keep and g.id = gone;
  update intelligence.clubs set record_status = 'merged', merged_into_id = keep, updated_at = now() where id = gone;
  insert into intelligence.club_source_links (club_id, source_id, source_record_id, source_url, external_id, first_seen_at, last_seen_at)
  select keep, source_id, source_record_id, source_url, external_id, first_seen_at, last_seen_at from intelligence.club_source_links where club_id = gone
  on conflict (club_id, source_id, source_url) do nothing;
  update intelligence.club_duplicate_candidates set decision = 'merged', decided_at = now() where id = d.id;
  update intelligence.club_duplicate_candidates set decision = 'distinct', decided_at = now()
    where decision = 'pending' and (club_a = gone or club_b = gone) and id <> d.id;
  return jsonb_build_object('kept', keep, 'merged', gone);
end $$;

do $$ declare f text; begin
  foreach f in array array['intelligence.qualifier_stripped(text)','intelligence.detect_duplicate_clubs(numeric)','intelligence.resolve_duplicate(uuid,text,uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.dashboard_stats()'::regprocedure);
  if def not like '%duplicate_pairs%' then
    def := replace(def, '''possible_duplicates'', (select count(*) from intelligence.source_records where match_class = ''possible'' and processing_status = ''review''),',
      '''possible_duplicates'', (select count(*) from intelligence.source_records where match_class = ''possible'' and processing_status = ''review''),
      ''duplicate_pairs'', (select count(*) from intelligence.club_duplicate_candidates where decision = ''pending''),
      ''merged'', (select count(*) from intelligence.clubs where record_status = ''merged''),');
    if def not like '%duplicate_pairs%' then raise exception 'stats patch did not apply'; end if;
    execute def;
  end if;
end $$;

-- Detection is run separately (see 20261201126000_detect_duplicates.sql) to keep this migration short.
