"""Combine same-month Changwon resident totals and KOSIS age bands."""
import argparse
import calendar
import csv
import hashlib
import json
from collections import Counter
from datetime import date
from pathlib import Path


DISTRICTS = {
    "의창구": "48121", "성산구": "48123", "마산합포구": "48125",
    "마산회원구": "48127", "진해구": "48129",
}


def residents(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            district = row["sggNm"].removeprefix("창원시 ")
            if row["ctpvNm"] != "경상남도" or district not in DISTRICTS:
                raise ValueError("창원시 5개 구의 자료만 선택하세요.")
            total = int(row["totNmprCnt"])
            if total != int(row["maleNmprCnt"]) + int(row["femlNmprCnt"]) or total < 0:
                raise ValueError(f"{district} 성별 합계가 맞지 않습니다.")
            yield row, district, total


def senior_counts(path, month):
    counts = {}
    with path.open(encoding="cp949", newline="") as source:
        rows = csv.reader(source)
        dates, labels = next(rows), next(rows)
        columns = [i for i, label in enumerate(dates) if label == month]
        bands = [f"{n} - {n + 4}세" for n in range(65, 100, 5)] + ["100+"]
        if [labels[i] for i in columns] != bands:
            raise ValueError(f"KOSIS {month} 65세 이상 8개 연령 구간을 확인하세요.")
        district = ""
        for row in rows:
            name, item = row[0].strip(), row[1].strip()
            if item != "총인구수 (명)" or name == "경상남도":
                continue
            if name in DISTRICTS:
                district = name
            key = (district, "" if name in DISTRICTS or name == "창원시" else name)
            if key in counts:
                raise ValueError(f"KOSIS 중복 지역 {key}")
            counts[key] = sum(int(row[i]) for i in columns)
    return counts


def source(path, name, url):
    return {"name": name, "url": url, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def build(towns, roads, ages):
    dates = set()
    totals, by_road = Counter(), Counter()
    codes = {}
    for row, district, count in residents(towns):
        dates.add(row["statsYm"])
        key = district, row["dongNm"]
        code = row["admmCd"]
        if not code.startswith(DISTRICTS[district]) or codes.get(key, code) != code:
            raise ValueError(f"행정동 코드 불일치 {key}")
        codes[key] = code
        totals[key] += count
    for row, district, count in residents(roads):
        dates.add(row["statsYm"])
        by_road[district] += count
    if len(dates) != 1 or len(codes) != 55 or len(set(codes.values())) != len(codes):
        raise ValueError("동일 기준월의 55개 읍면동 자료가 필요합니다.")
    period = dates.pop()
    year, month = int(period[:4]), int(period[4:])
    as_of = date(year, month, calendar.monthrange(year, month)[1])
    seniors = senior_counts(ages, as_of.strftime("%Y.%m"))
    districts = []
    for district, prefix in DISTRICTS.items():
        dongs = []
        for key in sorted(codes, key=codes.get):
            if key[0] != district:
                continue
            older = seniors.pop(key)
            if totals[key] <= 0 or not 0 <= older <= totals[key]:
                raise ValueError(f"인구 범위 오류 {key}")
            dongs.append({"name": key[1], "code": codes[key], "total": totals[key], "older": older})
        total = sum(dong["total"] for dong in dongs)
        older = sum(dong["older"] for dong in dongs)
        if total != by_road[district] or older != seniors.pop((district, "")):
            raise ValueError(f"{district}의 읍면동 합계와 구 집계가 다릅니다.")
        districts.append({"name": district, "code": prefix, "total": total, "older": older, "dongs": dongs})
    city_older = sum(district["older"] for district in districts)
    if seniors != {("", ""): city_older}:
        raise ValueError("창원시 고령인구 합계와 KOSIS 원본이 다릅니다.")
    return {
        "date": as_of.isoformat(), "total": sum(totals.values()), "older": city_older,
        "sources": [
            source(towns, "행정안전부 주민등록 인구수(행정동 통반 단위)",
                   "https://www.data.go.kr/data/15108074/openapi.do"),
            source(ages, "KOSIS 읍면동별 5세별 주민등록인구",
                   "https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1B04005N&conn_path=I3"),
            source(roads, "행정안전부 도로명별 주민등록 인구 및 세대현황",
                   "https://www.data.go.kr/data/15108092/openapi.do"),
        ],
        "districts": districts,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("towns", type=Path, help="행정안전부 법정동별(행정동 통반단위) 성·연령별 주민등록 인구수 CSV")
    parser.add_argument("roads", type=Path, help="행정안전부 도로명별 주민등록 인구 및 세대현황 CSV")
    parser.add_argument("ages", type=Path, help="KOSIS DT_1B04005N, 65세 이상 5세별 주민등록인구 CSV")
    args = parser.parse_args()
    data = build(args.towns, args.roads, args.ages)
    output = Path(__file__).resolve().parents[1] / "src/city-population.json"
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
