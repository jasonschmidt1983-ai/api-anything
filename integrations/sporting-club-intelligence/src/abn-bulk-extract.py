# Usage: python3 src/abn-bulk-extract.py public_split_1_10.zip public_split_11_20.zip out.json
# Source: ABN Bulk Extract, data.gov.au (CC BY 3.0 AU), refreshed weekly. Only organisation names, type, state and postcode are kept.
# Stream-parse ABN Bulk Extract zips; keep active NSW/ACT non-individual entities whose names indicate a sporting organisation.
import sys, zipfile, json, re
import xml.etree.ElementTree as ET

SPORT = re.compile(r"\b(football|soccer|futsal|cricket|netball|basketball|rugby|league|hockey|tennis|baseball|softball|t-?ball|bowls|bowling|athletic|athletics|harriers|swimming|swim|gymnastics?|cycling|cyclists?|bmx|golf|rowing|sailing|yacht|surf life ?saving|slsc|lifesaving|nippers|lacrosse|volleyball|touch|oztag|afl|aussie rules|australian football|squash|badminton|table tennis|archery|equestrian|pony club|polocrosse|campdraft|rodeo|karate|judo|taekwondo|boxing|wrestling|fencing|triathlon|canoe|kayak|dragon boat|outrigger|water polo|diving|skating|ski|snowsport|croquet|petanque|orienteering|rogaining|rifle|pistol|clay target|shooting|motorcycle|motor ?sport|speedway|go ?kart|karting|darts|billiards|snooker|ultimate frisbee|disc golf|handball|ice hockey|lawn bowls|little athletics|sporting|sports|sport|recreation club|cheerleading|calisthenics|dance ?sport|aquatic|water ?ski|fishing club|angling|gridiron|american football|roller derby|pickleball|padel|climbing|bushwalking|riding for the disabled|special olympics|wheelchair sport)\b", re.I)
ORG = re.compile(r"\b(club|clubs|association|assoc|inc|incorporated|league|academy|federation|society|council|union|limited|ltd|co-?operative|committee)\b", re.I)
# Commercial operators, schools, services that are not community sporting organisations.
EXCLUDE = re.compile(r"\b(pty|proprietary|trust|trustee|fund|super|holdings?|investments?|enterprises?|services|consult|consulting|solutions|management|events|productions?|media|marketing|apparel|supplies|store|shop|retail|wholesale|imports?|physio|physiotherapy|medicine|medical|clinic|health|fitness centre|gym|personal training|coaching services|school|college|university|church|parish|ministr(y|ies)|chaplain|museum|theatre|foundation|charitable|scholarship|tab|racing|greyhound|harness|turf club|jockey|bookmaker|casino|hotel|tavern|motel|caravan|resort|property|properties|developments?|construction|building|transport|logistics|veterinary|realty|real estate|finance|insurance|legal|accounting|tours?|travel|hire|rental|ticketing|software|technology|digital)\b", re.I)
KEEP_TYPES = {"OIE", "PUB", "CUC", "PTR", "FPT", "UIE", "NPF", "COP", "CGE", "SGE", "LGE", "DIT", "FXT"}

def text(el, path):
    x = el.find(path)
    return x.text.strip() if x is not None and x.text else None

out = []
seen = 0
for zpath in sys.argv[1:-1]:
    with zipfile.ZipFile(zpath) as z:
        for name in z.namelist():
            if not name.lower().endswith('.xml'):
                continue
            with z.open(name) as f:
                for ev, el in ET.iterparse(f, events=("end",)):
                    if el.tag != "ABR":
                        continue
                    seen += 1
                    try:
                        abn_el = el.find("ABN")
                        if abn_el is None or abn_el.get("status") != "ACT":
                            continue
                        etype = text(el, "EntityType/EntityTypeInd") or ""
                        if el.find("LegalEntity") is not None:  # individuals / sole traders
                            continue
                        main = el.find("MainEntity")
                        if main is None:
                            continue
                        state = text(main, "BusinessAddress/AddressDetails/State")
                        if state not in ("NSW", "ACT"):
                            continue
                        name_ = text(main, "NonIndividualName/NonIndividualNameText") or ""
                        others = [t.text.strip() for t in el.findall("OtherEntity/NonIndividualName/NonIndividualNameText") if t.text]
                        allnames = " ".join([name_] + others)
                        if not SPORT.search(allnames) or not ORG.search(name_ + " " + " ".join(others)):
                            continue
                        if EXCLUDE.search(name_):
                            continue
                        if etype not in KEEP_TYPES and etype != "OIE":
                            pass
                        out.append({
                            "abn": abn_el.text.strip() if abn_el.text else None,
                            "abn_from": abn_el.get("ABNStatusFromDate"),
                            "name": name_, "other_names": others[:5],
                            "entity_type": etype, "entity_type_text": text(el, "EntityType/EntityTypeText"),
                            "state": state, "postcode": text(main, "BusinessAddress/AddressDetails/Postcode"),
                            "dgr": el.find("DGR") is not None, "gst": (el.find("GST").get("status") if el.find("GST") is not None else None),
                        })
                    finally:
                        el.clear()
            print(f"{zpath}:{name} seen={seen} kept={len(out)}", file=sys.stderr, flush=True)
json.dump(out, open(sys.argv[-1], "w"))
print(f"done seen={seen} kept={len(out)}", file=sys.stderr)
