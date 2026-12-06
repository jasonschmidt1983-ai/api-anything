-- Nickname-only club names (e.g. "Tigers Netball Club") need local evidence (suburb, postcode or LGA) on the page, not just "NSW".
do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.process_domain_checks(integer)'::regprocedure);
  def := replace(def, $o$       and (body ~ '(\mnsw\M|new south wales|canberra|\mact\s+2[69][0-9]{2})'
            or (cl.postcode$o$, $n$       and ((tok !~ '^(tigers|eagles|lions|hawks|magpies|sharks|panthers|dragons|saints|bulldogs|giants|swans|bears|cats|stars|raiders|warriors|knights|roosters|rabbitohs|wolves|falcons|kangaroos|demons|bombers|blues|rangers|rovers|wanderers|cougars|jets|comets|titans|storm|devils|pirates|vikings|crusaders|cobras|colts|chargers|gladiators|spartans|wildcats|thunder|lightning|wolverines|hornets|bees|seagulls|dolphins|marlins|stingrays|wests|easts|norths|souths|brothers|tricolours|celtic|olympic|united)$'
             and body ~ '(\mnsw\M|new south wales|canberra|\mact\s+2[69][0-9]{2})')
            or (cl.postcode$n$);
  if position('tricolours|celtic' in def) = 0 then raise exception 'patch did not apply'; end if;
  execute def;
end $$;

-- Website finder runs continuously: 60 clubs every 10 minutes; responses processed every 5 minutes.
select cron.schedule('sci-website-finder-enqueue', '*/10 * * * *', $$select intelligence.enqueue_domain_checks(60)$$);
select cron.schedule('sci-website-finder-process', '3-59/5 * * * *', $$select intelligence.process_domain_checks(1500)$$);
