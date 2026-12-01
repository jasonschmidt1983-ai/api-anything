-- Junior/senior/women's/masters variants of the same club name are usually separate organisations: never auto-link them.
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_source_record(uuid)'::regprocedure);
  def := replace(def, 'c.match_key = v_name as same_name,', 'c.match_key = v_name as same_name, c.match_key as cand_key,');
  def := replace(def, '      else v_class := ''new''; end if;
    end if;',
'      else v_class := ''new''; end if;
      if v_class in (''exact'',''high'') and
         (v_name ~ ''\m(junior|juniors|jnr|minor|senior|seniors|women|womens|ladies|girls|masters|veterans|youth)\M'')
         <> (v_best.cand_key ~ ''\m(junior|juniors|jnr|minor|senior|seniors|women|womens|ladies|girls|masters|veterans|youth)\M'') then
        v_class := ''possible'';
      end if;
    end if;');
  if def not like '%v_best.cand_key ~%' or def not like '%c.match_key as cand_key%' then raise exception 'patch did not apply'; end if;
  execute def;
end $$;
