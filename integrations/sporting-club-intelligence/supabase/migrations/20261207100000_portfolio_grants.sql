-- The server (service role) reads portfolio assignments on the club profile and the My Portfolio page.
-- Browser roles keep no access.
revoke all on intelligence.club_portfolio_assignments from public, anon, authenticated;
grant select, insert, update, delete on intelligence.club_portfolio_assignments to service_role;
