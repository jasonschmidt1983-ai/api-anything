-- Register typos and spelling variants normalise to the same match key.
create or replace function intelligence.match_name(input text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    ' ' || regexp_replace(lower(replace(coalesce(input,''),'&',' and ')), '[^a-z0-9]+', ' ', 'g') || ' ',
    ' (incorperated|incoporated|incorparated|incorporate|incorp|inc|incorporated|the|ltd|limited|co|assn|pty|cooperative|co op) ', ' ', 'g'),
    ' (incorperated|incoporated|incorparated|incorporate|incorp|inc|incorporated|the|ltd|limited|co|assn|pty|cooperative|co op) ', ' ', 'g'),
    ' (footbal|footy) ', ' football ', 'g'),
    ' (waterpolo) ', ' water polo ', 'g'),
    ' jrlfc ', ' junior rugby league football club ', 'g'),
    ' rlfc ', ' rugby league football club ', 'g'),
    ' rufc ', ' rugby union football club ', 'g'),
    ' (jfc|jafc|jsc) ', ' junior football club ', 'g'),
    ' (fc|afc) ', ' football club ', 'g'),
    ' slsc ', ' surf life saving club ', 'g'),
    '\s+', ' ', 'g'));
$$;
update intelligence.clubs set club_name = club_name;

-- Identical normalised name in the same postcode is the same organisation even when sport labels differ.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_source_record(uuid)'::regprocedure);
  def := replace(def, 'if v_best.same_name and v_score >= 85 then v_class := ''exact'';',
    'if v_best.same_name and (v_score >= 85 or (r.extracted_postcode is not null and v_best.postcode = r.extracted_postcode)) then v_class := ''exact'';');
  if def not like '%v_best.postcode = r.extracted_postcode)) then v_class%' then raise exception 'patch did not apply'; end if;
  execute def;
end $$;
