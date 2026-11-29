import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { call } from "api-anything";

type SourceConfig = {
  name: string;
  base_url: string;
  api_anything_site: string;
  operation: string;
  args: Record<string, unknown>;
  enabled: boolean;
  min_interval_ms?: number;
  max_tier?: 1 | 2 | 3;
};

type Config = { sources: SourceConfig[] };
type ApiRow = Record<string, unknown>;

const supabaseUrl = required("SUPABASE_URL").replace(/\/$/, "");
const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function db<T>(path: string, method = "GET", body?: unknown, prefer = "return=representation"): Promise<T> {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      "Accept-Profile": "intelligence",
      "Content-Profile": "intelligence",
      Prefer: prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Supabase ${method} ${path}: ${response.status} ${await response.text()}`);
  }
  return (response.status === 204 ? [] : await response.json()) as T;
}

function asRows(data: unknown): ApiRow[] {
  if (Array.isArray(data)) return data.filter(isRecord);
  if (isRecord(data)) {
    for (const key of ["items", "clubs", "results", "data"]) {
      if (Array.isArray(data[key])) return (data[key] as unknown[]).filter(isRecord);
    }
    return [data];
  }
  return [];
}

function isRecord(value: unknown): value is ApiRow {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

async function main(): Promise<void> {
  const configPath = process.argv[2] ?? "config/sources.json";
  const config = JSON.parse(await readFile(configPath, "utf8")) as Config;
  const activeSources = config.sources.filter((source) => source.enabled);

  if (!activeSources.length) {
    console.log("No source operations enabled. Learn and validate a public read operation first.");
    return;
  }

  for (const source of activeSources) {
    const [registered] = await db<Array<{ id: string }>>(
      `source_registry?select=id&source_name=eq.${encodeURIComponent(source.name)}&limit=1`,
    );
    if (!registered) {
      console.warn(`Skipping unregistered source: ${source.name}`);
      continue;
    }

    const [run] = await db<Array<{ id: string }>>("source_runs", "POST", {
      source_id: registered.id,
      status: "running",
      run_metadata: { site: source.api_anything_site, operation: source.operation },
    });

    try {
      const result = await call(source.api_anything_site, source.operation, source.args, {
        callOnly: true,
        maxTier: source.max_tier ?? 1,
        minIntervalMs: source.min_interval_ms ?? 2000,
        timeoutMs: 30_000,
      });

      if (!result.ok) {
        await db("source_runs?id=eq." + run.id, "PATCH", {
          status: result.class === "refused" ? "blocked" : "partial",
          completed_at: new Date().toISOString(),
          error_message: result.reason ?? result.next ?? "API Anything read failed",
          run_metadata: { tier: result.tier ?? null, retry: result.retry ?? null },
        });
        console.warn(`${source.name}: ${result.class} - ${result.reason ?? result.next ?? "no detail"}`);
        continue;
      }

      const rows = asRows(result.data);
      let inserted = 0;
      for (const row of rows) {
        const sourceUrl =
          text(row.source_url) ??
          text(row.url) ??
          text(row.website_url) ??
          text(row.website) ??
          source.base_url;
        // Allow-list fields only: public directory responses can contain incidental personal data.
        const safePayload: ApiRow = {
          club_name: text(row.club_name) ?? text(row.name),
          sport: text(row.sport),
          suburb: text(row.suburb) ?? text(row.town),
          state: text(row.state),
          postcode: text(row.postcode),
          website_url: text(row.website_url) ?? text(row.website),
          facebook_url: text(row.facebook_url),
          instagram_url: text(row.instagram_url),
          linkedin_url: text(row.linkedin_url),
          public_contact_email: text(row.public_contact_email) ?? text(row.club_email),
          source_url: sourceUrl,
        };
        const payload = JSON.stringify(safePayload);
        const contentHash = createHash("sha256").update(payload).digest("hex");

        const persisted = await db<unknown[]>("source_records?on_conflict=source_id%2Ccontent_hash", "POST", {
          source_id: registered.id,
          run_id: run.id,
          external_id: text(row.id) ?? text(row.club_id),
          source_url: sourceUrl,
          raw_payload: safePayload,
          extracted_name: text(row.club_name) ?? text(row.name),
          extracted_sport: text(row.sport),
          extracted_suburb: text(row.suburb) ?? text(row.town),
          extracted_state: text(row.state),
          extracted_postcode: text(row.postcode),
          extracted_email: text(row.public_contact_email) ?? text(row.club_email),
          extracted_website: text(row.website_url) ?? text(row.website),
          content_hash: contentHash,
        });
        inserted += 1;
      }

      await db("source_runs?id=eq." + run.id, "PATCH", {
        status: "succeeded",
        completed_at: new Date().toISOString(),
        records_seen: rows.length,
        records_new: inserted,
        run_metadata: { api_anything_tier: result.tier ?? null, elapsed_ms: result.ms },
      });
      await db("source_registry?id=eq." + registered.id, "PATCH", {
        last_scanned_at: new Date().toISOString(),
      });
      console.log(`${source.name}: processed ${rows.length} records`);
    } catch (error) {
      await db("source_runs?id=eq." + run.id, "PATCH", {
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: error instanceof Error ? error.message : String(error),
      });
      console.error(`${source.name}: scan failed`, error);
    }
  }
}

await main();
