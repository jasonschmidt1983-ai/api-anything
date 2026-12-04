# Converts the team's ACT club contacts spreadsheet (sheets 'ACT Clubs' and 'ACT Peak Bodies') into source_records rows.
# Usage: python3 src/team-spreadsheet-to-source-rows.py ACT_sporting_clubs_contacts.xlsx rows.json
# Rows whose address is in NSW (border towns) are re-tagged NSW after conversion; set SRC to the source_registry id.
import openpyxl, json, re, hashlib, sys
SRC = '8d6ad7a9-8e33-4ea5-94ba-af32592476ea'
SPORT = {'AFL': 'Football (Australian Rules)', 'Football (soccer)': 'Football (Soccer)', 'Rugby League': 'Football (Rugby League)',
         'Rugby Union': 'Football (Rugby Union)', 'Touch Football': 'Football (Touch)', 'Sailing': 'Sailing / Yachting',
         'Disc Golf': 'Ultimate Frisbee/Frisbee/Flying Disk'}
def s(v): v = (str(v).strip() if v is not None else ''); return v or None
def place(addr):
    if not addr: return None, None
    first = addr.split(';')[0]
    pc = re.search(r'\b(2[69]\d\d)\b', first)
    seg = [x.strip() for x in first.split(',') if x.strip()]
    sub = re.sub(r'\s*\bACT\b.*$', '', seg[-1]).strip() if seg else None
    sub = re.sub(r'\b\d{4}\b', '', sub or '').strip() or None
    if sub and re.search(r'\d', sub): sub = None
    if sub:
        m = re.search(r'\b(?:Oval|Ovals|Park|Fields|Field|Centre|Center|Ground|Grounds|Reserve|Courts|Court|Stadium|Hall|School|College|Pool|Complex|Club|Nest|Range|Track|Lake|Rink|Arena|Facility|Gardens)\s+(.+)$', sub)
        if m: sub = m.group(1).strip()
        if len(sub.split()) > 3: sub = None
    return sub, (pc.group(1) if pc else None)
def site(v):
    v = s(v)
    if not v or '.' not in v: return None
    return v if re.match(r'https?://', v, re.I) else 'https://' + v
wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
rows = []
def add(kind, name, sport, addr, web, email, phone, page, notes):
    name = s(name)
    if not name: return
    sub, pc = place(s(addr))
    email = s(email)
    if email and ('@' not in email or ' ' in email.strip()): email = None
    attrs = {'notes': s(notes), 'address': s(addr), 'contact_page': s(page), 'research': 'ACT_sporting_clubs_contacts.xlsx (team, Dec 2026)'}
    payload = {'name': name, 'sport': sport, 'state': 'ACT', 'suburb': sub, 'postcode': pc, 'website': site(web), 'email': email, 'phone': s(phone), 'attributes': attrs}
    ext = kind + ':' + name.lower()
    rows.append({'source_id': SRC, 'external_id': ext, 'source_url': s(page) or site(web) or 'https://www.sport.act.gov.au/',
        'raw_payload': payload, 'extracted_name': name, 'extracted_sport': sport, 'extracted_suburb': sub, 'extracted_state': 'ACT',
        'extracted_postcode': pc, 'extracted_email': email, 'extracted_website': site(web), 'extracted_phone': s(phone),
        'extracted_address': s(addr), 'extracted_class': 'state_sporting_organisation' if kind == 'peak' else None,
        'extracted_attributes': attrs, 'content_hash': hashlib.sha256(json.dumps([ext, payload], sort_keys=True).encode()).hexdigest()})
for r in list(wb['ACT Clubs'].iter_rows(values_only=True))[1:]:
    add('club', r[1], SPORT.get(r[0], r[0]), r[2], r[3], r[4], r[5], r[6], r[7])
for r in list(wb['ACT Peak Bodies'].iter_rows(values_only=True))[1:]:
    add('peak', r[1], SPORT.get(r[0], r[0]), None, r[2], r[3], r[4], r[5], r[6])
json.dump(rows, open(sys.argv[2], 'w'))
print(len(rows), 'rows;', sum(1 for r in rows if r['extracted_suburb']), 'with suburb;', sum(1 for r in rows if r['extracted_postcode']), 'with postcode')
for r in rows[:4] + rows[-2:]: print(r['extracted_name'], '|', r['extracted_sport'], '|', r['extracted_suburb'], r['extracted_postcode'], '|', r['extracted_email'])
