-- OpenStreetMap (Overpass) ingestion inside the database, for when the Vercel connector cannot reach Overpass.
-- Parses a pg_net response into source_records under a new source run, then matches it with the standard pipeline.
create or replace function intelligence.ingest_osm_response(p_request_id bigint, p_state text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_src uuid; v_run uuid; body jsonb; n_ins int; res jsonb; code int;
begin
  select status_code, case when status_code = 200 then content::jsonb end into code, body from net._http_response where id = p_request_id;
  if code is null then return jsonb_build_object('status', 'no_response_yet'); end if;
  if code <> 200 then return jsonb_build_object('status', 'http_' || code); end if;
  select id into v_src from intelligence.source_registry where source_name = 'OpenStreetMap - Overpass API';
  insert into intelligence.source_runs (source_id, status, trigger, run_metadata)
  values (v_src, 'running', 'manual', jsonb_build_object('connector', 'osm_overpass_db', 'state', p_state, 'request_id', p_request_id))
  returning id into v_run;

  insert into intelligence.source_records (source_id, run_id, external_id, source_url, raw_payload, extracted_name, extracted_sport, extracted_suburb,
    extracted_state, extracted_postcode, extracted_email, extracted_website, extracted_phone, extracted_address, extracted_latitude, extracted_longitude,
    extracted_attributes, content_hash)
  select v_src, v_run, e->>'type' || '/' || (e->>'id'), 'https://www.openstreetmap.org/' || (e->>'type') || '/' || (e->>'id'),
    e->'tags', trim(e->'tags'->>'name'),
    nullif(initcap(replace(replace(split_part(e->'tags'->>'sport', ';', 1), '_', ' '), 'multi', 'Multi-sport')), ''),
    coalesce(e->'tags'->>'addr:suburb', e->'tags'->>'addr:city'),
    p_state, e->'tags'->>'addr:postcode',
    coalesce(e->'tags'->>'email', e->'tags'->>'contact:email'),
    coalesce(e->'tags'->>'website', e->'tags'->>'contact:website', e->'tags'->>'url'),
    coalesce(e->'tags'->>'phone', e->'tags'->>'contact:phone'),
    nullif(trim(coalesce(e->'tags'->>'addr:housenumber', '') || ' ' || coalesce(e->'tags'->>'addr:street', '')), ''),
    coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8), coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8),
    jsonb_build_object('facebook', e->'tags'->>'contact:facebook', 'osm_sport', e->'tags'->>'sport', 'licence', 'ODbL - © OpenStreetMap contributors'),
    md5((e->>'type') || (e->>'id') || coalesce((e->'tags')::text, ''))
  from jsonb_array_elements(body->'elements') e
  where length(trim(coalesce(e->'tags'->>'name', ''))) > 2
  on conflict (source_id, content_hash) do nothing;
  get diagnostics n_ins = row_count;

  res := intelligence.process_pending_records(v_run, 5000);
  perform intelligence.refresh_run_totals(v_run);
  update intelligence.source_registry set last_scanned_at = now(), access_status = 'integrated',
    record_yield = (select count(*) from intelligence.source_records where source_id = v_src),
    audit_notes = 'Runs inside the database via pg_net (Overpass is unreachable from the build workspace). New clubs from this lower-trust source are created as needs_review.'
  where id = v_src;
  return jsonb_build_object('status', 'ok', 'elements', jsonb_array_length(body->'elements'), 'stored', n_ins, 'result', res);
end $$;
revoke all on function intelligence.ingest_osm_response(bigint, text) from public, anon, authenticated;
grant execute on function intelligence.ingest_osm_response(bigint, text) to service_role;
