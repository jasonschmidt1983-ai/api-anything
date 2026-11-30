type SourceRecord = {
  id: string;
  source_id: string;
  source_url: string;
  extracted_name: string | null;
  extracted_sport: string | null;
  extracted_state: string | null;
  extracted_postcode: string | null;
  extracted_suburb: string | null;
};
type Candidate = {
  club_id: string;
  club_name: string;
  sport: string | null;
  state: string | null;
  lga: string | null;
  postcode: string | null;
  match_score: number;
  match_reasons: Array<{ factor: string; matched?: boolean }>;
};

const baseUrl = required("SUPABASE_URL").replace(/\/$/, "");
const key = required("SUPABASE_SERVICE_ROLE_KEY");
function required(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`Missing ${k}`);
  return v;
}
async function db<T>(path: string, method = "GET", body?: unknown, prefer = "return=representation"): Promise<T> {
  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json",
      "Accept-Profile": "intelligence", "Content-Profile": "intelligence", Prefer: prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Supabase ${method} ${path}: ${res.status} ${await res.text()}`);
  return (res.status === 204 ? [] : await res.json()) as T;
}

async function main(): Promise<void> {
  const records = await db<SourceRecord[]>(
    "source_records?select=id,source_id,source_url,extracted_name,extracted_sport,extracted_state,extracted_postcode,extracted_suburb&processing_status=eq.pending&limit=250",
  );
  let matched = 0;
  let review = 0;
  let newClubs = 0;

  for (const record of records) {
    if (!record.extracted_name) {
      await db(`source_records?id=eq.${record.id}`, "PATCH", {
        processing_status: "review", processed_at: new Date().toISOString(),
      });
      review += 1;
      continue;
    }

    const candidates = await db<Candidate[]>("rpc/find_club_candidates", "POST", {
      p_club_name: record.extracted_name,
      p_sport: record.extracted_sport,
      p_state: record.extracted_state,
      p_postcode: record.extracted_postcode,
      p_limit: 5,
    });
    const best = candidates[0];

    if (!best || Number(best.match_score) < 80) {
      await db(`source_records?id=eq.${record.id}`, "PATCH", {
        processing_status: "new_club", processed_at: new Date().toISOString(),
      });
      newClubs += 1;
      continue;
    }

    const stateAgrees = !!record.extracted_state &&
      best.state?.toUpperCase() === record.extracted_state.toUpperCase();
    const postcodeConflicts = !!record.extracted_postcode && !!best.postcode &&
      best.postcode !== record.extracted_postcode;
    const autoAccept = Number(best.match_score) >= 95 && stateAgrees && !postcodeConflicts;
    const decision = autoAccept ? "accepted" : "human_review";

    await db("match_candidates?on_conflict=source_record_id%2Ccandidate_club_id", "POST", {
      source_record_id: record.id,
      candidate_club_id: best.club_id,
      match_score: best.match_score,
      match_reasons: best.match_reasons,
      decision,
    }, "resolution=merge-duplicates,return=representation");

    if (autoAccept) {
      await db(`source_records?id=eq.${record.id}`, "PATCH", {
        processing_status: "matched",
        matched_club_id: best.club_id,
        processed_at: new Date().toISOString(),
      });
      await db("club_source_links?on_conflict=club_id%2Csource_id%2Csource_url", "POST", {
        club_id: best.club_id,
        source_id: record.source_id,
        source_record_id: record.id,
        source_url: record.source_url,
      }, "resolution=merge-duplicates,return=representation");
      matched += 1;
    } else {
      await db(`source_records?id=eq.${record.id}`, "PATCH", {
        processing_status: "review", processed_at: new Date().toISOString(),
      });
      review += 1;
    }
  }

  await db("rpc/refresh_club_scores", "POST", {});
  console.log(JSON.stringify({ scanned: records.length, matched, review, new_club_candidates: newClubs }));
}
await main();

export {};
