# Converts src/abn-bulk-extract.py output into intelligence.source_records rows (tidied names, inferred sport, noise removed).
# Usage: python3 src/abn-to-source-rows.py part1.json [part2.json ...] rows.json
import json, re, sys, hashlib
SRC = '4eb6bc4c-9649-4642-a4e3-f9bc87a647ed'
NOISE = re.compile(r"\b(fundrais\w*|sub-?branch|auxiliary|supporters?|parents and friends|p ?& ?c|past players|old ?boys|ex-?players|heritage|cultural|charitable|benevolent|welfare|building fund|social club|council|sub.?bran\w*|returned (and|&)? ?serv\w*|victims of crime|political|spiritual|osteopath\w*|chess|children.s safety|neighbourhood centre|catholic women|fire ?fighting|gaming)\b", re.I)
RULES = [
 (r"\b(lawn bowls?|bowling|bowls)\b", 'Bowls'), (r"\bgolf\b", 'Golf'), (r"\b(sailing|yacht|boat club|cruising)\b", 'Sailing / Yachting'),
 (r"\b(surf life ?saving|slsc|surf club|lifesaving|nippers)\b", 'Surf Life Saving'), (r"\btable tennis\b", 'Table Tennis'), (r"\btennis\b", 'Tennis'),
 (r"\b(rugby league|rlfc|jrlfc|r\.l\.f\.c|league tag)\b", 'Football (Rugby League)'), (r"\b(rugby union|rufc|rugby club|rugby)\b", 'Football (Rugby Union)'),
 (r"\b(afl|aussie rules|australian football|australian rules|junior australian football)\b", 'Football (Australian Rules)'),
 (r"\b(soccer|futsal|football association|s\.?c\.?)\b", 'Football (Soccer)'), (r"\bcricket\b", 'Cricket'), (r"\bnetball\b", 'Netball'),
 (r"\bhockey\b", 'Hockey'), (r"\bbasketball\b", 'Basketball'), (r"\b(touch football|touch association|touch)\b", 'Football (Touch)'), (r"\boztag\b", 'Oztag'),
 (r"\b(swimming|swim club|amateur swimming)\b", 'Swimming'), (r"\b(little athletics|athletic|harriers)\b", 'Athletics'),
 (r"\b(cycling|cyclists?|bmx)\b", 'Cycling'), (r"\browing\b", 'Rowing'), (r"\b(canoe|kayak|dragon boat|outrigger)\b", 'Canoeing/Kayaking'),
 (r"\bsquash\b", 'Squash'), (r"\bcroquet\b", 'Croquet'), (r"\bbaseball\b", 'Baseball'), (r"\b(softball|t-?ball)\b", 'Softball'),
 (r"\b(equestrian|pony club|polocrosse|riding for the disabled|dressage|horse)\b", 'Equestrian'), (r"\b(campdraft|rodeo)\b", 'Rodeo / Campdrafting'),
 (r"\bgymnastic", 'Gymnastics'), (r"\bvolleyball\b", 'Volleyball'), (r"\bbadminton\b", 'Badminton'), (r"\bwater polo\b", 'Water Polo'),
 (r"\b(shooting|rifle|pistol|clay target|sporting clays)\b", 'Shooting'), (r"\barchery\b", 'Archery'), (r"\bboxing\b", 'Boxing'),
 (r"\b(karate|judo|taekwondo|martial arts|jiu.?jitsu|kung fu|aikido|kendo|hapkido)\b", 'Martial Arts (Minor Disciplines)'),
 (r"\btriathlon\b", 'Triathlon'), (r"\blacrosse\b", 'Lacrosse'), (r"\b(ski|snowsports?|water ?ski)\b", 'Water Skiing' if False else 'Snow Sports'),
 (r"\b(motor ?cycle|motorcycle|speedway|motor sport|karting|go ?kart)\b", 'Motor Sport'), (r"\b(game fishing|fishing|angling)\b", 'Fishing / Angling'),
 (r"\b(gridiron|american football)\b", 'Football (American/Gridiron)'), (r"\bdarts\b", 'Darts'), (r"\b(billiards|snooker)\b", 'Billiards & Snooker'),
 (r"\b(dance ?sport|calisthenics|cheerleading)\b", 'Dance Sport'), (r"\b(climbing|bushwalking|orienteering|rogaining)\b", 'Outdoor Recreation'),
 (r"\bpickleball\b", 'Pickleball'), (r"\b(ultimate|frisbee|disc golf)\b", 'Ultimate Frisbee/Frisbee/Flying Disk'), (r"\broller (derby|sports?|skating)\b", 'Roller sports'),
 (r"\bfencing\b", 'Fencing'), (r"\bwrestling\b", 'Wrestling'), (r"\bpetanque\b", 'Petanque'), (r"\bdiving\b", 'Diving'), (r"\bhandball\b", 'Handball'),
]
RULES = [(re.compile(p, re.I), s) for p, s in RULES]
KEEP_UP = {'RAAF','RAN','RSLA','FC','AFC','JFC','SC','RSL','SLSC','RLFC','JRLFC','RUFC','AFL','NSW','ACT','PCYC','ANU','UNSW','UTS','YMCA','BMX','CYMS','RDA','ABC','NRL','CSU','UNE','JAFC','SFC','RFC','LTD','II','III','IV'}
SMALL = {'and','of','the','for','at','in','on','de','&'}
def tidy(name):
    if name != name.upper():
        return re.sub(r'\s+', ' ', name).strip()
    words = re.split(r'(\s+|-|/|\()', name.strip())
    out = []
    for i, w in enumerate(words):
        core = re.sub(r'[^A-Za-z]', '', w)
        if core.upper() in KEEP_UP or re.fullmatch(r"([A-Z]\.){2,}[A-Z]?\.?", w):
            out.append(w)
        elif w.lower() in SMALL and i > 0:
            out.append(w.lower())
        else:
            out.append(w[:1].upper() + w[1:].lower() if w else w)
    s = ''.join(out)
    return re.sub(r"(?<=[a-z])'S\b", "'s", re.sub(r'\s+', ' ', s)).strip()
def sport(names):
    t = ' '.join(names)
    for rx, s in RULES:
        if rx.search(t): return s
    return None
data = []
for f in sys.argv[1:-1]: data += json.load(open(f))
rows, dropped = [], 0
for x in data:
    if NOISE.search(x['name']):
        dropped += 1; continue
    name = tidy(x['name'])
    payload = {"name": name, "legal_name": x['name'], "abn": x['abn'], "state": x['state'], "postcode": x['postcode'],
               "attributes": {"entity_type": x['entity_type_text'], "other_names": x['other_names'], "abn_active_from": x['abn_from'], "dgr": x['dgr']}}
    rows.append({"source_id": SRC, "external_id": x['abn'], "source_url": f"https://abr.business.gov.au/ABN/View?abn={x['abn']}",
        "raw_payload": payload, "extracted_name": name, "extracted_sport": sport([x['name']] + x['other_names']),
        "extracted_state": x['state'], "extracted_postcode": x['postcode'], "extracted_abn": x['abn'],
        "extracted_class": None, "extracted_attributes": payload['attributes'],
        "content_hash": hashlib.sha256(json.dumps([x['abn'], payload], sort_keys=True).encode()).hexdigest()})
json.dump(rows, open(sys.argv[-1], 'w'))
print(len(data), 'entities;', dropped, 'dropped as non-club;', len(rows), 'rows;', sum(1 for r in rows if r['extracted_sport']), 'with sport')
