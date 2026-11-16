"""Build the public-only access snapshot from official Changwon CSV exports."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[1]


def read_csv(path, encoding):
    with open(path, encoding=encoding, newline="") as handle:
        return list(csv.DictReader(handle))


def coordinates(lat, lng):
    try:
        lat, lng = float(lat), float(lng)
    except ValueError:
        return None
    return {"lat": lat, "lng": lng} if 34 < lat < 36 and 127 < lng < 130 else None


def metres(a, b):
    rad = math.radians
    lat1, lat2 = rad(a["lat"]), rad(b["lat"])
    h = math.sin((lat2 - lat1) / 2)**2 + math.cos(lat1) * math.cos(lat2) * math.sin(rad(b["lng"] - a["lng"]) / 2)**2
    return 12742000 * math.asin(min(1, math.sqrt(h)))


def crossings(rows, dongs):
    source = [r for r in rows if r["관리기관"].strip() == "성산구 경제교통과"]
    if not source or len({r["FID"] for r in source}) != len(source):
        raise ValueError("Crosswalk source missing or has duplicate IDs.")
    grouped = {}
    for row in source:
        dong = row["행정읍면동"].strip().removeprefix("성산구 ")
        if dong not in dongs:
            raise ValueError(f"Unknown administrative dong: {dong}")
        group = grouped.setdefault(dong, {"rows": 0, "present": 0, "curbKnown": 0, "lowered": 0})
        group["rows"] += 1
        if row["존재유무"].strip() == "유":
            group["present"] += 1
            curb = row["보도턱낮춤유무"].strip()
            group["curbKnown"] += curb in ("있음", "없음")
            group["lowered"] += curb == "있음"
    return grouped


def build(stop_path, crossing_path, school_path):
    dongs = {d["name"] for d in json.loads((root / "src/public-regions.json").read_text(encoding="utf-8-sig"))["dongs"]}
    stops = {}
    raw_stops = read_csv(stop_path, "utf-8-sig")
    for row in raw_stops:
        point = coordinates(row["위도"], row["경도"])
        stop_id, name = row["정류소아이디"].strip(), row["정류소명"].strip()
        if point and stop_id and name:
            if stop_id in stops:
                raise ValueError(f"Duplicate stop ID: {stop_id}")
            stops[stop_id] = {"id": stop_id, "number": row["서비스아이디"].strip(),
                              "name": name, "direction": row["방면"].strip(), **point}
    if len(stops) < 3000:
        raise ValueError("Unexpectedly short stop snapshot.")
    sites = json.loads((root / "src/public-facility-reference.json").read_text(encoding="utf-8"))
    school_dongs = {"한빛실버교육원": "용지동", "은총대학": "사파동"}
    school_rows = read_csv(school_path, "utf-8-sig")
    for name, dong in school_dongs.items():
        row, = [r for r in school_rows if r["시설명"].strip() == name and r["관리기관명"].startswith("성산구")]
        point = coordinates(row["위도"], row["경도"])
        if not point or row["영업상태명"] != "운영":
            raise ValueError(f"Verify coordinates or operating status: {name}")
        sites.append({"id": f"school-{dong}", "dong": dong, "name": name, "type": "노인교실",
                      "address": row["소재지도로명주소"], "date": row["데이터기준일자"], **point})
    for site in sites:
        nearby = sorted(((metres(site, stop), stop) for stop in stops.values()),
                        key=lambda entry: (entry[0], entry[1]["id"]))[:3]
        site["stops"] = [{**stop, "metres": round(m), "within500m": m <= 500} for m, stop in nearby]
    excluded_school, = [r for r in school_rows if r["시설명"].strip() == "반송성당 부설 늘푸른노인대학"]
    assert excluded_school["소재지도로명주소"].endswith("(반림동)")
    return {"stopSourceRows": len(raw_stops), "validStopRows": len(stops),
            "sha256": {label: hashlib.sha256(Path(path).read_bytes()).hexdigest()
                       for label, path in (("stops", stop_path), ("crossings", crossing_path), ("schools", school_path))},
            "crossings": crossings(read_csv(crossing_path, "cp949"), dongs), "sites": sites}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("stops", "crosswalks", "schools"):
        parser.add_argument(arg)
    args = parser.parse_args()
    snapshot = build(args.stops, args.crosswalks, args.schools)
    (root / "src/public-access.json").write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
