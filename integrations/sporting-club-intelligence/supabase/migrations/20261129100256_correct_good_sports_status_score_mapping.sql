-- Use exact status labels. "Gold Accredited" contains the substring "old accredited";
-- exact comparisons prevent Gold clubs being scored as lapsed accreditation.
create or replace function intelligence.refresh_club_scores()
returns integer language plpgsql set search_path=''
as $$
declare changed_count integer;
begin
 insert into intelligence.club_scores
  (club_id,good_sports_fit,engagement_readiness,community_impact,data_confidence,total_score,priority_band,score_reasons,scored_at,model_version)
 select c.id,
  case lower(trim(coalesce(c.good_sports_status,'')))
   when 'old accredited' then 100 when 'registered' then 85
   when 'gold accredited' then 10 when 'accredited' then 25 else 50 end,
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
  total_score=round((s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+(s.community_impact*0.20)+(s.data_confidence*0.10),2),
  priority_band=case when s.good_sports_fit<=10 then 'hold'
   when (s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+(s.community_impact*0.20)+(s.data_confidence*0.10)>=65 then 'high'
   when (s.good_sports_fit*0.45)+(s.engagement_readiness*0.25)+(s.community_impact*0.20)+(s.data_confidence*0.10)>=40 then 'medium'
   else 'low' end,
  score_reasons=jsonb_build_array(
   jsonb_build_object('factor','good_sports_status','score',s.good_sports_fit),
   jsonb_build_object('factor','engagement_readiness','score',s.engagement_readiness),
   jsonb_build_object('factor','community_impact','score',s.community_impact),
   jsonb_build_object('factor','data_confidence','score',s.data_confidence))
 where true;
 get diagnostics changed_count=row_count;
 return changed_count;
end $$;
select intelligence.refresh_club_scores();
