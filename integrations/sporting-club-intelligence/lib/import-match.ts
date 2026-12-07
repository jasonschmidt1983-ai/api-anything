// Matching for workbook imports: a TypeScript mirror of the database rules in
// intelligence.process_source_record (migrations 20261201120000, 20261201123000,
// 20261201129000, 20261201130000), so a dry-run preview classifies rows the same way
// the apply step will. Keep the two in step when either changes.

export type UniverseClub = {
  id: string;
  club_name: string;
  sport: string | null;
  state: string | null;
  suburb: string | null;
  postcode: string | null;
  lga: string | null;
  website_url: string | null;
  contact_email: string | null;
  phone: string | null;
  good_sports_status: string | null;
  organisation_class: string | null;
  abn: string | null;
  record_status?: string | null;
};

export type ImportRow = {
  sheet: string;
  sheetKind: 'clubs' | 'peak_bodies';
  rowIndex: number; // 1-based data row within the sheet
  name: string;
  sportRaw: string | null;
  sport: string | null; // mapped to an app sport label where one is known
  state: string | null;
  address: string | null;
  suburb: string | null;
  postcode: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  contactPage: string | null;
  notes: string | null;
  lga: string | null; // null when the workbook says LGA TBC or ACT (no LGA)
  lgaTbc: boolean;
  goodSportsStatus: string | null;
  orgClassHint: string | null; // peak bodies arrive pre-classified
  emailKind: string | null;
  externalId: string;
};

export type FieldChange = {
  field: 'website_url' | 'contact_email' | 'phone' | 'lga' | 'suburb' | 'postcode' | 'sport' | 'state' | 'good_sports_status';
  label: string;
  current: string | null;
  incoming: string | null;
  // fill: club has nothing, workbook value will be applied.
  // confirm: same value after normalisation, nothing changes.
  // review: both have values and they differ; contacts go to the conflict queue,
  //         descriptive fields keep the club's current value.
  action: 'fill' | 'confirm' | 'review';
};

export type ClassifiedRow = {
  row: ImportRow;
  outcome: 'add' | 'update' | 'unchanged' | 'duplicate' | 'review' | 'reject';
  reason: string;
  score: number | null;
  matchedClub: UniverseClub | null;
  candidateClub: UniverseClub | null; // best near-match for review rows
  changes: FieldChange[];
};

export type ImportDiff = {
  rows: ClassifiedRow[];
  counts: { add: number; update: number; unchanged: number; duplicate: number; review: number; reject: number; contactFills: number; contactReviews: number };
  bySheet: Record<string, { add: number; update: number; unchanged: number; duplicate: number; review: number; reject: number }>;
};

// --- ports of the SQL helpers -------------------------------------------------

/** intelligence.match_name (20261201130000). */
export function matchName(input: string | null | undefined): string {
  let s = ` ${(input ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ')} `;
  const sub = (re: RegExp, to: string) => { s = s.replace(re, to); };
  sub(/ (incorperated|incoporated|incorparated|incorporate|incorp|inc|incorporated|the|ltd|limited|co|assn|pty|cooperative|co op) /g, ' ');
  sub(/ (incorperated|incoporated|incorparated|incorporate|incorp|inc|incorporated|the|ltd|limited|co|assn|pty|cooperative|co op) /g, ' ');
  sub(/ (footbal|footy) /g, ' football ');
  sub(/ (waterpolo) /g, ' water polo ');
  sub(/ jrlfc /g, ' junior rugby league football club ');
  sub(/ rlfc /g, ' rugby league football club ');
  sub(/ rufc /g, ' rugby union football club ');
  sub(/ (jfc|jafc|jsc) /g, ' junior football club ');
  sub(/ (fc|afc) /g, ' football club ');
  sub(/ slsc /g, ' surf life saving club ');
  return s.replace(/\s+/g, ' ').trim();
}

/** intelligence.sport_key (20261201120000). */
export function sportKey(input: string | null | undefined): string | null {
  if (!input || !input.trim()) return null;
  const s = input.toLowerCase();
  if (/australian rules|\bafl\b|aussie rules/.test(s)) return 'afl';
  if (/rugby league|league tag/.test(s)) return 'rugby_league';
  if (/rugby union|^rugby$|rugby 7/.test(s)) return 'rugby_union';
  if (/touch/.test(s)) return 'touch';
  if (/oztag/.test(s)) return 'oztag';
  if (/futsal/.test(s)) return 'futsal';
  if (/soccer|^football$|football \(soccer\)/.test(s)) return 'football';
  if (/surf life|lifesaving|life saving/.test(s)) return 'surf_life_saving';
  if (/little athletics|athletic/.test(s)) return 'athletics';
  if (/swim/.test(s)) return 'swimming';
  if (/lawn bowl|^bowls/.test(s)) return 'bowls';
  if (/netball/.test(s)) return 'netball';
  return s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || null;
}

const CLUBISH = /\b(club|clubs|fc|afc|jfc|rlfc|jrlfc|rufc|slsc|sc|cc|hc|bc|nc|united|rovers|rangers|wanderers|tigers|lions|bulldogs|eagles|hawks|magpies|sharks|panthers|dragons|saints|blues|giants|swans|cats|bears|bombers|demons|kangaroos|roosters|rabbitohs|warriors|knights|storm|titans|cowboys|broncos|raiders)\b/;

/** intelligence.classify_organisation (20261201121000 refinement). */
export function classifyOrganisation(name: string, sport: string | null, legacyType?: string | null): string {
  const raw = ` ${(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const v = raw.replace(/ (rugby league|league tag) /g, ' rl ');
  const s = (sport ?? '').toLowerCase();
  const t = (legacyType ?? '').toLowerCase();
  const clubish = CLUBISH.test(v);
  if (/\b(dissolved|defunct|wound up|in liquidation)\b/.test(v)) return 'inactive_dissolved';
  if (t.startsWith('state sporting')) return 'state_sporting_organisation';
  if ((/^ (nsw|act|new south wales|queensland|victoria|tasmania|western australia|south australia|northern territory|australian|australia) /.test(v)
    || / (nsw|act|australia|queensland|victoria|tasmania|wa|sa|nt) (inc|incorporated|ltd|limited) ?$/.test(v)
    || / (nsw|act|australia|queensland|victoria|tasmania) $/.test(v))
    && !clubish && !/\b(district|junior|regional|zone|region|valley|city|northern|southern|western|eastern|central|north|south|east|west)\b/.test(v)) return 'state_sporting_organisation';
  if (/\b(pcyc|police citizens|community centre|neighbourhood|scouts?|rotary)\b/.test(v) && !clubish) return 'community_organisation';
  if (/police citizens|community centre/.test(s) && !clubish) return 'community_organisation';
  if (/\b(stadium|leisure centre|aquatic centre|sports centre|sports complex|recreation centre|showground|racecourse|indoor sports|aquatic)\b/.test(v) && !clubish) return 'sporting_facility';
  if (/\b(school|college|university sport)\b/.test(v) && !/\b(old|past|old boys|old girls)\b/.test(v) && !clubish) return 'school_program';
  if ((/\b(competition|premiership|tournament|group [0-9]+|zone)\b/.test(v) || /\bleague\b/.test(v)) && !clubish) return 'league_competition';
  if (/\b(regional|region|district|zone|council)\b/.test(v) && /\b(association|council|inc|incorporated)\b/.test(v) && !clubish) return 'regional_association';
  if (/\b(association|assoc|umpires|referees|officials)\b/.test(v) && !clubish) return 'local_association';
  if (/\b(all abilities|inclusive|disabled|disability|special needs|special olympics|deaf|blind|vision impaired|wheelchair|paralympic|riding for the disabled)\b/.test(v) || /disab/.test(s)) return 'inclusive_organisation';
  if (/\b(women|womens|ladies|girls)\b/.test(v)) return 'womens_club';
  const junior = /\b(junior|juniors|jnr|jfc|jrlfc|youth|minis|little athletics|netsetgo|auskick|nippers)\b/.test(v);
  const senior = /\b(senior|seniors|masters|veterans|vets|over 35|over 40|golden oldies)\b/.test(v);
  if (junior && senior) return 'junior_senior_club';
  if (junior) return 'junior_club';
  if (senior) return 'senior_club';
  return 'grassroots_club';
}

/** pg_trgm similarity: Jaccard over trigram sets of "  s " (two leading spaces, one trailing). */
export function trigramSimilarity(a: string, b: string): number {
  const tri = (s: string) => {
    const p = `  ${s} `;
    const out = new Set<string>();
    for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
    return out;
  };
  const A = tri(a), B = tri(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function normWebsite(v: string | null | undefined): string | null {
  const s = (v ?? '').trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/+$/, '');
  return s || null;
}
export function webDomain(v: string | null | undefined): string | null {
  const n = normWebsite(v);
  return n ? n.split('/')[0] || null : null;
}
export function normPhone(v: string | null | undefined): string | null {
  const s = (v ?? '').replace(/[^0-9+]/g, '').replace(/^\+?61/, '0');
  return s || null;
}
const SHARED_HOST = /(facebook\.com|fb\.com|instagram\.com|sportstg\.com|revolutionise\.com\.au|teamapp\.com|wixsite\.com|wordpress\.com|blogspot\.|weebly\.com|squarespace\.com|sites\.google\.com|google\.com|playhq\.com|mysportsite|clubspark|sportsground|acnc\.gov\.au|gmail\.com|bigpond|hotmail|outlook\.com|yahoo|optusnet|iinet|tpg\.com\.au|live\.com|icloud\.com|play\.afl|cricket\.com\.au|netball\.com\.au)/;
export function isSharedHost(domain: string | null): boolean {
  return !domain || SHARED_HOST.test(domain);
}

/** intelligence.email_kind (20261201120000). */
export function emailKind(v: string | null | undefined): string | null {
  if (!v) return null;
  const [local = '', domain = ''] = v.toLowerCase().split('@');
  if (/(gmail|bigpond|hotmail|outlook|yahoo|optusnet|iinet|tpg|live\.com|icloud|internode|westnet|aapt)/.test(domain)) {
    return /(club|fc|football|cricket|netball|rugby|hockey|tennis|sport|swim|athletic|soccer|junior|bowl|league|assoc|team|united|secretary|president|registrar|info)/.test(local)
      ? 'club_named_mailbox' : 'personal_domain';
  }
  if (/^(info|admin|enquiries|enquiry|contact|office|secretary|president|registrar|registrations|juniors|seniors|membership|members|treasurer|hello|club)/.test(local)) return 'role_based';
  return 'club_domain';
}

// --- scoring (mirror of process_source_record) --------------------------------

const QUALIFIER = /\b(junior|juniors|jnr|minor|senior|seniors|women|womens|ladies|girls|masters|veterans|youth)\b/;

type Scored = { club: UniverseClub; score: number; sameName: boolean; exactWhy: string | null };

function sportAgrees(row: ImportRow, club: UniverseClub): boolean {
  const a = sportKey(row.sport), b = sportKey(club.sport);
  if (!a || !b) return false;
  return a === b || b.includes(a) || a.includes(b);
}

function scoreFuzzy(row: ImportRow, club: UniverseClub, rowKey: string, clubKey: string): number {
  const sim = trigramSimilarity(clubKey, rowKey);
  const rk = sportKey(row.sport), ck = sportKey(club.sport);
  let score = sim * 75;
  if (rk && ck && ck === rk) score += 15;
  else if (rk && ck && ck !== rk && !ck.includes(rk)) score -= 15;
  if (row.postcode && club.postcode && club.postcode === row.postcode) score += 10;
  else if (row.suburb && club.suburb && club.suburb.toLowerCase() === row.suburb.toLowerCase()) score += 10;
  else if (row.postcode && club.postcode && club.postcode.slice(0, 3) !== row.postcode.slice(0, 3)) score -= 10;
  if (clubKey === rowKey) score += 10;
  return Math.round(Math.min(100, Math.max(0, score)) * 100) / 100;
}

/** Precomputed lookup structures so a 7k-row diff against 7k clubs stays fast. */
export class UniverseIndex {
  clubs: UniverseClub[];
  private keys: string[];
  private byDomain = new Map<string, UniverseClub[]>();
  private byEmail = new Map<string, UniverseClub[]>();
  private byTrigram = new Map<string, number[]>();

  constructor(clubs: UniverseClub[]) {
    this.clubs = clubs.filter((c) => c.record_status !== 'merged');
    this.keys = this.clubs.map((c) => matchName(c.club_name));
    this.clubs.forEach((c, i) => {
      const d = webDomain(c.website_url);
      if (d) this.byDomain.set(d, [...(this.byDomain.get(d) || []), c]);
      const e = c.contact_email?.trim().toLowerCase();
      if (e) this.byEmail.set(e, [...(this.byEmail.get(e) || []), c]);
      const p = `  ${this.keys[i]} `;
      const seen = new Set<string>();
      for (let j = 0; j + 3 <= p.length; j++) {
        const t = p.slice(j, j + 3);
        if (seen.has(t)) continue;
        seen.add(t);
        const arr = this.byTrigram.get(t) || [];
        arr.push(i);
        this.byTrigram.set(t, arr);
      }
    });
  }

  /** Best match for a row, mirroring the SQL tiers. Returns null when nothing is close. */
  bestMatch(row: ImportRow): Scored | null {
    const rowKey = matchName(row.name);
    const stateOk = (c: UniverseClub) => !row.state || !c.state || c.state.toUpperCase() === row.state.toUpperCase();

    // Exact identity keys: distinctive website domain or club email, with name similarity guard.
    const domain = webDomain(row.website);
    if (domain && !isSharedHost(domain)) {
      for (const c of this.byDomain.get(domain) || []) {
        if (stateOk(c) && trigramSimilarity(matchName(c.club_name), rowKey) >= 0.45) {
          return { club: c, score: 100, sameName: matchName(c.club_name) === rowKey, exactWhy: 'website_domain' };
        }
      }
    }
    const email = row.email?.trim().toLowerCase();
    if (email && ['club_domain', 'role_based', 'club_named_mailbox'].includes(emailKind(email) || '')) {
      for (const c of this.byEmail.get(email) || []) {
        if (trigramSimilarity(matchName(c.club_name), rowKey) >= 0.45) {
          return { club: c, score: 100, sameName: matchName(c.club_name) === rowKey, exactWhy: 'email' };
        }
      }
    }

    // Fuzzy: candidates sharing at least one trigram (pg_trgm % operator uses a 0.3 threshold;
    // scoring below filters properly, so a loose candidate set is safe).
    const candIdx = new Set<number>();
    const p = `  ${rowKey} `;
    for (let j = 0; j + 3 <= p.length; j++) {
      for (const i of this.byTrigram.get(p.slice(j, j + 3)) || []) candIdx.add(i);
    }
    let best: Scored | null = null;
    for (const i of candIdx) {
      const c = this.clubs[i];
      if (!stateOk(c)) continue;
      const sim = trigramSimilarity(this.keys[i], rowKey);
      if (sim < 0.3) continue;
      const score = scoreFuzzy(row, c, rowKey, this.keys[i]);
      if (!best || score > best.score) best = { club: c, score, sameName: this.keys[i] === rowKey, exactWhy: null };
    }
    return best;
  }
}

// --- field-level diff ----------------------------------------------------------

const FIELD_LABELS: Record<FieldChange['field'], string> = {
  website_url: 'Website', contact_email: 'Email', phone: 'Phone', lga: 'LGA', suburb: 'Suburb',
  postcode: 'Postcode', sport: 'Sport', state: 'State', good_sports_status: 'Good Sports status',
};

function compareField(field: FieldChange['field'], current: string | null, incoming: string | null): FieldChange | null {
  const cur = current?.trim() || null;
  const inc = incoming?.trim() || null;
  if (!inc) return null; // workbook blanks never overwrite
  if (!cur) return { field, label: FIELD_LABELS[field], current: null, incoming: inc, action: 'fill' };
  const norm = (v: string) => field === 'website_url' ? normWebsite(v) : field === 'phone' ? normPhone(v) : v.trim().toLowerCase();
  if (norm(cur) === norm(inc)) return { field, label: FIELD_LABELS[field], current: cur, incoming: inc, action: 'confirm' };
  if (field === 'sport' && sportKey(cur) && sportKey(cur) === sportKey(inc)) {
    return { field, label: FIELD_LABELS[field], current: cur, incoming: inc, action: 'confirm' };
  }
  return { field, label: FIELD_LABELS[field], current: cur, incoming: inc, action: 'review' };
}

export function fieldChanges(row: ImportRow, club: UniverseClub): FieldChange[] {
  const pairs: Array<[FieldChange['field'], string | null, string | null]> = [
    ['website_url', club.website_url, row.website],
    ['contact_email', club.contact_email, row.email],
    ['phone', club.phone, row.phone],
    ['lga', club.lga, row.lga],
    ['suburb', club.suburb, row.suburb],
    ['postcode', club.postcode, row.postcode],
    ['sport', club.sport, row.sport],
    ['state', club.state, row.state],
    ['good_sports_status', club.good_sports_status, row.goodSportsStatus],
  ];
  return pairs.map(([f, c, i]) => compareField(f, c, i)).filter((x): x is FieldChange => !!x);
}

// --- row classification --------------------------------------------------------

function identityKey(row: ImportRow): string {
  return [matchName(row.name), sportKey(row.sport) || '', (row.state || '').toUpperCase(), row.postcode || (row.suburb || '').toLowerCase()].join('|');
}

function rejectReason(row: ImportRow): string | null {
  if (!row.name || row.name.trim().length < 3) return 'No club name';
  if (row.state && !['NSW', 'ACT'].includes(row.state.toUpperCase())) return `Outside NSW/ACT scope (${row.state})`;
  const cls = row.orgClassHint || classifyOrganisation(row.name, row.sport);
  if (cls === 'school_program') return 'School club or program (out of Good Sports scope)';
  if (cls === 'inactive_dissolved') return 'Name indicates the organisation is dissolved or defunct';
  return null;
}

export type DiffOptions = {
  // Content hashes of rows a previous import already applied. The database dedupes on
  // (source_id, content_hash), so an unchanged row is never reprocessed; the preview
  // mirrors that by reporting such rows as already imported.
  importedHashes?: Set<string>;
  hashOf?: (row: ImportRow) => string;
};

const MERGE_FIELDS: Array<keyof ImportRow> = ['website', 'email', 'phone', 'contactPage', 'lga', 'suburb', 'postcode', 'address', 'goodSportsStatus', 'notes'];

export function diffImport(rows: ImportRow[], universe: UniverseClub[], opts: DiffOptions = {}): ImportDiff {
  const index = new UniverseIndex(universe);
  const classified: ClassifiedRow[] = [];

  // First pass: fold intra-file duplicates into the first listing, filling its blanks
  // from later listings (the workbook lists some associations on two tabs). This mirrors
  // the database pipeline, where the second record matches the club the first created.
  const kept = new Map<string, ImportRow>();
  const duplicateOf = new Map<ImportRow, ImportRow>();
  for (const row of rows) {
    if (opts.importedHashes && opts.hashOf && opts.importedHashes.has(opts.hashOf(row))) continue;
    if (rejectReason(row)) continue;
    const key = identityKey(row);
    const earlier = kept.get(key);
    if (!earlier) { kept.set(key, { ...row }); continue; }
    duplicateOf.set(row, earlier);
    for (const f of MERGE_FIELDS) {
      if (!earlier[f] && row[f]) (earlier as any)[f] = row[f];
    }
  }

  for (const original of rows) {
    const row = kept.get(identityKey(original)) && !duplicateOf.has(original) ? kept.get(identityKey(original))! : original;
    const base: ClassifiedRow = { row, outcome: 'add', reason: '', score: null, matchedClub: null, candidateClub: null, changes: [] };

    if (opts.importedHashes && opts.hashOf && opts.importedHashes.has(opts.hashOf(original))) {
      classified.push({ ...base, outcome: 'unchanged', reason: 'Already imported and unchanged since' });
      continue;
    }

    const reject = rejectReason(row);
    if (reject) { classified.push({ ...base, outcome: 'reject', reason: reject }); continue; }

    const earlier = duplicateOf.get(original);
    if (earlier) {
      classified.push({ ...base, outcome: 'duplicate', reason: `Same club as ${earlier.sheet} row ${earlier.rowIndex} in this file; its details were merged into that listing` });
      continue;
    }

    const best = index.bestMatch(row);
    if (!best) { classified.push({ ...base, outcome: 'add', reason: 'Not in the directory' }); continue; }

    let cls: 'exact' | 'high' | 'possible' | 'new';
    if (best.exactWhy) cls = 'exact';
    else if (best.sameName && (best.score >= 85 || (row.postcode && best.club.postcode === row.postcode))) cls = 'exact';
    else if (best.score >= 85) cls = 'high';
    else if (best.score >= 62) cls = 'possible';
    else cls = 'new';

    // Junior/senior/women's variants are usually separate organisations: never auto-link.
    if ((cls === 'exact' || cls === 'high') && !best.exactWhy) {
      const rowQ = QUALIFIER.test(matchName(row.name));
      const clubQ = QUALIFIER.test(matchName(best.club.club_name));
      if (rowQ !== clubQ) cls = 'possible';
    }

    if (cls === 'new') { classified.push({ ...base, outcome: 'add', reason: 'No close match in the directory', score: best.score, candidateClub: best.club }); continue; }
    if (cls === 'possible') {
      classified.push({ ...base, outcome: 'review', reason: 'Possible match needs a human decision', score: best.score, candidateClub: best.club, changes: fieldChanges(row, best.club) });
      continue;
    }

    const changes = fieldChanges(row, best.club);
    const effective = changes.filter((c) => c.action !== 'confirm');
    if (!effective.length) {
      classified.push({ ...base, outcome: 'unchanged', reason: 'Already in the directory with the same details', score: best.score, matchedClub: best.club, changes });
    } else {
      classified.push({ ...base, outcome: 'update', reason: cls === 'exact' ? 'Exact match' : 'Strong match', score: best.score, matchedClub: best.club, changes });
    }
  }

  const counts = { add: 0, update: 0, unchanged: 0, duplicate: 0, review: 0, reject: 0, contactFills: 0, contactReviews: 0 };
  const bySheet: ImportDiff['bySheet'] = {};
  for (const c of classified) {
    counts[c.outcome]++;
    bySheet[c.row.sheet] ??= { add: 0, update: 0, unchanged: 0, duplicate: 0, review: 0, reject: 0 };
    bySheet[c.row.sheet][c.outcome]++;
    if (c.outcome === 'update') {
      for (const ch of c.changes) {
        if (['website_url', 'contact_email', 'phone'].includes(ch.field)) {
          if (ch.action === 'fill') counts.contactFills++;
          if (ch.action === 'review') counts.contactReviews++;
        }
      }
    }
  }
  return { rows: classified, counts, bySheet };
}

/**
 * Applies a diff to a universe in memory (fills only; reviews and adds become new clubs).
 * Used by tests to prove idempotency and by the local dry-run to simulate the apply step.
 */
export function applyDiffToUniverse(diff: ImportDiff, universe: UniverseClub[]): UniverseClub[] {
  const byId = new Map(universe.map((c) => [c.id, { ...c }]));
  let n = 0;
  for (const c of diff.rows) {
    if (c.outcome === 'add') {
      n++;
      byId.set(`imported-${n}`, {
        id: `imported-${n}`, club_name: c.row.name, sport: c.row.sport, state: c.row.state,
        suburb: c.row.suburb, postcode: c.row.postcode, lga: c.row.lga, website_url: c.row.website,
        contact_email: c.row.email, phone: c.row.phone, good_sports_status: c.row.goodSportsStatus,
        organisation_class: c.row.orgClassHint || classifyOrganisation(c.row.name, c.row.sport), abn: null,
      });
    } else if (c.outcome === 'update' && c.matchedClub) {
      const club = byId.get(c.matchedClub.id);
      if (!club) continue;
      for (const ch of c.changes) {
        if (ch.action === 'fill') (club as any)[ch.field] = ch.incoming;
      }
    }
  }
  return [...byId.values()];
}
