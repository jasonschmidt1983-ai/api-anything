-- Staff edits from the dashboard: contact fields, organisation type, sport and location.
-- Contact changes go to contact_change_log (source "Staff edits (dashboard)", editor's email in contact_kind);
-- other fields are recorded in enrichment_observations as accepted observations. Staff edits override earlier values.
insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, enabled, access_status, access_method,
  licence, robots_status, audit_notes, audited_at, trust_level)
values ('Staff edits (dashboard)', 'Team edits', 'https://api-anything-chi.vercel.app/', 'Multi-sport', 'NSW/ACT', array['NSW','ACT'], 'manual', false,
  'integrated', 'Edited by an approved team member on the club profile', 'Internal', 'n/a',
  'Each change records the editor''s email and time.', now(), 'manual')
on conflict (source_name) do nothing;

create or replace function intelligence.staff_update_club(p_club_id uuid, p_changes jsonb, p_editor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_src uuid; k text; v text; old text; n int := 0;
  contact_fields text[] := array['website_url','contact_email','phone','facebook_url','instagram_url'];
  other_fields text[] := array['organisation_class','sport','suburb','postcode','lga','street_address','junior_participation','good_sports_status'];
begin
  select id into v_src from intelligence.source_registry where source_name = 'Staff edits (dashboard)';
  if not exists (select 1 from intelligence.clubs where id = p_club_id) then return jsonb_build_object('error', 'not_found'); end if;
  for k, v in select key, nullif(trim(value), '') from jsonb_each_text(p_changes) loop
    if k = any(contact_fields) then
      execute format('select %I from intelligence.clubs where id = $1', k) into old using p_club_id;
      if coalesce(old, '') = coalesce(v, '') then continue; end if;
      if k = 'contact_email' and v is not null and v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'invalid_email'); end if;
      if k in ('website_url','facebook_url','instagram_url') and v is not null and v !~* '^https?://' then v := 'https://' || v; end if;
      execute format('update intelligence.clubs set %I = $1, updated_at = now(), last_verified_at = now() where id = $2', k) using v, p_club_id;
      insert into intelligence.contact_change_log (club_id, field_name, old_value, new_value, action, review_status, contact_kind, source_id, evidence_url, confidence)
      values (p_club_id, k, old, coalesce(v, '(removed)'), case when old is null then 'filled' else 'refreshed' end, 'accepted',
              'staff edit by ' || coalesce(p_editor, 'unknown'), v_src, null, 1);
      n := n + 1;
    elsif k = any(other_fields) then
      if k = 'organisation_class' and v is not null and v not in ('grassroots_club','junior_club','senior_club','junior_senior_club','womens_club','inclusive_organisation',
          'state_sporting_organisation','regional_association','local_association','league_competition','sporting_facility','community_organisation','school_program','inactive_dissolved') then
        return jsonb_build_object('error', 'invalid_class');
      end if;
      if k = 'junior_participation' then
        update intelligence.clubs set junior_participation = case lower(coalesce(v,'')) when 'yes' then true when 'true' then true when 'no' then false when 'false' then false else null end,
          updated_at = now() where id = p_club_id;
      else
        execute format('update intelligence.clubs set %I = $1, updated_at = now() where id = $2', k) using v, p_club_id;
        if k = 'organisation_class' then
          update intelligence.clubs set is_grassroots = intelligence.is_grassroots_class(v) where id = p_club_id;
        end if;
      end if;
      insert into intelligence.enrichment_observations (club_id, field_name, field_value, source_id, confidence, accepted)
      values (p_club_id, k, jsonb_build_object('value', v, 'editor', p_editor), v_src, 1, true);
      n := n + 1;
    end if;
  end loop;
  return jsonb_build_object('updated', n);
end $$;
revoke all on function intelligence.staff_update_club(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function intelligence.staff_update_club(uuid, jsonb, text) to service_role;
