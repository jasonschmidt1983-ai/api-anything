-- Directory filter: any contact details.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.search_clubs(text,text,text,text,text,text,text,text,text,text,text,text,integer,integer)'::regprocedure);
  def := replace(def, '(p_contact = ''none'' and c.contact_score = 0)', '(p_contact = ''none'' and c.contact_score = 0) or (p_contact = ''any'' and c.contact_score > 0)');
  if def not like '%p_contact = ''any''%' then raise exception 'patch did not apply'; end if;
  execute def;
end $$;

-- Run totals derived from the records each run produced (used when a run is processed in several batches).
create or replace function intelligence.refresh_run_totals(p_run_id uuid)
returns void language sql security definer set search_path = '' as $$
  update intelligence.source_runs r set
    records_seen = greatest(r.records_seen, x.seen), records_new = x.new_n, records_matched = x.matched,
    records_possible_duplicates = x.possible, records_review = x.possible, records_contacts_updated = x.contacts,
    status = case when r.status = 'running' then 'succeeded' else r.status end, completed_at = coalesce(r.completed_at, now())
  from (select count(*) seen, count(*) filter (where match_class = 'new') new_n, count(*) filter (where match_class in ('exact','high')) matched,
               count(*) filter (where match_class = 'possible') possible,
               (select count(*) from intelligence.contact_change_log l join intelligence.source_records s2 on s2.id = l.source_record_id
                 join intelligence.clubs c on c.id = l.club_id
                 where s2.run_id = p_run_id and l.action in ('filled','refreshed') and c.origin = 'legacy_import') contacts
        from intelligence.source_records where run_id = p_run_id) x
  where r.id = p_run_id;
$$;
revoke all on function intelligence.refresh_run_totals(uuid) from public, anon, authenticated;
grant execute on function intelligence.refresh_run_totals(uuid) to service_role;

-- Street address on the club record.
alter table intelligence.clubs add column if not exists street_address text;

create or replace function intelligence.apply_record_attributes(p_record_id uuid)
returns void language sql security definer set search_path = '' as $$
  update intelligence.clubs c set
    street_address = coalesce(c.street_address, sr.extracted_address),
    licensed_venue_status = coalesce(c.licensed_venue_status, sr.extracted_attributes->>'licensed_venue_status')
  from intelligence.source_records sr
  where sr.id = p_record_id and c.id = sr.matched_club_id;
$$;
revoke all on function intelligence.apply_record_attributes(uuid) from public, anon, authenticated;
grant execute on function intelligence.apply_record_attributes(uuid) to service_role;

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
    perform intelligence.apply_record_attributes(rec.id);
  end loop;
  if p_run_id is not null then
    update intelligence.source_runs set records_new = n_new, records_matched = n_exact + n_high,
      records_possible_duplicates = n_possible, records_review = n_possible, records_contacts_updated = n_upd
    where id = p_run_id;
  end if;
  return jsonb_build_object('exact', n_exact, 'high', n_high, 'possible', n_possible, 'new', n_new, 'rejected', n_rej, 'contact_updates', n_upd);
end $$;
revoke all on function intelligence.process_pending_records(uuid, integer) from public, anon, authenticated;
grant execute on function intelligence.process_pending_records(uuid, integer) to service_role;

update intelligence.clubs c set street_address = x.addr
from (select distinct on (matched_club_id) matched_club_id, extracted_address addr from intelligence.source_records
      where matched_club_id is not null and extracted_address is not null and match_class in ('exact','high','new')
      order by matched_club_id, discovered_at desc) x
where c.id = x.matched_club_id and c.street_address is null;
