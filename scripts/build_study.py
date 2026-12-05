"""공부하기 지도용 자료 만들기 → data/study/

게임 문제집(questions.json)은 시군구당 12문제만 뽑지만, 공부하기 지도는
'최근 N개월 동안 팔린 모든 단지'가 필요해서 따로 저장합니다.
휴대폰에서도 가볍게 열리도록 시군구마다 파일을 나눕니다.

- data/study/index.json : 시군구 목록 {"updated", "regions":[{"sido","sgg","file","complexes","trades","months"}]}
- data/study/<시도>/<시군구>.json (짧은 이름으로 용량 절약):
  {"sido","sgg","updated","months":[...],
   "c":[{"n":단지명,"d":법정동,"j":지번,"b":준공년도,"t":[[전용면적,가격(만원),"2026-10-20",층], ...]}]}
  t는 최근 거래가 앞. 좌표는 화면에서 카카오 주소검색으로 찾습니다(게임과 같은 방식).
"""
import datetime, json, os

STUDY_MONTHS = int(os.environ.get("STUDY_MONTHS", "6"))
OUT = "data/study"

def households():
    """data/households.json (fetch_households.py가 채움) → {"시도|시군구|동|단지명": {"h": 세대수, "dong": 동수}}"""
    try:
        cache = json.load(open("data/households.json", encoding="utf-8"))
    except Exception:
        return {}
    by_code = cache.get("by_code", {})
    return {k: by_code[v] for k, v in cache.get("match", {}).items() if v and by_code.get(v, {}).get("h")}

def apply_questions():
    """게임 문제집(questions.json)에 세대수 붙이기"""
    hh = households()
    try:
        q = json.load(open("data/questions.json", encoding="utf-8"))
    except Exception:
        return
    for it in q.get("items", []):
        info = hh.get(f"{it.get('sido')}|{it.get('sgg')}|{it.get('dong')}|{it.get('name')}")
        if info:
            it["households"] = info["h"]
            if info.get("top"):
                it["topFloor"] = info["top"]
    with open("data/questions.json", "w", encoding="utf-8") as f:
        json.dump(q, f, ensure_ascii=False, separators=(",", ":"))

def fname(sgg):
    return sgg.replace(" ", "_") + ".json"

def write(sido, recs, months):
    """한 시도의 거래 전체로 파일을 새로 씀.
    recs: {"name","sgg","dong","jibun","built","area","price","date","floor"} 목록 (해제 거래는 미리 빼고 넘김)"""
    today = datetime.date.today().isoformat()
    by_sgg = {}
    for r in recs:
        if not r.get("name") or not r.get("sgg"):
            continue
        groups = by_sgg.setdefault(r["sgg"], {})
        key = (r["dong"], r.get("jibun") or "", r["name"])
        g = groups.setdefault(key, {"n": r["name"], "d": r["dong"], "j": r.get("jibun") or "", "b": None, "t": []})
        if r.get("built") and not g["b"]:
            g["b"] = r["built"]
        g["t"].append([round(r["area"], 2), r["price"], r["date"], r.get("floor") or 0])
    os.makedirs(os.path.join(OUT, sido), exist_ok=True)
    hh = households()
    entries = []
    for sgg, groups in sorted(by_sgg.items()):
        cs = []
        for g in groups.values():
            g["t"].sort(key=lambda x: x[2], reverse=True)
            if not g["b"]:
                g.pop("b")
            info = hh.get(f"{sido}|{sgg}|{g['d']}|{g['n']}")
            if info:
                g["h"] = info["h"]
                if info.get("dong"):
                    g["dc"] = info["dong"]
                if info.get("top"):
                    g["tf"] = info["top"]
            cs.append(g)
        cs.sort(key=lambda g: (g["d"], g["n"]))
        trades = sum(len(g["t"]) for g in cs)
        data = {"sido": sido, "sgg": sgg, "updated": today, "months": sorted(set(months), reverse=True), "c": cs}
        with open(os.path.join(OUT, sido, fname(sgg)), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        entries.append({"sido": sido, "sgg": sgg, "file": f"{sido}/{fname(sgg)}", "complexes": len(cs), "trades": trades})
    # 목록 파일: 이번 시도 것만 바꾸고 다른 시도는 그대로
    idx_path = os.path.join(OUT, "index.json")
    try:
        idx = json.load(open(idx_path, encoding="utf-8"))
    except Exception:
        idx = {"regions": []}
    regions = [e for e in idx.get("regions", []) if e.get("sido") != sido] + entries
    order = {"서울": 0, "인천": 1, "경기": 2}
    regions.sort(key=lambda e: (order.get(e["sido"], 9), e["sgg"]))
    sidos = dict(idx.get("sidos", {}))
    sidos[sido] = {"updated": today, "months": sorted(set(months), reverse=True)}
    with open(idx_path, "w", encoding="utf-8") as f:
        json.dump({"updated": today, "sidos": sidos, "regions": regions}, f, ensure_ascii=False, indent=0)
    print(f"[공부하기] {sido}: 시군구 {len(entries)}곳, 단지 {sum(e['complexes'] for e in entries)}곳, 거래 {sum(e['trades'] for e in entries)}건")
