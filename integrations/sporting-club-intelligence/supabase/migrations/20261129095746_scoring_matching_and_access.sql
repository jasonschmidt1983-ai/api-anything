-- Server-side access and v1 opportunity scoring.
do $$ declare t text; begin
 foreach t in array array['clubs','source_registry','source_runs','source_records','club_source_links','match_candidates',
 'club_contacts','enrichment_observations','club_opportunities','club_scores','outreach_activities','club_territories'] loop
  execute format('drop policy if exists service_role_full_access on intelligence.%I',t);\n  execute format('create policy service_role_full_access on intelligence.%I for all to service_role using (true) with check (true)',t);
 end loop;
end $$;

create index if not exists source_runs_source_id_idx on intelligence.source_runs(source_id);
create index if not exists source_records_run_id_idx on intelligence.source_records(run_id);
create index if not exists source_records_matched_club_id_idx on intelligence.source_records(matched_club_id);
create index if not exists club_source_links_source_id_idx on intelligence.club_source_links(source_id);
create index if not exists club_source_links_source_record_id_idx on intelligence.club_source_links(source_record_id);
create index if not exists match_candidates_candidate_club_id_idx on intelligence.match_candidates(candidate_club_id);
create index if not exists club_contacts_source_id_idx on intelligence.club_contacts(source_id);
create index if not exists enrichment_observations_club_id_idx on intelligence.enrichment_observations(club_id);
create index if not exists enrichment_observations_source_id_idx on intelligence.enrichment_observations(source_id);
create index if not exists club_opportunities_club_id_idx on intelligence.club_opportunities(club_id);
create index if not exists outreach_activities_club_id_idx on intelligence.outreach_activities(club_id);
create index if not exists club_territories_club_id_idx on intelligence.club_territories(club_id);

create or replace function intelligence.refresh_club_scores()
returns integer language plpgsql set search_path=''
as $$
declare changed_count integer;
begin
 insert into intelligence.club_scores
  (club_id,good_sports_fit,engagement_readiness,community_impact,data_confidence,total_score,priority_band,score_reasons,scored_at,model_version)
 select c.id,
  case when lower(coalesce(c.good_sports_status,'')) like '%old accredited%' then 100
       when lower(coalesce(c.good_sports_status,'')) like '%registered%' then 85
       when lower(coalesce(c.good_sports_status,'')) like '%gold accredited%' then 10
       when lower(coalesce(c.good_sports_status,'')) like '%accredited%' then 25 else 50 end,
  least(100,(case when c.contact_email is not null then 40 else 0 end)
   +(case when c.website_url is not null then 24 else 0 end)
   +(case when c.facebook_url is not null or c.instagram_url is not null then 16 else 0 end)
   +(case when c.association_name is not null then 20 else 0 end)),
  least(100,(case when c.junior_participation is true then 50 else 0 end)
   +(case when c.organisation_type ilike '%club%' then 25 else 0 end)
   +(case when c.facility_ownership is not null then 25 else 0 end)),
  (case when c.website_url is not null then 20 else 0 end)
   +(case when c.contact_email is not null then 20 else 0 end)
   +(case when c.lga is not null then 15 else 0 end)
   +(case when c.postcode is not null then 15 else 0 end)
   +(case when c.sport is not null then 15 else 0 end)
   +(case when c.state is not null then 15 else 0 end),
  0,'low','[]'::jsonb,now(),'v1'
 from intelligence.clubs c where c.record_status='active'
 on conflict(club_id) do update set
  good_sports_fit=excluded.good_sports_fit,engagement_readiness=excluded.engagement_readiness,
  community_impact=excluded.community_impact,data_confidence=excluded.data_confidence,
  scored_at=now(),model_version='v1';

 update intelligence.club_scores s set
  total_score=round((s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+
    (s.community_impact*0.20)+(s.data_confidence*0.10),2),
  priority_band=case
   when s.good_sports_fit<=10 then 'hold'
   when (s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+
    (s.community_impact*0.20)+(s.data_confidence*0.10)>=65 then 'high'
   when (s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+
    (s.community_impact*0.20)+(s.data_confidence*0.10)>=40 then 'medium' else 'low' end,
  score_reasons=jsonb_build_array(
   jsonb_build_object('factor','good_sports_status','score',s.good_sports_fit),
   jsonb_build_object('factor','engagement_readiness','score',s.engagement_readiness),
   jsonb_build_object('factor','community_impact','score',s.community_impact),
   jsonb_build_object('factor','data_confidence','score',s.data_confidence))
 where true;
 get diagnostics changed_count=row_count;
 return changed_count;
end $$;
revoke all on function intelligence.refresh_club_scores() from public,anon,authenticated;
grant execute on function intelligence.refresh_club_scores() to service_role;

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

select intelligence.refresh_club_scores();
