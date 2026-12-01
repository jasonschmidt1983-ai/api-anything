-- Club groups (e.g. one licensed group running several venues) share a website domain and office email,
-- so a shared domain or email only counts as an exact identity match when the names are also similar.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_source_record(uuid)'::regprocedure);
  def := replace(def,
    'and (r.extracted_state is null or c.state is null or c.state = upper(r.extracted_state)) limit 1;',
    'and (r.extracted_state is null or c.state is null or c.state = upper(r.extracted_state))
      and extensions.similarity(c.match_key, v_name) >= 0.45 limit 1;');
  def := replace(def,
    'where lower(c.contact_email) = v_email and c.record_status <> ''merged'' limit 1;',
    'where lower(c.contact_email) = v_email and c.record_status <> ''merged''
      and extensions.similarity(c.match_key, v_name) >= 0.45 limit 1;');
  if def not like '%similarity(c.match_key, v_name) >= 0.45 limit 1;%similarity(c.match_key, v_name) >= 0.45 limit 1;%' then
    raise exception 'patch did not apply';
  end if;
  execute def;
end $$;
