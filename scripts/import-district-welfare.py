"""Build the Changwon household and leisure-facility snapshot from three KOSIS CSVs."""
import argparse
import csv
import hashlib
import json
from pathlib import Path


AREAS = ("창원시", "의창구", "성산구", "마산합포구", "마산회원구", "진해구")
AGES = ("65~69세", "70~74세", "75~79세", "80~84세", "85세이상")


def load(path):
    with path.open(encoding="cp949", newline="") as file:
        return list(csv.reader(file))


def counts(rows, *key):
    matches = [row[len(key):] for row in rows if row[:len(key)] == list(key)]
    if len(matches) != 1:
        raise ValueError(f"{key} 행이 누락되었거나 중복되었습니다.")
    return matches[0]


def build(singles_path, households_path, leisure_path):
    years, labels, *singles = load(singles_path)
    household_years, household_labels, *households = load(households_path)
    leisure_years, *leisure = load(leisure_path)
    year = years[3]
    if labels[3] != "1인가구" or household_labels[1:] != ["일반가구_계", "가구원 모두 65세이상"]:
        raise ValueError("1인가구와 고령자 가구 통계의 항목을 확인하세요.")
    if not year.isdigit() or set(household_years[1:]) != {year}:
        raise ValueError("가구 통계의 기준연도가 서로 다릅니다.")
    last_year = max(map(int, leisure_years[3:]))
    index = leisure_years[3:].index(str(last_year))
    rows = {}
    for area in AREAS:
        # '계' already includes both sexes. The 60–64 age band is outside the indicator.
        bands = [int(counts(singles, area, "계", age)[0]) for age in AGES]
        total, all_older = map(int, counts(households, area))
        if total <= 0 or not 0 <= sum(bands) <= all_older <= total or min(bands) < 0:
            raise ValueError(f"{area} 가구 수 범위를 확인하세요.")
        location = "합계" if area == "창원시" else area

        def facilities(kind, column="소계"):
            return int(counts(leisure, location, kind, column)[index])

        centers = facilities("노인복지관", "시설수 (개)")
        halls = facilities("경로당 (개)")
        classes = facilities("노인교실 (개)")
        if centers + halls + classes != facilities("합계 (개)"):
            raise ValueError(f"{area} 시설 유형별 합계와 공표값이 다릅니다.")
        rows[area] = {
            "single65": sum(bands), "single75": sum(bands[2:]),
            "allOlder": all_older, "households": total,
            "centers": centers, "halls": halls, "classes": classes,
        }
    for key, value in rows["창원시"].items():
        if sum(rows[area][key] for area in AREAS[1:]) != value:
            raise ValueError(f"{key}의 5개 구 합계와 창원시 공표값이 다릅니다.")
    return {
        "householdYear": int(year), "facilityYear": last_year,
        "sha256": {
            path.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in (singles_path, households_path, leisure_path)
        },
        "rows": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("singles", type=Path, help="성, 연령 및 거처의 종류별 1인가구 CSV")
    parser.add_argument("households", type=Path, help="고령자(65세이상) 가구(일반가구) CSV")
    parser.add_argument("leisure", type=Path, help="창원시 노인여가복지시설 CSV")
    args = parser.parse_args()
    data = build(args.singles, args.households, args.leisure)
    output = Path(__file__).resolve().parents[1] / "src/district-welfare.json"
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
