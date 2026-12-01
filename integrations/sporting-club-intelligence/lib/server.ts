import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Server-only: the service-role key never leaves this module or reaches the browser bundle.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const service = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

export type Db = SupabaseClient<any, any, any>;
export function serviceDb(): Db {
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false }, db: { schema: 'intelligence' } });
}

type Guard = { ok: true; db: Db; email: string } | { ok: false; res: NextResponse };

/** Validates the Supabase access token and the email allow-list before any service-role access. */
export async function guard(request: NextRequest): Promise<Guard> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '');
  if (!token) return { ok: false, res: fail('Sign in to access the dashboard.', 401) };
  if (!url || !anon || !service) return { ok: false, res: fail('Dashboard server is missing Supabase configuration.', 503) };
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user?.email) return { ok: false, res: fail('Your session is invalid or expired.', 401) };
  const allowed = (process.env.PLATFORM_ALLOWED_EMAILS || '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length || !allowed.includes(data.user.email.toLowerCase()))
    return { ok: false, res: fail('Your account is not on the dashboard access list.', 403) };
  return { ok: true, db: serviceDb(), email: data.user.email };
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; without a configured secret scheduled scans stay off. */
export function isCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && request.headers.get('authorization') === `Bearer ${secret}`;
}
