-- Expose the private intelligence schema to PostgREST so the server (service role) can query it.
-- anon/authenticated still have no privileges on it (requests return "permission denied").
-- Also add "intelligence" under Supabase Dashboard -> Project Settings -> Data API -> Exposed schemas so the setting persists.
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, intelligence';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
