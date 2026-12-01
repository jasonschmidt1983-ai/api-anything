-- Duplicate detection by blocking: compare clubs only within the same state and postcode area (first 3 digits),
-- plus clubs without a postcode against their state. Fast enough to run after every scan.
create or replace function intelligence.detect_duplicate_clubs(p_min_similarity numeric default 0.8)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  create temp table if not exists dup_c on commit drop as
    select id, match_key, state, postcode, left(postcode, 3) p3, sport, intelligence.sport_key(sport) sk, origin,
           intelligence.qualifier_stripped(match_key) qs, regexp_replace(match_key, '[^0-9]', '', 'g') digits
    from intelligence.clubs where record_status not in ('merged','inactive') and state is not null;
  insert into intelligence.club_duplicate_candidates (club_a, club_b, similarity, reasons)
  select a.id, b.id, round(s::numeric, 3),
    jsonb_build_array(
      jsonb_build_object('factor','same_name','matched', a.match_key = b.match_key),
      jsonb_build_object('factor','same_postcode','matched', a.postcode is not null and a.postcode = b.postcode),
      jsonb_build_object('factor','same_sport','matched', a.sk = b.sk),
      jsonb_build_object('factor','origins','value', a.origin || '/' || b.origin))
  from (
    select a.id ida, b.id idb, extensions.similarity(a.match_key, b.match_key) s
    from dup_c a join dup_c b on b.state = a.state and b.p3 = a.p3 and a.id < b.id
    union all
    select least(a.id, b.id), greatest(a.id, b.id), extensions.similarity(a.match_key, b.match_key)
    from dup_c a join dup_c b on b.state = a.state and a.p3 is null and a.id <> b.id and (b.p3 is not null or a.id < b.id)
  ) p
  join dup_c a on a.id = p.ida join dup_c b on b.id = p.idb
  where p.s >= p_min_similarity
    and (a.sk is null or b.sk is null or a.sk = b.sk)
    and a.digits = b.digits
    and not (a.match_key <> b.match_key and a.qs = b.qs)
  on conflict (club_a, club_b) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function intelligence.detect_duplicate_clubs(numeric) from public, anon, authenticated;
grant execute on function intelligence.detect_duplicate_clubs(numeric) to service_role;
