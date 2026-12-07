// Workbook parsing and column mapping for the importer. Pure functions: no database access,
// so the same code powers the API preview, the tests and the local dry-run script.
import * as XLSX from 'xlsx';
import { parseCsv } from './connectors';
import { emailKind, matchName, sportKey, type ImportRow } from './import-match';

export type WorkbookSheet = { name: string; headers: string[]; rows: string[][]; headerRow: number };
export type ParsedWorkbook = { fileName: string; sheets: WorkbookSheet[] };

export type ImportField = 'name' | 'sport' | 'state' | 'address' | 'suburb' | 'postcode' | 'website' | 'email' | 'phone' | 'contact_page' | 'notes' | 'lga' | 'good_sports_status';
export const IMPORT_FIELDS: Array<{ key: ImportField; label: string; required?: boolean }> = [
  { key: 'name', label: 'Club name', required: true },
  { key: 'sport', label: 'Sport' },
  { key: 'state', label: 'State' },
  { key: 'address', label: 'Suburb / address' },
  { key: 'suburb', label: 'Suburb (separate column)' },
  { key: 'postcode', label: 'Postcode (separate column)' },
  { key: 'website', label: 'Website' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'contact_page', label: 'Contact page' },
  { key: 'notes', label: 'Notes' },
  { key: 'lga', label: 'LGA' },
  { key: 'good_sports_status', label: 'Good Sports status' },
];

export type SheetMapping = { include: boolean; kind: 'clubs' | 'peak_bodies'; columns: Partial<Record<ImportField, string>> };
export type WorkbookMapping = Record<string, SheetMapping>;

const cell = (v: unknown): string => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());

/** Finds the header row: the first row naming at least two known workbook columns. */
function findHeaderRow(rows: string[][]): number {
  const known = /^(sport|club|club name|name|suburb|address|website|email|phone|lga|state|notes|contact)/i;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const hits = rows[i].filter((c) => known.test(c.trim())).length;
    if (hits >= 2) return i;
  }
  return 0;
}

function toSheet(name: string, grid: unknown[][]): WorkbookSheet {
  const rows = grid.map((r) => r.map(cell));
  const headerRow = findHeaderRow(rows);
  const headers = (rows[headerRow] || []).map((h, i) => h || `Column ${i + 1}`);
  const body = rows.slice(headerRow + 1).filter((r) => r.some((c) => c !== ''));
  return { name, headers, rows: body, headerRow };
}

export function parseWorkbook(buffer: Buffer | Uint8Array, fileName: string): ParsedWorkbook {
  if (/\.csv$/i.test(fileName)) {
    const text = new TextDecoder('utf-8').decode(buffer);
    return { fileName, sheets: [toSheet(fileName.replace(/\.csv$/i, ''), parseCsv(text))] };
  }
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheets = wb.SheetNames.map((name) => {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    return toSheet(name, grid);
  });
  return { fileName, sheets };
}

/** Default sheet handling: club and peak-body tabs in, summary and removed tabs out. */
export function defaultSheetKind(name: string): { include: boolean; kind: 'clubs' | 'peak_bodies' } {
  const n = name.toLowerCase();
  if (/summary|removed|school|readme|instructions/.test(n)) return { include: false, kind: 'clubs' };
  if (/peak|association|governing/.test(n)) return { include: true, kind: 'peak_bodies' };
  return { include: true, kind: 'clubs' };
}

const HEADER_HINTS: Array<[ImportField, RegExp]> = [
  ['name', /^(club|club name|organisation|organization|name)$/i],
  ['sport', /^sport$/i],
  ['state', /^state$/i],
  ['address', /suburb\s*\/\s*address|street address|^address$/i],
  ['suburb', /^suburb$|^town$/i],
  ['postcode', /^postcode$|^post code$/i],
  ['website', /^(website|web site|url)$/i],
  ['email', /^(email|e-mail|email address)$/i],
  ['phone', /^(phone|telephone|mobile|contact number)$/i],
  ['contact_page', /contact page|contact url/i],
  ['notes', /^notes?$/i],
  ['lga', /^lga$|local government/i],
  ['good_sports_status', /good sports|gs status|accreditation/i],
];

export function defaultMapping(parsed: ParsedWorkbook): WorkbookMapping {
  const mapping: WorkbookMapping = {};
  for (const sheet of parsed.sheets) {
    const { include, kind } = defaultSheetKind(sheet.name);
    const columns: SheetMapping['columns'] = {};
    for (const [field, re] of HEADER_HINTS) {
      const hit = sheet.headers.find((h) => re.test(h.trim()));
      if (hit) columns[field] = hit;
    }
    mapping[sheet.name] = { include: include && !!columns.name, kind, columns };
  }
  return mapping;
}

// --- workbook value handling ---------------------------------------------------

// Workbook sport labels mapped to the labels the app's discovery uses, so seeded clubs
// line up with discovered ones in filters. Unmapped labels are kept as written.
const SPORT_MAP: Record<string, string> = {
  afl: 'Football (Australian Rules)',
  'football (soccer)': 'Football (Soccer)',
  'rugby league': 'Football (Rugby League)',
  'rugby union': 'Football (Rugby Union)',
  'touch football': 'Football (Touch)',
  sailing: 'Sailing / Yachting',
  waterpolo: 'Water Polo',
  'water polo': 'Water Polo',
  'motor sports': 'Motor Sport',
  motorsport: 'Motor Sport',
  motorcycling: 'Motor Sport',
  snowsports: 'Snow Sports',
  'disc golf': 'Ultimate Frisbee/Frisbee/Flying Disk',
  'ultimate frisbee': 'Ultimate Frisbee/Frisbee/Flying Disk',
  'dragon boat': 'Canoeing/Kayaking',
  'outrigger canoe': 'Canoeing/Kayaking',
  'paddle sports': 'Canoeing/Kayaking',
  judo: 'Martial Arts (Minor Disciplines)',
  karate: 'Martial Arts (Minor Disciplines)',
  taekwondo: 'Martial Arts (Minor Disciplines)',
  jujitsu: 'Martial Arts (Minor Disciplines)',
  'kang fu': 'Martial Arts (Minor Disciplines)',
  'cycling (incl. bmx, mtb, road & track)': 'Cycling',
  'shooting - pistol': 'Shooting',
  'shooting - rifle': 'Shooting',
  'peak body': '',
  'disability sport': '',
};
export function mapSport(raw: string | null): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  if (key in SPORT_MAP) return SPORT_MAP[key] || null;
  return raw.trim();
}

const ACT_NO_LGA = /australian capital territory \(no lga\)/i;
export function parseLga(raw: string | null): { lga: string | null; tbc: boolean } {
  const v = (raw ?? '').trim();
  if (!v || ACT_NO_LGA.test(v)) return { lga: null, tbc: false };
  if (/^lga tbc$/i.test(v) || /^tbc$/i.test(v)) return { lga: null, tbc: true };
  return { lga: v, tbc: false };
}

/** Extracts "GS Status: Gold (Netball NSW list, 7 Dec 2026)" style notes into a status value. */
export function parseGoodSportsStatus(notes: string | null, direct: string | null): string | null {
  const clean = (v: string) => v.replace(/\s*\(.*$/, '').trim();
  if (direct?.trim()) return clean(direct) || null;
  const m = (notes ?? '').match(/GS\s*[Ss]tatus[:\-]?\s*([^.;|]+)/);
  if (!m) return null;
  const v = clean(m[1]);
  if (/^gold/i.test(v)) return 'Gold';
  if (/^old accredited/i.test(v)) return 'Old Accredited';
  if (/^accredited/i.test(v)) return 'Accredited';
  if (/^registered/i.test(v)) return 'Registered';
  if (/^withdrawn/i.test(v)) return 'Withdrawn';
  if (/^new/i.test(v)) return 'New';
  return v || null;
}

const VENUE_WORDS = /\b(?:Oval|Ovals|Park|Fields|Field|Centre|Center|Ground|Grounds|Reserve|Courts|Court|Stadium|Hall|School|College|Pool|Complex|Club|Nest|Range|Track|Lake|Rink|Arena|Facility|Gardens)\s+(.+)$/;

/** Suburb and postcode from a workbook address, following the team spreadsheet converter. */
export function parsePlace(address: string | null): { suburb: string | null; postcode: string | null } {
  if (!address) return { suburb: null, postcode: null };
  const first = address.split(';')[0];
  const pc = first.match(/\b(\d{4})\b/)?.[1] || null;
  const segs = first.split(',').map((x) => x.trim()).filter(Boolean);
  let sub: string | null = segs.length ? segs[segs.length - 1] : null;
  if (sub) {
    sub = sub.replace(/\s*\b(ACT|NSW)\b.*$/i, '').replace(/\b\d{4}\b/g, '').trim() || null;
    if (sub && /\d/.test(sub)) sub = null;
    if (sub) {
      const m = sub.match(VENUE_WORDS);
      if (m) sub = m[1].trim();
      if (sub.split(/\s+/).length > 3) sub = null;
    }
  }
  // "Albury Sportsground, Albury NSW 2640" style: suburb is the segment before the state.
  if (!sub && segs.length > 1) {
    const cand = segs[segs.length - 1].replace(/\b(NSW|ACT)\b.*$/i, '').replace(/\b\d{4}\b/g, '').trim();
    if (cand && !/\d/.test(cand) && cand.split(/\s+/).length <= 3) sub = cand;
  }
  return { suburb: sub, postcode: pc };
}

export function sheetState(sheetName: string, stateCell: string | null, address: string | null): string | null {
  const cellState = (stateCell ?? '').trim().toUpperCase();
  if (cellState === 'NSW' || cellState === 'ACT') return cellState;
  if (/\bACT\b/i.test(sheetName)) return 'ACT';
  if (/\bNSW\b/i.test(sheetName)) return 'NSW';
  const m = (address ?? '').match(/\b(NSW|ACT)\b\s*\d{4}\b/i) || (address ?? '').match(/\b(NSW|ACT)\b\s*$/i);
  return m ? m[1].toUpperCase() : null;
}

function cleanWebsite(v: string | null): string | null {
  const s = (v ?? '').trim();
  if (!s || !/\./.test(s) || /^n\/?a$/i.test(s)) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
}
function cleanEmail(v: string | null): string | null {
  const s = (v ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

export function rowsToImportRows(parsed: ParsedWorkbook, mapping: WorkbookMapping): ImportRow[] {
  const out: ImportRow[] = [];
  for (const sheet of parsed.sheets) {
    const m = mapping[sheet.name];
    if (!m?.include || !m.columns.name) continue;
    const idx = (field: ImportField) => {
      const h = m.columns[field];
      return h ? sheet.headers.indexOf(h) : -1;
    };
    const get = (row: string[], field: ImportField): string | null => {
      const i = idx(field);
      const v = i >= 0 ? (row[i] ?? '').trim() : '';
      return v || null;
    };
    sheet.rows.forEach((row, i) => {
      const name = get(row, 'name') || '';
      const address = get(row, 'address');
      const place = parsePlace(address);
      const sportRaw = get(row, 'sport');
      const { lga, tbc } = parseLga(get(row, 'lga'));
      const notes = get(row, 'notes');
      const email = cleanEmail(get(row, 'email'));
      const state = sheetState(sheet.name, get(row, 'state'), address);
      const sport = mapSport(sportRaw);
      const suburb = get(row, 'suburb') || place.suburb;
      const postcode = get(row, 'postcode') || place.postcode;
      out.push({
        sheet: sheet.name,
        sheetKind: m.kind,
        rowIndex: i + 1,
        name,
        sportRaw,
        sport,
        state,
        address,
        suburb,
        postcode,
        website: cleanWebsite(get(row, 'website')),
        email,
        phone: get(row, 'phone'),
        contactPage: cleanWebsite(get(row, 'contact_page')),
        notes,
        lga,
        lgaTbc: tbc,
        goodSportsStatus: parseGoodSportsStatus(notes, get(row, 'good_sports_status')),
        orgClassHint: m.kind === 'peak_bodies' ? 'state_sporting_organisation' : null,
        emailKind: emailKind(email),
        externalId: `wb:${m.kind}:${matchName(name)}|${sportKey(sport) || ''}|${(state || '').toUpperCase()}|${postcode || (suburb || '').toLowerCase()}`,
      });
    });
  }
  return out;
}
