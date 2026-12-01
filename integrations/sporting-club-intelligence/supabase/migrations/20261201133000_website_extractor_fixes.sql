-- Extractor fixes after the first 20-site test:
-- phones only from tel: links or human-formatted numbers bounded by non-digits (unformatted digit runs are page noise);
-- Facebook paths must contain a letter (excludes xmlns "facebook.com/2008/fbml").
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_website_fetches(integer)'::regprocedure);
  def := replace(def,
    $old$(regexp_match(body, '(\(0[2-8]\)\s?[0-9]{4}\s?[0-9]{4}|0[2-8]\s?[0-9]{4}\s?[0-9]{4}|04[0-9]{2}\s?[0-9]{3}\s?[0-9]{3}|1[38]00\s?[0-9]{3}\s?[0-9]{3})'))[1]);$old$,
    $new$(regexp_match(body, '(?:^|[^0-9])(\(0[2378]\) ?[0-9]{4}[ -][0-9]{4}|0[2378] [0-9]{4}[ -][0-9]{4}|04[0-9]{2}[ -][0-9]{3}[ -][0-9]{3}|1[38]00[ -][0-9]{3}[ -][0-9]{3})(?:[^0-9]|$)'))[1]);$new$);
  def := replace(def,
    $old$(regexp_match(body, 'href="tel:([+0-9() ]{8,20})"', 'i'))[1],$old$,
    $new$(regexp_match(body, 'href="tel:(\+?61 ?[2378] ?[0-9 ]{8,10}|\+?61 ?4[0-9 ]{8,10}|\(?0[2378]\)? ?[0-9 ]{8,10}|04[0-9 ]{8,10}|1[38]00 ?[0-9 ]{6,8})"', 'i'))[1],$new$);
  def := replace(def, $old$[A-Za-z0-9.\-_]{3,}/?)', 'i'))[1];$old$, $new$[A-Za-z0-9.\-_]*[A-Za-z][A-Za-z0-9.\-_]{2,}/?)', 'i'))[1];$new$);
  if position('0[2378] [0-9]{4}' in def) = 0 or position('href="tel:(\+?61' in def) = 0 or position('[A-Za-z][A-Za-z0-9.\-_]{2,}' in def) = 0 then
    raise exception 'patch did not apply';
  end if;
  execute def;
end $$;
