// Discovery connectors. Each reads one approved public source and returns normalised organisation records.
// Only organisational contact channels are kept; no player, member or personal data is collected.

export type FoundRecord = {
  external_id: string | null;
  name: string;
  sport?: string | null;
  state?: string | null;
  suburb?: string | null;
  postcode?: string | null;
  lga?: string | null;
  address?: string | null;
  email?: string | null;
  website?: string | null;
  phone?: string | null;
  abn?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  org_class?: string | null;
  attributes?: Record<string, unknown>;
  source_url: string;
};

export type ConnectorResult = { records: FoundRecord[]; notes: string[] };
export type Connector = { key: string; label: string; run: () => Promise<ConnectorResult> };

const UA = 'SportingClubIntelligence/0.3 (club discovery research; respectful crawler)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string, init: RequestInit = {}, timeoutMs = 60_000): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal, headers: { 'User-Agent': UA, ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(t);
  }
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}
const clean = (s: unknown): string | null => {
  if (typeof s !== 'string') return null;
  const v = decodeEntities(s).replace(/\s+/g, ' ').trim();
  return v ? v : null;
};
const titleCase = (s: string | null) => (s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null);
function cleanWebsite(v: unknown): string | null {
  const s = clean(v);
  if (!s || /acnc\.gov\.au|^n\/?a$|^none$/i.test(s) || !/\./.test(s)) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
}

// Sport inference from an organisation name (and optional category hints), using the database's existing sport labels.
const SPORT_RULES: Array<[RegExp, string]> = [
  [/\b(lawn bowls?|bowling|bowls club|bowlo)\b/i, 'Bowls'],
  [/\bgolf\b/i, 'Golf'],
  [/\b(sailing|yacht|boating|cruising club|motor yacht)\b/i, 'Sailing / Yachting'],
  [/\b(surf life ?saving|slsc|surf club)\b/i, 'Surf Life Saving'],
  [/\btennis\b/i, 'Tennis'],
  [/\b(rugby league|rlfc|jrlfc|league tag)\b/i, 'Football (Rugby League)'],
  [/\b(rugby union|rufc|rugby club|junior rugby)\b/i, 'Football (Rugby Union)'],
  [/\b(afl|aussie rules|australian football|australian rules)\b/i, 'Football (Australian Rules)'],
  [/\b(soccer|futsal)\b/i, 'Football (Soccer)'],
  [/\bcricket\b/i, 'Cricket'],
  [/\bnetball\b/i, 'Netball'],
  [/\bhockey\b/i, 'Hockey'],
  [/\bbasketball\b/i, 'Basketball'],
  [/\btouch\b/i, 'Football (Touch)'],
  [/\b(swimming|swim club|amateur swimming)\b/i, 'Swimming'],
  [/\b(little athletics|athletic|harriers)\b/i, 'Athletics'],
  [/\b(cycling|cyclist|bmx)\b/i, 'Cycling'],
  [/\browing\b/i, 'Rowing'],
  [/\b(canoe|kayak|dragon boat|outrigger)\b/i, 'Canoeing/Kayaking'],
  [/\bsquash\b/i, 'Squash'],
  [/\bcroquet\b/i, 'Croquet'],
  [/\b(baseball)\b/i, 'Baseball'],
  [/\b(softball)\b/i, 'Softball'],
  [/\b(equestrian|pony club|polocrosse|riding for the disabled)\b/i, 'Equestrian'],
  [/\b(gymnastic)\b/i, 'Gymnastics'],
  [/\b(volleyball)\b/i, 'Volleyball'],
  [/\b(badminton)\b/i, 'Badminton'],
  [/\b(table tennis)\b/i, 'Table Tennis'],
  [/\b(water polo)\b/i, 'Water Polo'],
  [/\b(shooting|rifle|pistol|clay target)\b/i, 'Shooting'],
  [/\b(archery)\b/i, 'Archery'],
  [/\b(boxing)\b/i, 'Boxing'],
  [/\b(karate|judo|taekwondo|martial arts|jiu.?jitsu)\b/i, 'Martial Arts (Minor Disciplines)'],
  [/\b(triathlon)\b/i, 'Triathlon'],
  [/\b(lacrosse)\b/i, 'Lacrosse'],
  [/\b(ski|snowsports?)\b/i, 'Snow Sports'],
  [/\b(motor ?cycle|motorcycle|speedway|motor sport)\b/i, 'Motor Sport'],
];
export function inferSport(...hints: Array<string | null | undefined>): string | null {
  const text = hints.filter(Boolean).join(' ');
  for (const [re, label] of SPORT_RULES) if (re.test(text)) return label;
  return null;
}

// Licensed venues: sporting clubs (bowls, golf, sailing...) stay grassroots; RSL/workers/leagues venues are community organisations.
function licensedClass(name: string, sport: string | null): string {
  if (/\b(leagues club|rsl|r\.s\.l|services|ex-services|ex servicemen|servicemen|workers|diggers|returned|labor club|citizens|community club|social club|memorial club|country club|ethnic|italian|german|greek|hellenic|croatian|serbian|polish|irish|spanish|austrian|harmonie|club hotel|commercial club|business club|press club|tradies|catholic|masonic|mounted|aero club|bushmen)\b/i.test(name)) {
    return /\b(bowling|golf|sailing|yacht|tennis|surf|cricket|rugby|soccer)\b/i.test(name) && !/\b(rsl|services|workers|leagues|diggers)\b/i.test(name) ? 'grassroots_club' : 'community_organisation';
  }
  return sport ? 'grassroots_club' : 'community_organisation';
}

// --- ClubsNSW "Your Local Club" finder (WP Store Locator public search endpoint) -----------------
const YLC_CENTRES: Array<[number, number]> = [[-32.25, 148.6], [-30.3, 153.11], [-36.08, 146.92], [-31.95, 141.45]];
type YlcStore = { id: string; store: string; address: string; address2: string; city: string; state: string; zip: string; lat: string; lng: string; phone: string; email: string; url: string; terms: string };

export const yourLocalClub: Connector = {
  key: 'clubsnsw_your_local_club',
  label: 'ClubsNSW - Your Local Club finder',
  async run() {
    const notes: string[] = [];
    const byId = new Map<string, YlcStore>();
    for (const [lat, lng] of YLC_CENTRES) {
      const url = `https://www.yourlocalclub.com.au/wp-admin/admin-ajax.php?action=store_search&lat=${lat}&lng=${lng}&max_results=1500&search_radius=500`;
      const rows = (await (await get(url, {}, 120_000)).json()) as YlcStore[];
      for (const r of rows) byId.set(String(r.id), r);
      notes.push(`centre ${lat},${lng}: ${rows.length} clubs`);
      await sleep(10_000); // robots.txt Crawl-delay: 10
    }
    const records: FoundRecord[] = [...byId.values()].map((s) => {
      const name = clean(s.store) || '';
      const terms = clean(s.terms) || '';
      // Sport from the club's name decides grassroots status; venue facilities (e.g. bowling greens) only hint at the sport.
      const nameSport = inferSport(name);
      const sport = nameSport || inferSport(terms.replace(/accessible|food & drink|keno|tab|dine & discover/gi, ''));
      return {
        external_id: String(s.id), name, sport,
        state: clean(s.state)?.toUpperCase() || 'NSW', suburb: titleCase(clean(s.city)), postcode: clean(s.zip),
        address: [clean(s.address), clean(s.address2)].filter(Boolean).join(', ') || null,
        website: cleanWebsite(s.url), phone: clean(s.phone), email: clean(s.email),
        latitude: Number(s.lat) || null, longitude: Number(s.lng) || null,
        org_class: licensedClass(name, nameSport),
        attributes: { licensed_venue_status: 'Licensed club (ClubsNSW member)', venue_features: terms },
        source_url: 'https://www.yourlocalclub.com.au/#findyourlocalclub',
      };
    });
    notes.push(`${records.length} unique clubs`);
    return { records, notes };
  },
};

// --- ClubsACT member clubs (WordPress REST list + public club page for website/phone) --------------
export const clubsAct: Connector = {
  key: 'clubsact_member_clubs',
  label: 'ClubsACT - Member Club Directory',
  async run() {
    const notes: string[] = [];
    const list = (await (await get('https://clubsact.com.au/wp-json/wp/v2/club?per_page=100')).json()) as Array<{ id: number; link: string; title: { rendered: string }; class_list?: string[] }>;
    const records: FoundRecord[] = [];
    for (const c of list) {
      const name = clean(c.title?.rendered) || '';
      let website: string | null = null, phone: string | null = null;
      try {
        const html = await (await get(c.link)).text();
        phone = clean(html.match(/href="tel:([^"]+)"/)?.[1]);
        // The club's own site is the first external link that is not ClubsACT, social media or the agency credit.
        const links = [...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
        website = cleanWebsite(links.find((h) => !/clubsact\.com\.au|facebook\.com|instagram\.com|linkedin\.com|themarkagency|wp-json|xmlrpc|google|gravatar|w\.org/i.test(h)) || null);
        if (phone && /6273 ?4694|62734694/.test(phone.replace(/\s/g, ''))) phone = null; // ClubsACT's own number
      } catch (e) {
        notes.push(`${name}: page not read (${(e as Error).message})`);
      }
      const region = (c.class_list || []).find((k) => k.startsWith('region-'))?.slice(7).replace(/-/g, ' ') || null;
      const sport = inferSport(name);
      records.push({
        external_id: String(c.id), name, sport, state: 'ACT', suburb: titleCase(region), website, phone,
        org_class: licensedClass(name, sport),
        attributes: { licensed_venue_status: 'Licensed club (ClubsACT member)', clubsact_region: region },
        source_url: c.link,
      });
      await sleep(1500);
    }
    notes.push(`${records.length} member clubs`);
    return { records, notes };
  },
};

// --- Capital Football club directory (ACT + southern NSW) -----------------------------------------
const CAPITAL_NSW_TOWNS = /\b(bungendore|cooma|goulburn|yass|queanbeyan|jerrabomberra|monaro|braidwood|murrumbateman|crookwell|bombala|jindabyne|batemans bay|moruya|narooma|young|bega|eden|merimbula|tumut|bellamonaro)\b/i;
export const capitalFootball: Connector = {
  key: 'capital_football_directory',
  label: 'Capital Football - Club Directory',
  async run() {
    const url = 'https://capitalfootball.com.au/club-directory/';
    const html = await (await get(url)).text();
    const items = [...html.matchAll(/clubs-brick--item">\s*<h5>([\s\S]*?)<\/h5>([\s\S]*?)<\/div>/g)];
    const records: FoundRecord[] = items.map((m) => {
      const name = clean(m[1]) || '';
      const href = m[2].match(/href="([^"]+)"/)?.[1] || '';
      const email = href.startsWith('mailto:') ? clean(href.slice(7)) : null;
      return {
        external_id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name,
        sport: 'Football (Soccer)',
        state: CAPITAL_NSW_TOWNS.test(name) ? 'NSW' : 'ACT',
        website: email ? null : cleanWebsite(href), email,
        attributes: { state_inferred: true, affiliation: 'Capital Football' },
        source_url: url,
      };
    });
    return { records, notes: [`${records.length} affiliated clubs listed`] };
  },
};

// --- ACNC charity register (data.gov.au, CC BY 3.0 AU): sporting organisations in NSW and ACT -------
const ACNC_CSV = 'https://data.gov.au/data/dataset/b050b242-4487-4306-abf5-07ca073e5594/resource/8fb32972-24e9-4c95-885e-7140be51be8a/download/datadotgov_main.csv';
const ACNC_SPORT = /\b(football|soccer|cricket|netball|basketball|rugby|hockey|tennis|baseball|softball|bowls|bowling|athletic|athletics|swimming|swim|gymnastics?|cycling|golf|rowing|sailing|yacht|surf life saving|slsc|lifesaving|lacrosse|volleyball|touch football|afl|squash|badminton|archery|equestrian|pony club|karate|judo|taekwondo|boxing|fencing|triathlon|canoe|kayak|water polo|skating|ski|croquet|orienteering|rifle|bmx|dragon boat|outrigger|sporting|sports|sport|recreation club|harriers|little athletics|nippers|riding for the disabled)\b/i;
const ACNC_ORG = /\b(club|association|inc|incorporated|league|academy|federation|society|limited|ltd)\b/i;
const ACNC_EXCLUDE = /\b(theatre|theater|arts|music|museum|foundation|trust|fund|chaplain|medicine|schools?|college|church|parish|ministries|ministry|research|hospital|scholarship|grammar|university|heritage|historical|rotary|lions)\b/i;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export const acncRegister: Connector = {
  key: 'acnc_register_nsw_act',
  label: 'ACNC Charity Register - sporting organisations (NSW/ACT)',
  async run() {
    const text = await (await get(ACNC_CSV, {}, 120_000)).text();
    const rows = parseCsv(text);
    const h = rows[0];
    const ix = (k: string) => h.indexOf(k);
    const [iAbn, iName, iOther, iA1, iA2, iTown, iState, iPc, iWeb] = ['ABN', 'Charity_Legal_Name', 'Other_Organisation_Names', 'Address_Line_1', 'Address_Line_2', 'Town_City', 'State', 'Postcode', 'Charity_Website'].map(ix);
    const records: FoundRecord[] = [];
    for (const r of rows.slice(1)) {
      const state = (r[iState] || '').trim().toUpperCase();
      if (state !== 'NSW' && state !== 'ACT') continue;
      const name = clean(r[iName]) || '';
      const both = `${name} ${r[iOther] || ''}`;
      if (!ACNC_SPORT.test(both) || !ACNC_ORG.test(both) || ACNC_EXCLUDE.test(name)) continue;
      const abn = (r[iAbn] || '').replace(/\D/g, '');
      records.push({
        external_id: abn || null, name: name.replace(/\b(INCORPORATED|INC)\b\.?$/i, (m) => m).trim(),
        sport: inferSport(both), state, suburb: titleCase(clean(r[iTown])), postcode: clean(r[iPc]),
        address: [clean(r[iA1]), clean(r[iA2])].filter(Boolean).join(', ') || null,
        website: cleanWebsite(r[iWeb]), abn: abn || null,
        attributes: { registered_charity: true, other_names: clean(r[iOther]) },
        source_url: abn ? `https://www.acnc.gov.au/charity/charities?search=${abn}` : 'https://data.gov.au/data/dataset/acnc-register',
      });
    }
    return { records, notes: [`${rows.length - 1} charities scanned`, `${records.length} NSW/ACT sporting organisations`] };
  },
};

// --- OpenStreetMap via Overpass (ODbL): mapped sports clubs in NSW and ACT ------------------------
const OSM_QUERY = `[out:json][timeout:180];
(area["ISO3166-2"="AU-NSW"];area["ISO3166-2"="AU-ACT"];)->.a;
(nwr["club"="sport"]["name"](area.a);nwr["leisure"="sports_club"]["name"](area.a););
out center tags;`;
type OsmEl = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags: Record<string, string> };
export const osmOverpass: Connector = {
  key: 'osm_overpass_nsw_act',
  label: 'OpenStreetMap (Overpass API) - sports clubs NSW/ACT',
  async run() {
    const notes: string[] = [];
    let data: { elements: OsmEl[] } | null = null;
    for (const host of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
      try {
        data = await (await get(host, { method: 'POST', body: new URLSearchParams({ data: OSM_QUERY }) }, 200_000)).json();
        notes.push(`served by ${new URL(host).host}`);
        break;
      } catch (e) {
        notes.push(`${new URL(host).host}: ${(e as Error).message}`);
      }
    }
    if (!data) throw new Error(`Overpass unavailable: ${notes.join('; ')}`);
    const records: FoundRecord[] = data.elements.map((e) => {
      const t = e.tags;
      const name = clean(t.name) || '';
      const sportTag = clean(t.sport)?.replace(/_/g, ' ').replace(/;/g, ', ') || null;
      const pc = clean(t['addr:postcode']);
      // ACT postcodes are 2600-2618 and 2900-2920; everything else inside the NSW/ACT areas is NSW.
      const state = clean(t['addr:state'])?.toUpperCase().replace('NEW SOUTH WALES', 'NSW').replace('AUSTRALIAN CAPITAL TERRITORY', 'ACT') ||
        (pc && /^(26(0\d|1[0-8])|29([01]\d|20))$/.test(pc) ? 'ACT' : 'NSW');
      return {
        external_id: `${e.type}/${e.id}`, name,
        sport: inferSport(name, sportTag) || (sportTag ? titleCase(sportTag) : null),
        state: state === 'ACT' || state === 'NSW' ? state : null,
        suburb: clean(t['addr:suburb']) || clean(t['addr:city']), postcode: pc,
        address: [clean(t['addr:housenumber']), clean(t['addr:street'])].filter(Boolean).join(' ') || null,
        website: cleanWebsite(t.website || t['contact:website']), phone: clean(t.phone || t['contact:phone']),
        email: clean(t.email || t['contact:email']),
        latitude: e.lat ?? e.center?.lat ?? null, longitude: e.lon ?? e.center?.lon ?? null,
        attributes: { facebook: clean(t['contact:facebook']), osm_sport: sportTag, licence: 'ODbL - © OpenStreetMap contributors' },
        source_url: `https://www.openstreetmap.org/${e.type}/${e.id}`,
      };
    }).filter((r) => r.name.length > 2);
    notes.push(`${records.length} named clubs`);
    return { records, notes };
  },
};

export const CONNECTORS: Record<string, Connector> = Object.fromEntries(
  [yourLocalClub, clubsAct, capitalFootball, acncRegister, osmOverpass].map((c) => [c.key, c]),
);
