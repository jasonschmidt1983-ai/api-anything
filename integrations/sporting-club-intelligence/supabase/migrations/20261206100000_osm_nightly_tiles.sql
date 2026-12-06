-- OpenStreetMap discovery on a schedule: one small Overpass request per night (the public servers are often at capacity),
-- each tile retried until it succeeds; completed responses are ingested through the standard matching pipeline.
create table if not exists intelligence.osm_tiles (
  name text primary key,
  state text not null,
  bbox text not null,                -- south,west,north,east
  last_request_id bigint,
  last_requested_at timestamptz,
  last_ok_at timestamptz,
  last_result jsonb
);
alter table intelligence.osm_tiles enable row level security;
revoke all on intelligence.osm_tiles from public, anon, authenticated;
grant select, insert, update, delete on intelligence.osm_tiles to service_role;

insert into intelligence.osm_tiles (name, state, bbox) values
  ('Sydney, Hunter & Illawarra', 'NSW', '-34.9,149.5,-32.5,152.6'),
  ('North Coast & New England', 'NSW', '-32.5,149.0,-28.1,153.7'),
  ('Central West & Orana', 'NSW', '-34.2,145.0,-28.9,149.5'),
  ('Riverina & Murray', 'NSW', '-37.6,140.9,-33.2,147.5'),
  ('Far West', 'NSW', '-34.2,140.9,-28.9,145.0'),
  ('South Coast & Southern Tablelands', 'NSW', '-37.6,147.5,-34.2,150.4')
on conflict (name) do nothing;

create or replace function intelligence.request_osm_tile()
returns text language plpgsql security definer set search_path = '' as $$
declare t record; q text;
begin
  select * into t from intelligence.osm_tiles
  where last_requested_at is null or last_requested_at < now() - interval '20 hours'
  order by last_ok_at nulls first, last_requested_at nulls first limit 1;
  if t.name is null then return 'nothing due'; end if;
  q := format('[out:json][timeout:240];(nwr["leisure"="sports_club"]["name"](%s);nwr["club"="sport"]["name"](%s););out center tags;', t.bbox, t.bbox);
  update intelligence.osm_tiles set last_requested_at = now(),
    last_request_id = net.http_get('https://overpass-api.de/api/interpreter', jsonb_build_object('data', q),
      '{"User-Agent":"SportingClubIntelligence/0.3 (club discovery research; low volume)"}'::jsonb, 280000)
  where name = t.name;
  return t.name;
end $$;

-- Ingest finished tile responses (200 = ingest; anything else = leave for the next night's retry).
create or replace function intelligence.ingest_osm_tiles()
returns integer language plpgsql security definer set search_path = '' as $$
declare t record; n int := 0; code int; res jsonb;
begin
  for t in select * from intelligence.osm_tiles where last_request_id is not null and (last_ok_at is null or last_ok_at < last_requested_at) loop
    select status_code into code from net._http_response where id = t.last_request_id;
    if code is null then continue; end if;
    if code = 200 then
      begin
        res := intelligence.ingest_osm_response(t.last_request_id, t.state);
        update intelligence.osm_tiles set last_ok_at = now(), last_result = res where name = t.name;
        n := n + 1;
      exception when others then
        update intelligence.osm_tiles set last_result = jsonb_build_object('status', 'ingest_error', 'error', left(sqlerrm, 200), 'at', now()), last_request_id = null where name = t.name;
      end;
    else
      update intelligence.osm_tiles set last_result = jsonb_build_object('status', 'http_' || code, 'at', now()), last_request_id = null where name = t.name;
    end if;
  end loop;
  return n;
end $$;

do $$ declare f text; begin
  foreach f in array array['intelligence.request_osm_tile()','intelligence.ingest_osm_tiles()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 15:05 UTC = about 2am Sydney.
select cron.schedule('sci-osm-request-tile', '5 15 * * *', $$select intelligence.request_osm_tile()$$);
select cron.schedule('sci-osm-ingest-tiles', '*/10 * * * *', $$select intelligence.ingest_osm_tiles()$$);
