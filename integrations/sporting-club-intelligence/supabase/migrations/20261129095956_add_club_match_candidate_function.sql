create or replace function intelligence.find_club_candidates(
 p_club_name text,p_sport text default null,p_state text default null,p_postcode text default null,p_limit integer default 5
)
returns table(club_id uuid,club_name text,sport text,state text,lga text,postcode text,match_score numeric,match_reasons jsonb)
language sql stable set search_path=''
as $$
 with incoming as (select intelligence.normalise_name(p_club_name) name_norm),
 ranked as (
  select c.id,c.club_name,c.sport,c.state,c.lga,c.postcode,
   round((extensions.similarity(c.normalized_name,i.name_norm)*70
    +case when p_sport is not null and lower(trim(c.sport))=lower(trim(p_sport)) then 15 else 0 end
    +case when p_state is not null and upper(trim(c.state))=upper(trim(p_state)) then 10
          when p_state is not null and c.state is not null then -10 else 0 end
    +case when p_postcode is not null and c.postcode=p_postcode then 5
          when p_postcode is not null and c.postcode is not null then -5 else 0 end)::numeric,2) score
  from intelligence.clubs c cross join incoming i
  where c.record_status='active'
   and (p_state is null or c.state is null or upper(trim(c.state))=upper(trim(p_state)))
   and extensions.similarity(c.normalized_name,i.name_norm)>=0.20
 )
 select r.id,r.club_name,r.sport,r.state,r.lga,r.postcode,greatest(0,least(100,r.score)),
  jsonb_build_array(
   jsonb_build_object('factor','name_similarity','weight',70),
   jsonb_build_object('factor','sport_match','matched',p_sport is not null and lower(trim(coalesce(r.sport,'')))=lower(trim(p_sport))),
   jsonb_build_object('factor','state_match','matched',p_state is not null and upper(trim(coalesce(r.state,'')))=upper(trim(p_state))),
   jsonb_build_object('factor','postcode_match','matched',p_postcode is not null and r.postcode=p_postcode)
  )
 from ranked r order by r.score desc limit greatest(1,least(coalesce(p_limit,5),25));
$$;
revoke all on function intelligence.find_club_candidates(text,text,text,text,integer) from public,anon,authenticated;
grant execute on function intelligence.find_club_candidates(text,text,text,text,integer) to service_role;
revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
