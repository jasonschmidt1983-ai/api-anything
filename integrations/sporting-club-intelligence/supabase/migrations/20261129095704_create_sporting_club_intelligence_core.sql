-- Baseline for the Sporting Club Intelligence schema.
-- Prerequisite: legacy public."Sporting Clubs" and public."Sources" tables are already present.
create extension if not exists pg_trgm with schema extensions;
create schema if not exists intelligence;
revoke all on schema intelligence from public,anon,authenticated;
grant usage on schema intelligence to service_role;

create or replace function intelligence.normalise_name(input text)
returns text language sql immutable parallel safe set search_path=''
as $$ select trim(regexp_replace(lower(coalesce(input,'')), '[^a-z0-9]+', ' ', 'g')); $$;

create table intelligence.clubs (
 id uuid primary key default gen_random_uuid(), club_name text not null,
 normalized_name text generated always as (intelligence.normalise_name(club_name)) stored,
 sport text, state text, lga text, suburb text, postcode text, good_sports_status text,
 activity_status text, organisation_type text, program_registration text, website_url text,
 facebook_url text, instagram_url text, linkedin_url text, contact_email text, phone text,
 association_name text, club_president text, licensed_venue_status text, junior_participation boolean,
 facility_ownership text, state_electorate text, federal_electorate text,
 latitude double precision, longitude double precision, source_account_id text,
 identity_key text not null unique,
 record_status text not null default 'active' check(record_status in ('active','inactive','merged','needs_review')),
 first_seen_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
 last_enriched_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table intelligence.source_registry (
 id uuid primary key default gen_random_uuid(), source_name text not null unique, source_type text,
 base_url text, sport text, region text, state_scope text[] not null default array['ACT','NSW'],
 scan_method text not null default 'manual' check(scan_method in ('api','rss','sitemap','html','api_anything','manual','directory')),
 scan_frequency_hours integer not null default 168 check(scan_frequency_hours>0), terms_url text,
 enabled boolean not null default false, last_scanned_at timestamptz, created_at timestamptz not null default now()
);
create table intelligence.source_runs (
 id uuid primary key default gen_random_uuid(), source_id uuid not null references intelligence.source_registry(id),
 started_at timestamptz not null default now(), completed_at timestamptz,
 status text not null default 'running' check(status in ('running','succeeded','partial','failed','blocked','review_required')),
 records_seen integer not null default 0, records_new integer not null default 0,
 records_matched integer not null default 0, error_message text, run_metadata jsonb not null default '{}'::jsonb
);
create table intelligence.source_records (
 id uuid primary key default gen_random_uuid(), source_id uuid not null references intelligence.source_registry(id),
 run_id uuid references intelligence.source_runs(id), external_id text, source_url text not null,
 raw_payload jsonb not null default '{}'::jsonb, extracted_name text, extracted_sport text,
 extracted_suburb text, extracted_state text, extracted_postcode text, extracted_email text,
 extracted_website text, content_hash text not null, discovered_at timestamptz not null default now(),
 processed_at timestamptz, processing_status text not null default 'pending'
 check(processing_status in ('pending','matched','new_club','duplicate','rejected','review')),
 matched_club_id uuid references intelligence.clubs(id), unique(source_id,content_hash)
);
create table intelligence.club_source_links (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 source_id uuid not null references intelligence.source_registry(id), source_record_id uuid references intelligence.source_records(id),
 source_url text not null, external_id text, first_seen_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(), unique(club_id,source_id,source_url)
);
create table intelligence.match_candidates (
 id uuid primary key default gen_random_uuid(), source_record_id uuid not null references intelligence.source_records(id) on delete cascade,
 candidate_club_id uuid not null references intelligence.clubs(id) on delete cascade,
 match_score numeric(5,2) not null check(match_score between 0 and 100),
 match_reasons jsonb not null default '[]'::jsonb,
 decision text not null default 'pending' check(decision in ('pending','accepted','rejected','human_review')),
 reviewed_by uuid, reviewed_at timestamptz, unique(source_record_id,candidate_club_id)
);
create table intelligence.club_contacts (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 contact_name text, role_title text, email text, phone text, contact_source_url text,
 source_id uuid references intelligence.source_registry(id), is_public_business_contact boolean not null default true,
 verification_status text not null default 'unverified'
 check(verification_status in ('unverified','verified','bounced','stale','do_not_contact')),
 last_verified_at timestamptz, created_at timestamptz not null default now(), unique(club_id,email,role_title)
);
create table intelligence.enrichment_observations (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 field_name text not null, field_value jsonb not null, source_id uuid references intelligence.source_registry(id),
 evidence_url text, confidence numeric(4,3) check(confidence between 0 and 1),
 observed_at timestamptz not null default now(), expires_at timestamptz, accepted boolean not null default false
);
create table intelligence.club_opportunities (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 opportunity_type text not null check(opportunity_type in ('good_sports_recruitment','reengagement','grant','participation_growth','inclusion','facility','volunteer_support','other')),
 title text not null, description text, provider_name text, source_url text, opens_at date, closes_at date,
 estimated_value numeric(12,2), status text not null default 'identified'
 check(status in ('identified','qualified','in_progress','submitted','won','lost','expired','dismissed')),
 confidence numeric(4,3) check(confidence between 0 and 1), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table intelligence.club_scores (
 club_id uuid primary key references intelligence.clubs(id) on delete cascade,
 total_score numeric(5,2) not null default 0 check(total_score between 0 and 100),
 good_sports_fit numeric(5,2) not null default 0, engagement_readiness numeric(5,2) not null default 0,
 community_impact numeric(5,2) not null default 0, data_confidence numeric(5,2) not null default 0,
 priority_band text not null default 'low' check(priority_band in ('high','medium','low','hold')),
 score_reasons jsonb not null default '[]'::jsonb, scored_at timestamptz not null default now(), model_version text not null default 'v1'
);
create table intelligence.outreach_activities (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 activity_type text not null check(activity_type in ('call','email','meeting','event','referral','note','campaign')),
 activity_at timestamptz not null default now(), outcome text, notes text, next_action text,
 next_action_at timestamptz, created_by uuid, created_at timestamptz not null default now()
);
create table intelligence.club_territories (
 id uuid primary key default gen_random_uuid(), club_id uuid not null references intelligence.clubs(id) on delete cascade,
 territory_type text not null check(territory_type in ('lga','state_electorate','federal_electorate','region','postcode')),
 territory_name text not null, source_url text, valid_from date, valid_to date, confidence numeric(4,3),
 unique(club_id,territory_type,territory_name)
);

create index clubs_name_trgm_idx on intelligence.clubs using gin(normalized_name extensions.gin_trgm_ops);
create index clubs_geo_idx on intelligence.clubs(state,lga,postcode);
create index clubs_sport_idx on intelligence.clubs(sport);
create index clubs_good_sports_idx on intelligence.clubs(good_sports_status);
create index source_records_status_idx on intelligence.source_records(processing_status,discovered_at);
create index match_candidates_pending_idx on intelligence.match_candidates(decision,match_score desc);
create index opportunities_queue_idx on intelligence.club_opportunities(status,closes_at);
create index club_scores_priority_idx on intelligence.club_scores(priority_band,total_score desc);

create view intelligence.outreach_queue with(security_invoker=true) as
select c.id club_id,c.club_name,c.sport,c.state,c.lga,c.postcode,c.good_sports_status,c.website_url,c.contact_email,
 coalesce(s.total_score,0) total_score,coalesce(s.priority_band,'low') priority_band,s.score_reasons,c.last_enriched_at
from intelligence.clubs c left join intelligence.club_scores s on s.club_id=c.id where c.record_status='active';

do $$ declare t text; begin
 foreach t in array array['clubs','source_registry','source_runs','source_records','club_source_links','match_candidates',
 'club_contacts','enrichment_observations','club_opportunities','club_scores','outreach_activities','club_territories'] loop
  execute format('alter table intelligence.%I enable row level security',t);
  execute format('revoke all on intelligence.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on intelligence.%I to service_role',t);
  execute format('create policy service_role_full_access on intelligence.%I for all to service_role using (true) with check (true)',t);
 end loop;
end $$;
revoke all on intelligence.outreach_queue from public,anon,authenticated;
grant select on intelligence.outreach_queue to service_role;

insert into intelligence.source_registry(source_name,source_type,base_url,sport,region,state_scope,scan_method,enabled)
select source_name,source_type,website,sport,region,
 case when region='ACT' then array['ACT']::text[] when region='NSW' then array['NSW']::text[] else array['ACT','NSW']::text[] end,
 case when source_type='Registration Platform' then 'api_anything' when source_type like '%Association%' then 'html' else 'directory' end,false
from public."Sources" on conflict(source_name) do update set
 source_type=excluded.source_type,base_url=excluded.base_url,sport=excluded.sport,region=excluded.region;

insert into intelligence.clubs(club_name,sport,state,lga,postcode,good_sports_status,activity_status,organisation_type,
 program_registration,website_url,facebook_url,source_account_id,identity_key)
select max(club_name),max(sport),max(state),max(lga),max(postcode),max(good_sports_status),max(activity_status),
 max(organisation_type),max(program_registration),max(website),max(facebook_url),max(source_account_id),
 md5(concat_ws('|',intelligence.normalise_name(club_name),intelligence.normalise_name(sport),
 upper(trim(coalesce(state,''))),upper(trim(coalesce(postcode,''))),intelligence.normalise_name(lga)))
from public."Sporting Clubs" where nullif(trim(club_name),'') is not null
group by md5(concat_ws('|',intelligence.normalise_name(club_name),intelligence.normalise_name(sport),
 upper(trim(coalesce(state,''))),upper(trim(coalesce(postcode,''))),intelligence.normalise_name(lga)))
on conflict(identity_key) do nothing;
