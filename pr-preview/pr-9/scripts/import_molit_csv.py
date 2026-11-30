"""국토부 실거래가 공개시스템(rt.molit.go.kr) 엑셀(CSV) → data/questions.json 에 합치기

API(공공데이터포털)가 멈췄을 때 쓰는 예비 길입니다.
사용: python scripts/import_molit_csv.py 받은파일.csv [개월수=3]
- 파일에 들어 있는 시도(예: 경기)의 문제만 새것으로 바꾸고, 다른 시도 문제는 그대로 둡니다.
- 해제(취소)된 거래 제외, 1억~50억만, 단지·면적별 가장 최근 거래, 시군구당 단지 12곳.
"""
import csv, json, os, random, sys, datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_study

SIDO = {"서울특별시": "서울", "경기도": "경기", "인천광역시": "인천"}
PER_REGION = 12

def main(path, months=3):
    raw = open(path, "rb").read()
    text = raw.decode("cp949", errors="replace") if not raw.startswith(b"\xef\xbb\xbf") else raw.decode("utf-8-sig")
    rows = list(csv.reader(text.splitlines()))
    i = next(k for k, x in enumerate(rows) if x and x[0] == "NO")
    col = {n: j for j, n in enumerate(rows[i])}
    data = rows[i + 1:]
    all_yms = sorted({x[col["계약년월"]] for x in data if len(x) > 10}, reverse=True)
    yms = all_yms[:months]
    study_yms = all_yms[:max(months, build_study.STUDY_MONTHS)]
    best, sidos, study = {}, set(), {}
    for x in data:
        if len(x) < len(col) or x[col["계약년월"]] not in study_yms:
            continue
        if x[col["해제사유발생일"]].strip() not in ("", "-"):
            continue
        parts = x[col["시군구"]].split()
        if not parts or parts[0] not in SIDO:
            continue
        sido = SIDO[parts[0]]
        # 시 + 구 (예: 수원시 팔달구) 또는 시/군 하나
        if len(parts) > 2 and parts[1].endswith("시") and parts[2].endswith("구"):
            sgg, dong = f"{parts[1]} {parts[2]}", " ".join(parts[3:])
        else:
            sgg, dong = parts[1], " ".join(parts[2:])
        try:
            price = int(x[col["거래금액(만원)"]].replace(",", "").strip())
            area = float(x[col["전용면적(㎡)"]])
        except ValueError:
            continue
        name = x[col["단지명"]].strip()
        if not name:
            continue
        ym, day = x[col["계약년월"]], x[col["계약일"]].strip()
        date = f"{ym[:4]}-{ym[4:]}-{int(day or 1):02d}"
        jibun = x[col["번지"]].strip()
        try:
            floor = int(x[col["층"]]) or None
        except ValueError:
            floor = None
        try:
            built = int(x[col["건축년도"]]) or None
        except ValueError:
            built = None
        # 공부하기 지도: 가격과 상관없이 모든 거래
        study.setdefault(sido, []).append({"name": name, "sgg": sgg, "dong": dong, "jibun": jibun, "built": built,
                                           "area": area, "price": price, "date": date, "floor": floor})
        if ym not in yms or not (10000 <= price <= 500000):
            continue
        sidos.add(sido)
        rec = {"name": name, "sido": sido, "sgg": sgg, "dong": dong, "jibun": jibun,
               "region": f"{sido} {sgg} {dong}".strip(), "area": round(area, 2), "floor": floor,
               "built": built, "ym": date[:7], "date": date, "price": price,
               "address": f"{sido} {sgg} {dong} {jibun}".strip(), "src": "rt.molit.go.kr"}
        key = (sgg, name, dong, round(area))
        if key not in best or rec["date"] > best[key]["date"]:
            best[key] = rec
    by_region = {}
    for r in best.values():
        by_region.setdefault((r["sido"], r["sgg"]), []).append(r)
    new = []
    for (sido, sgg), recs in sorted(by_region.items()):
        random.shuffle(recs)
        picked, names = [], set()
        for r in recs:
            if r["name"] in names: continue
            names.add(r["name"]); picked.append(r)
            if len(picked) >= PER_REGION: break
        new += picked
        print(f"{sido} {sgg}: 단지·면적 {len(recs)}건 → {len(picked)}문제")
    try:
        old = json.load(open("data/questions.json", encoding="utf-8"))
    except Exception:
        old = {"items": []}
    keep = [it for it in old.get("items", []) if it.get("sido") not in sidos]
    items = keep + new
    out = {"source": "국토교통부 아파트 매매 실거래가", "updated": datetime.date.today().isoformat(),
           "months": sorted(set(old.get("months", [])) | set(yms), reverse=True)[:6],
           "regions": len({(it["sido"], it["sgg"]) for it in items}), "items": items}
    json.dump(out, open("data/questions.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for sido, recs in study.items():
        build_study.write(sido, recs, study_yms)
    print(f"저장: {', '.join(sorted(sidos))} {len(new)}문제 새로 넣음 (다른 지역 {len(keep)}문제 유지) → 총 {len(items)}문제")

if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 3)
