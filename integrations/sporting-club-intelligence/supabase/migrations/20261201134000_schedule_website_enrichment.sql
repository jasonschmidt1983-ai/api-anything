create extension if not exists pg_cron;
-- Website contact enrichment runs inside the database: queue 100 sites every 15 minutes, process responses every 5 minutes.
-- Sites are revisited at most once every 30 days (see enqueue_website_fetches).
select cron.schedule('sci-enqueue-website-fetches', '*/15 * * * *', $$select intelligence.enqueue_website_fetches(100)$$);
select cron.schedule('sci-process-website-fetches', '*/5 * * * *', $$select intelligence.process_website_fetches(400)$$);
-- Weekly duplicate detection and score refresh (Sunday 16:40 UTC = early Monday Sydney time).
select cron.schedule('sci-weekly-duplicates-and-scores', '40 16 * * 0', $$select intelligence.detect_duplicate_clubs(0.8); select intelligence.refresh_club_scores();$$);
