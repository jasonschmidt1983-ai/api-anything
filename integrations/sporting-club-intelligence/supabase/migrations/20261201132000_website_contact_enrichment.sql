-- Contact enrichment from clubs' own public websites, fetched by the database (pg_net).
-- Reads only robots.txt, the homepage and the club's own contact page. Honours "Disallow: /" for all user agents.
-- Keeps role-based or club-domain emails (never personal-domain mailboxes), phone numbers and Facebook/Instagram pages.
create extension if not exists pg_net;

-- Clubs' own websites are authoritative for their own published contacts.
alter table intelligence.source_registry drop constraint if exists source_registry_trust_level_check;
alter table intelligence.source_registry add constraint source_registry_trust_level_check check (trust_level in (
  'official_register','governing_body','club_self_published','open_community','manual'));

do $$
declare def text;
begin
  def := pg_get_functiondef('intelligence.apply_contact_value(uuid,text,text,uuid,uuid,text,text)'::regprocedure);
  def := replace(def, 'p_trust in (''official_register'',''governing_body'')', 'p_trust in (''official_register'',''governing_body'',''club_self_published'')');
  def := replace(def, 'case p_trust when ''official_register'' then 0.9', 'case p_trust when ''club_self_published'' then 0.9 when ''official_register'' then 0.9');
  if def not like '%club_self_published%' then raise exception 'patch did not apply'; end if;
  execute def;
end $$;

insert into intelligence.source_registry (source_name, source_type, base_url, sport, region, state_scope, scan_method, scan_frequency_hours, enabled,
  access_status, access_method, licence, robots_status, audit_notes, audited_at, trust_level)
values ('Club websites (self-published contacts)', 'Club-published contact pages', 'https://', 'Multi-sport', 'NSW/ACT', array['NSW','ACT'], 'html', 720, true,
  'integrated', 'Database-side fetch (pg_net) of each known club website: robots.txt, homepage and the club''s own contact page',
  'Public information published by the club', 'Checked per site; sites disallowing all crawlers are skipped',
  'Collects general enquiry emails (role-based or club-domain only), phone numbers and social pages. Personal-domain mailboxes are not collected.', now(), 'club_self_published')
on conflict (source_name) do nothing;

create table if not exists intelligence.website_fetches (
  id bigserial primary key,
  club_id uuid not null references intelligence.clubs(id),
  url text not null,
  kind text not null check (kind in ('robots','home','contact')),
  request_id bigint,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  status text,
  result jsonb not null default '{}'
);
create index if not exists website_fetches_club_idx on intelligence.website_fetches (club_id, requested_at desc);
create index if not exists website_fetches_pending_idx on intelligence.website_fetches (processed_at) where processed_at is null;
alter table intelligence.website_fetches enable row level security;
revoke all on intelligence.website_fetches from public, anon, authenticated;
grant select, insert, update, delete on intelligence.website_fetches to service_role;
drop policy if exists service_role_full_access on intelligence.website_fetches;
create policy service_role_full_access on intelligence.website_fetches for all to service_role using (true) with check (true);

create or replace function intelligence.site_url(v text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when v is null or trim(v) = '' then null when v ~* '^https?://' then trim(v) else 'https://' || trim(regexp_replace(v, '^/+', '')) end;
$$;

-- Queue robots.txt + homepage fetches for clubs with a website and missing contact channels.
create or replace function intelligence.enqueue_website_fetches(p_limit integer default 100)
returns integer language plpgsql security definer set search_path = '' as $$
declare c record; n integer := 0; base text; ua jsonb := '{"User-Agent":"SportingClubIntelligence/0.3 (community club contact research; contact via club platform)"}';
begin
  for c in
    select cl.id, intelligence.site_url(cl.website_url) url
    from intelligence.clubs cl
    where cl.website_url is not null and cl.record_status in ('active','needs_review')
      and not intelligence.is_shared_host(intelligence.web_domain(cl.website_url))
      and (cl.contact_email is null or cl.phone is null or cl.facebook_url is null)
      and not exists (select 1 from intelligence.website_fetches f where f.club_id = cl.id and f.requested_at > now() - interval '30 days')
    order by (cl.contact_email is null) desc, cl.origin, cl.id
    limit p_limit
  loop
    base := substring(c.url from '^(https?://[^/]+)');
    insert into intelligence.website_fetches (club_id, url, kind, request_id)
    values (c.id, base || '/robots.txt', 'robots', net.http_get(base || '/robots.txt', '{}'::jsonb, ua, 20000)),
           (c.id, c.url, 'home', net.http_get(c.url, '{}'::jsonb, ua, 25000));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Extract contacts from completed responses and apply them with evidence.
create or replace function intelligence.process_website_fetches(p_limit integer default 500)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f record; resp record; body text; dom text; blocked boolean; emails text[]; email text; phone text; fb text; ig text; contact_link text;
  v_src uuid; n_done int := 0; n_found int := 0; n_blocked int := 0; n_fail int := 0; act text; ua jsonb := '{"User-Agent":"SportingClubIntelligence/0.3 (community club contact research)"}';
begin
  select id into v_src from intelligence.source_registry where source_name = 'Club websites (self-published contacts)';
  for f in
    select w.* from intelligence.website_fetches w
    where w.processed_at is null and (exists (select 1 from net._http_response r where r.id = w.request_id) or w.requested_at < now() - interval '15 minutes')
    order by (w.kind = 'robots') desc, w.id limit p_limit
  loop
    select * into resp from net._http_response r where r.id = f.request_id;
    if resp.id is null or resp.timed_out or resp.status_code is null or resp.status_code >= 400 then
      update intelligence.website_fetches set processed_at = now(), status = 'failed',
        result = jsonb_build_object('status_code', resp.status_code, 'error', left(coalesce(resp.error_msg, case when resp.id is null then 'no response' end), 200))
      where id = f.id;
      n_fail := n_fail + 1; continue;
    end if;
    body := left(coalesce(resp.content, ''), 400000);

    if f.kind = 'robots' then
      blocked := body ~* 'user-agent:\s*\*[^\n]*\n(\s*(allow|disallow|crawl-delay)[^\n]*\n)*?\s*disallow:\s*/\s*(\n|$)';
      update intelligence.website_fetches set processed_at = now(), status = case when blocked then 'disallow_all' else 'ok' end where id = f.id;
      n_done := n_done + 1; continue;
    end if;

    -- Wait for this site's robots.txt answer before reading the page.
    if exists (select 1 from intelligence.website_fetches x where x.club_id = f.club_id and x.kind = 'robots' and x.processed_at is null
               and x.requested_at > now() - interval '15 minutes') then
      continue;
    end if;
    -- Respect robots.txt (if it was fetched and disallows everything, ignore this page).
    if exists (select 1 from intelligence.website_fetches x where x.club_id = f.club_id and x.kind = 'robots' and x.status = 'disallow_all'
               and x.requested_at > now() - interval '30 days') then
      update intelligence.website_fetches set processed_at = now(), status = 'robots_disallowed' where id = f.id;
      n_blocked := n_blocked + 1; continue;
    end if;

    dom := intelligence.web_domain(f.url);
    select array_agg(distinct lower(m[1])) into emails
    from regexp_matches(body, '([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})', 'g') m
    where lower(m[1]) !~ '\.(png|jpe?g|gif|svg|webp|css|js)$'
      and lower(m[1]) !~ '(example\.|sentry|wixpress|domain\.com|email\.com|yourdomain|godaddy|squarespace|wordpress|schema\.org|@2x|@3x)'
      and intelligence.email_kind(lower(m[1])) in ('role_based','club_domain','club_named_mailbox');
    -- Prefer an address on the club's own domain, then role-based mailboxes.
    select e into email from unnest(coalesce(emails, '{}')) e
    order by (split_part(e, '@', 2) = dom or dom like '%' || split_part(e, '@', 2)) desc,
             (intelligence.email_kind(e) = 'role_based') desc,
             (split_part(e, '@', 1) ~ '^(info|secretary|admin|contact|enquiries|hello|club)') desc, e
    limit 1;
    phone := coalesce(
      (regexp_match(body, 'href="tel:([+0-9() ]{8,20})"', 'i'))[1],
      (regexp_match(body, '(\(0[2-8]\)\s?[0-9]{4}\s?[0-9]{4}|0[2-8]\s?[0-9]{4}\s?[0-9]{4}|04[0-9]{2}\s?[0-9]{3}\s?[0-9]{3}|1[38]00\s?[0-9]{3}\s?[0-9]{3})'))[1]);
    fb := (regexp_match(body, '(https?://(www\.|m\.)?facebook\.com/(?!sharer|share|plugins|tr\y|dialog|login|policy|privacy|help|events/|groups/|watch)[A-Za-z0-9.\-_]{3,}/?)', 'i'))[1];
    ig := (regexp_match(body, '(https?://(www\.)?instagram\.com/(?!p/|explore|accounts|reel)[A-Za-z0-9._]{2,}/?)', 'i'))[1];

    for act in
      select intelligence.apply_contact_value(f.club_id, x.fld, x.val, v_src, null, f.url, 'club_self_published')
      from (values ('contact_email', email), ('phone', phone), ('facebook_url', fb), ('instagram_url', ig)) x(fld, val) where x.val is not null
    loop
      if act in ('filled','refreshed') then n_found := n_found + 1; end if;
    end loop;
    if email is not null or phone is not null or fb is not null or ig is not null then
      update intelligence.clubs set last_verified_at = now(),
        verification_status = case when verification_status in ('unverified','source_verified') then 'contact_verified' else verification_status end
      where id = f.club_id;
    end if;

    -- No email on the homepage: follow the club's own contact page once.
    if f.kind = 'home' and email is null then
      contact_link := (regexp_match(body, 'href="((https?://[^"]*)?/[^"#?]*contact[^"#?]*)"', 'i'))[1];
      if contact_link is not null then
        if contact_link !~* '^https?://' then contact_link := substring(f.url from '^(https?://[^/]+)') || contact_link; end if;
        if intelligence.web_domain(contact_link) = dom then
          insert into intelligence.website_fetches (club_id, url, kind, request_id)
          values (f.club_id, contact_link, 'contact', net.http_get(contact_link, '{}'::jsonb, ua, 25000));
        end if;
      end if;
    end if;

    update intelligence.website_fetches set processed_at = now(), status = 'ok',
      result = jsonb_build_object('email', email, 'phone', phone, 'facebook', fb, 'instagram', ig, 'emails_seen', coalesce(array_length(emails, 1), 0))
    where id = f.id;
    n_done := n_done + 1;
  end loop;
  return jsonb_build_object('processed', n_done, 'contacts_applied', n_found, 'robots_disallowed', n_blocked, 'failed', n_fail,
    'pending', (select count(*) from intelligence.website_fetches where processed_at is null));
end $$;

do $$ declare f text; begin
  foreach f in array array['intelligence.site_url(text)','intelligence.enqueue_website_fetches(integer)','intelligence.process_website_fetches(integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
