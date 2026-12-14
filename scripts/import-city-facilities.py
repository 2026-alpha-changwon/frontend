"""Build Changwon public facility points from the city's CSVs and SGIS dong boundaries.

Run from the frontend folder with Python 3.10+:
    python scripts/import-city-facilities.py ../자료 ../changwon/tmp/public-15037805.csv

No address geocoding or case data. Only derived dong labels are exported.
"""
import argparse
import csv
import hashlib
import heapq
import json
import math
import struct
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DISTRICTS = {
    "38111": "의창구", "38112": "성산구", "38113": "마산합포구",
    "38114": "마산회원구", "38115": "진해구",
}
FILES = [
    ("경상남도_창원시_마을회관및경로당_20260102.csv", "시설명", None),
    ("경상남도_창원시_그늘막쉼터_20250101.csv", "설치장소명", "그늘막쉼터"),
    ("경상남도_창원시_건강증진센터_20250528.csv", "건강증진센터명", "건강증진센터"),
]


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def normalized(text):
    return "".join(text.split())


def project(lat, lng):
    """Local lon/lat to SGIS easting/northing, EPSG:5179 (GRS80).

    Transverse Mercator series, Snyder, USGS Professional Paper 1395 §8.
    Only used near the central meridian for the Changwon spatial join.
    """
    from math import cos, sin, tan, radians, sqrt
    a, f, k = 6378137.0, 1 / 298.257222101, 0.9996
    e2 = f * (2 - f)
    e4, e6 = e2**2, e2**3

    def meridian(p):
        return a * (
            (1 - e2/4 - 3*e4/64 - 5*e6/256) * p
            - (3*e2/8 + 3*e4/32 + 45*e6/1024) * sin(2*p)
            + (15*e4/256 + 45*e6/1024) * sin(4*p)
            - 35*e6/3072 * sin(6*p)
        )

    p = radians(lat)
    t, ep = tan(p)**2, e2 / (1 - e2)
    n = a / sqrt(1 - e2*sin(p)**2)
    c, h = ep*cos(p)**2, cos(p)*radians(lng - 127.5)
    x = n * (h + (1 - t + c)*h**3/6 + (5 - 18*t + t**2 + 72*c - 58*ep)*h**5/120)
    y = meridian(p) - meridian(radians(38))
    y += n*tan(p) * (h**2/2 + (5 - t + 9*c + 4*c**2)*h**4/24
                     + (61 - 58*t + t**2 + 600*c - 330*ep)*h**6/720)
    return 1000000 + k*x, 2000000 + k*y


def boundaries(folder):
    """Read just the polygon rings and matching DBF fields of the five SGIS extracts."""
    for code, district in DISTRICTS.items():
        base = f"bnd_dong_{code}_2025_2Q"
        path = folder / base / base
        crs = path.with_suffix(".prj").read_text(encoding="ascii")
        if "Korea_2000_Korea_Unified_Coordinate_System" not in crs:
            raise ValueError(f"Check projection: {base}")

        dbf = path.with_suffix(".dbf").read_bytes()
        count, start, size = struct.unpack_from("<IHH", dbf, 4)
        fields = [dbf[i:i+11].rstrip(b"\0") for i in range(32, start - 1, 32)]
        if fields != [b"BASE_DATE", b"ADM_CD", b"ADM_NM"] or size != 42:
            raise ValueError(f"Check district attributes: {base}")
        data = path.with_suffix(".shp").read_bytes()
        offset = 100
        for index in range(count):
            row = dbf[start + index*size:start + (index+1)*size]
            dong = row[17:].decode("utf-8").strip()
            record, length = struct.unpack_from(">ii", data, offset)
            offset += 8
            shape, *bounds, nrings, npoints = struct.unpack_from("<i4d2i", data, offset)
            if shape != 5 or record != index + 1 or row[1:14] != ("20250630" + code).encode("ascii"):
                raise ValueError(f"Check boundary source: {base}")
            rings = (*struct.unpack_from(f"<{nrings}i", data, offset + 44), npoints)
            coords = offset + 44 + 4*nrings
            edges = []
            for i, j in zip(rings, rings[1:]):
                points = struct.iter_unpack("<dd", data[coords + 16*i:coords + 16*j])
                x1, y1 = next(points)
                for x2, y2 in points:
                    if y2 != y1:
                        edges.append((x1, y1, x2, y2))
                    x1, y1 = x2, y2
            yield district, dong, bounds, edges
            offset += 2*length


def contains(x, y, bounds, edges):
    if not (bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]):
        return False
    # Even–odd rule over all rings handles islands and holes without joining them.
    inside = False
    for x1, y1, x2, y2 in edges:
        if (y1 > y) != (y2 > y) and x < x1 + (y-y1)*(x2-x1)/(y2-y1):
            inside = not inside
    return inside


def point(row):
    lat, lng = float(row["위도"]), float(row["경도"])
    if not (35 < lat < 35.5 and 128.3 < lng < 129):
        raise ValueError("Check the coordinates of a source row")
    return lat, lng


def stop_index(path):
    result = {}
    for row in read_csv(path):
        lat, lng = point(row)
        stop_id, name = row["정류소아이디"].strip(), row["정류소명"].strip()
        if not stop_id or not name or stop_id in result:
            raise ValueError(f"Missing / duplicate stop: {stop_id}")
        result[stop_id] = {
            "id": stop_id, "name": name, "number": row["서비스아이디"].strip(),
            "direction": row["방면"].strip(), "lat": lat, "lng": lng,
        }
    if len(result) != 3526:
        raise ValueError("Expected 3,526 rows from the 2025-12-31 stop file")
    return result


def nearest_stops(stops):
    points = [(math.radians(s["lat"]), math.radians(s["lng"]), s["id"]) for s in stops.values()]

    @lru_cache(maxsize=None)
    def nearest(lat, lng):
        p, q = math.radians(lat), math.radians(lng)
        # Haversine is monotonic in distance; compute the inverse only for the top three.
        matches = heapq.nsmallest(3, (
            (math.sin((y-p)/2)**2 + math.cos(p)*math.cos(y)*math.sin((x-q)/2)**2, stop_id)
            for y, x, stop_id in points
        ))
        nearby = []
        for h, stop_id in matches:
            metres = 12742000 * math.asin(math.sqrt(h))
            nearby.append({"id": stop_id, "metres": round(metres), "within500m": metres <= 500})
        return nearby

    return nearest


def build(source, stop_path):
    folder = source / "창원시 자료"
    shapes = list(boundaries(source / "창원시경계"))
    registry = defaultdict(set)
    for row in read_csv(folder / "경상남도 창원시 경로당 현황_20260202.csv"):
        registry[normalized(row["도로명주소"])].add((row["구청명"].strip(), row["읍면동명"].strip()))

    stops = stop_index(stop_path)
    nearest = nearest_stops(stops)
    facilities = {}
    exclusions = Counter()
    for filename, name_key, category in FILES:
        for row in read_csv(folder / filename):
            if row.get("영업상태명", "영업") != "영업":
                continue
            kind = category or row["시설유형"].strip()
            name = " ".join(row[name_key].split())
            address = " ".join((row["소재지도로명주소"].strip() or row["소재지지번주소"]).split())
            lat, lng = point(row)
            x, y = project(lat, lng)
            zones = [(gu, dong) for gu, dong, bounds, edges in shapes if contains(x, y, bounds, edges)]
            if not name or len(zones) != 1 or zones[0][0] not in normalized(address):
                exclusions["구·좌표 불일치"] += 1
                continue
            if kind == "경로당":
                known = registry.get(normalized(address))
                if known and zones[0] not in known:
                    exclusions["경로당 명부·행정동 불일치"] += 1
                    continue
            key = "|".join((kind, normalized(name), normalized(address), str(lat), str(lng)))
            site_id = hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
            if site_id in facilities:
                exclusions["중복"] += 1
                continue
            district, dong = zones[0]
            facilities[site_id] = {
                "id": site_id, "district": district, "dong": dong, "name": name,
                "type": kind, "address": address, "lat": lat, "lng": lng,
                "date": row["데이터기준일자"].strip(), "stops": nearest(lat, lng),
            }

    sites = list(facilities.values())
    if len({(s["district"], s["dong"]) for s in sites}) != 55:
        raise ValueError("Expected all 55 administrative areas")
    used = sorted({stop["id"] for site in sites for stop in site["stops"]})
    print("표시", dict(Counter(s["type"] for s in sites)), "제외", dict(exclusions))
    print(f"연결 정류장 {len(used):,} / {len(stops):,}")
    return {"facilities": sites, "stops": [stops[key] for key in used]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("stops", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "public/changwon-facilities.json")
    args = parser.parse_args()
    data = build(args.source, args.stops)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                           encoding="utf-8", newline="\n")
