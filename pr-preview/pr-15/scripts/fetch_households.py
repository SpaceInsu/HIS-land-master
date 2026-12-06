"""세대수 채우기: 공공데이터포털 '공동주택 단지 목록' + '공동주택 기본 정보' → data/households.json

1) 시군구별 단지 목록(AptListService3)에서 단지코드(kaptCode)·이름·법정동을 받고
2) 실거래 단지(이름+동)와 짝을 맞춘 뒤
3) 짝이 맞은 단지만 기본 정보(AptBasisInfoService)로 세대수를 받아 기억합니다.
   세대수는 거의 안 바뀌므로 한 번 받은 단지는 다시 묻지 않습니다(하루 호출 한도 아끼기).
4) data/study/*.json 과 data/questions.json 에 세대수를 붙입니다.

필요: DATA_GO_KR_KEY (실거래가와 같은 키). 두 API를 공공데이터포털에서 '활용 신청'해 둬야 합니다.
신청이 안 돼 있으면 시험 호출에서 알려 주고 조용히 끝납니다(다른 작업은 영향 없음).
"""
import xml.etree.ElementTree as ET
import difflib, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
JSON_TYPE = True

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_trades import REGIONS, KEY, UA  # 같은 시군구 목록·키 사용
import build_study

LIST_URLS = [  # 2026-11 시험: 지금 살아 있는 건 V4 (키 '활용 신청' 필요). 나머지는 폐기됨
    "https://apis.data.go.kr/1613000/AptListService4/getSigunguAptList4",
]
LIST_URL = LIST_URLS[0]
BASIS_URLS = [  # 승인된 버전을 찾을 때까지 차례로 시도
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusBassInfoV5",  # 2026-11 시험: 이것만 응답함
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV4/getAphusBassInfoV4",
]
MAX_BASIS = int(os.environ.get("HH_MAX_CALLS", "3000"))
DEADLINE = time.time() + 60 * float(os.environ.get("HH_MINUTES", "40"))  # 한 번 돌 때 최대 40분, 남은 건 다음 번에  # 한 번 돌 때 기본정보 최대 호출 수
PATH = "data/households.json"
LIMIT_HIT = False

def get(url, **params):
    q = urllib.parse.urlencode({"serviceKey": KEY, **({"_type": "json"} if JSON_TYPE else {}), **params})
    req = urllib.request.Request(f"{url}?{q}", headers={**UA, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                body = r.read()
            break
        except urllib.error.HTTPError as e:
            body = e.read()
            raise RuntimeError(f"HTTP {e.code}: " + body[:250].decode("utf-8", "replace").replace(KEY, "***").replace("\n", " "))
        except Exception as e:
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))
    text = body.decode("utf-8", "replace")
    try:
        return json.loads(text)
    except ValueError:
        pass
    try:  # XML 응답도 같은 모양으로 바꿔 줌
        root = ET.fromstring(body)
        code = root.findtext(".//resultCode")
        if code and code not in ("00", "000"):
            raise RuntimeError(f"결과코드 {code} {root.findtext('.//resultMsg')}")
        if root.find(".//returnReasonCode") is None and root.find(".//body") is not None:
            items = [{c.tag: c.text for c in it} for it in root.iter("item")]
            return {"response": {"body": {"items": items, "totalCount": root.findtext(".//totalCount") or len(items)}}}
    except ET.ParseError:
        pass
    if True:
        # 승인 안 됨 등은 XML로 옴
        reason = re.search(r"<returnAuthMsg>(.*?)</returnAuthMsg>|<resultMsg>(.*?)</resultMsg>", text)
        raise RuntimeError((reason.group(1) or reason.group(2)) if reason else text[:200].replace(KEY, "***"))

def items_of(j):
    body = (j.get("response") or {}).get("body") or j.get("body") or {}
    it = body.get("items")
    if isinstance(it, dict):
        it = it.get("item", [])
    if isinstance(it, dict):
        it = [it]
    if it is None and "item" in body:
        it = body["item"] if isinstance(body["item"], list) else [body["item"]]
    return it or [], int(body.get("totalCount") or 0), body

def norm(name):
    s = re.sub(r"\(.*?\)|아파트|apt|APT|\s", "", str(name))
    return s.lower()

def main():
    if not KEY:
        print("[세대수] 키 없음 → 건너뜀"); return
    try:
        cache = json.load(open(PATH, encoding="utf-8"))
    except Exception:
        cache = {"by_code": {}, "match": {}}
    by_code, match = cache.setdefault("by_code", {}), cache.setdefault("match", {})

    # 시험 호출 (강남구 목록 1쪽): 주소 후보 × JSON/XML 을 차례로
    global LIST_URL, JSON_TYPE
    items = None
    for u in LIST_URLS:
        for jt in (True, False):
            JSON_TYPE = jt
            try:
                items, total, _ = items_of(get(u, sigunguCode="11680", numOfRows=5, pageNo=1))
                if not items: raise RuntimeError("빈 응답")
                LIST_URL = u
                print(f"[세대수] 단지 목록 API 정상: {u.split('/')[4]} ({'JSON' if jt else 'XML'}) 강남구 {total}단지")
                break
            except Exception as e:
                print(f"[세대수] {'/'.join(u.split('/')[4:])} {'JSON' if jt else 'XML'} 안 됨: {str(e)[:220]}")
                items = None
        if items: break
    if not items:
        print("         공공데이터포털에서 '국토교통부_공동주택 단지 목록제공 서비스' 활용 신청이 필요할 수 있어요.")
        for u in BASIS_URLS:  # 진단용: 기본 정보 API는 되는지
            for jt in (True,):
                JSON_TYPE = jt
                try:
                    _, _, body = items_of(get(u, kaptCode="A10027875")); print(f"[세대수] (진단) {u.split('/')[4]} {'JSON' if jt else 'XML'} 응답 있음: {str(body)[:150]}")
                except Exception as e:
                    print(f"[세대수] (진단) {u.split('/')[4]} {'JSON' if jt else 'XML'} 안 됨: {str(e)[:200]}")
        return
    basis_url = None
    for u in BASIS_URLS:
        try:
            _, _, body = items_of(get(u, kaptCode=items[0]["kaptCode"]))
            basis_url = u; print(f"[세대수] 기본 정보 API 정상: {u.split('/')[4]}"); break
        except Exception as e:
            print(f"[세대수] {u.split('/')[4]} 안 됨: {str(e)[:120]}")
    if not basis_url:
        print("         공공데이터포털에서 '국토교통부_공동주택 기본 정보제공 서비스' 활용 신청이 필요할 수 있어요."); return

    # 실거래 단지 목록 (공부하기 자료)
    try:
        idx = json.load(open("data/study/index.json", encoding="utf-8"))
    except Exception:
        print("[세대수] data/study 가 없어 건너뜀"); return
    code_of = {(sido, sgg): code for code, sido, sgg in REGIONS}
    calls = 0
    # 게임에 나오는 단지(questions.json)부터 먼저 받고, 남은 호출로 공부하기 단지 전체를 채움 (하루 한도가 있어서)
    try:
        GAME = {f"{q['sido']}|{q['sgg']}|{q['dong']}|{q['name']}" for q in json.load(open("data/questions.json", encoding="utf-8"))["items"]}
    except Exception:
        GAME = set()
    for reg, first in [(r, True) for r in idx["regions"]] + [(r, False) for r in idx["regions"]]:
        sido, sgg = reg["sido"], reg["sgg"]
        code = code_of.get((sido, sgg))
        path = os.path.join("data/study", reg["file"])
        study = json.load(open(path, encoding="utf-8"))
        todo = [c for c in study["c"] if f"{sido}|{sgg}|{c['d']}|{c['n']}" not in match]
        if todo and code:
            # 그 시군구의 공동주택 목록
            kapts, page = [], 1
            try:
                while True:
                    its, total, _ = items_of(get(LIST_URL, sigunguCode=code, numOfRows=1000, pageNo=page))
                    kapts += its
                    if page * 1000 >= total or not its: break
                    page += 1
            except Exception as e:
                print(f"[세대수] {sido} {sgg} 목록 실패: {str(e)[:100]}")
            for c in todo:
                dong_last = c["d"].split()[-1] if c["d"] else ""
                cands = [k for k in kapts if dong_last and dong_last in " ".join(str(k.get(f, "")) for f in ("as3", "as4"))] or kapts
                n = norm(c["n"])
                best, score = None, 0
                for k in cands:
                    kn = norm(k.get("kaptName", ""))
                    if not kn: continue
                    s = 1.0 if (n == kn) else 0.9 if (n in kn or kn in n) and min(len(n), len(kn)) >= 2 else difflib.SequenceMatcher(None, n, kn).ratio()
                    if cands is kapts: s -= 0.1  # 같은 동에서 못 찾았으면 감점
                    if s > score: best, score = k, s
                match[f"{sido}|{sgg}|{c['d']}|{c['n']}"] = best["kaptCode"] if best and score >= 0.72 else ""
        # 세대수 받기 (아직 모르는 단지코드만) — 8곳에 동시에 물어봐서 빠르게, 시간 한도 넘으면 멈춤
        need = []
        for c in study["c"]:
            key = f"{sido}|{sgg}|{c['d']}|{c['n']}"
            if first and key not in GAME: continue
            kc = match.get(key)
            if kc and (kc not in by_code or "top" not in by_code[kc]) and kc not in need:
                need.append(kc)
        need = need[:max(0, MAX_BASIS - calls)] if time.time() < DEADLINE and not LIMIT_HIT else []
        def basis(kc):
            if LIMIT_HIT: return kc, "하루 한도 도달 → 건너뜀"
            try:
                its, _, body = items_of(get(basis_url, kaptCode=kc))
                it = its[0] if its else body.get("item") or {}
                return kc, {"h": int(it.get("kaptdaCnt") or 0) or None, "dong": int(it.get("kaptDongCnt") or 0) or None,
                            "use": str(it.get("kaptUsedate") or "")[:8] or None, "name": it.get("kaptName"),
                            "top": int(it.get("kaptTopFloor") or it.get("ktownFlrNo") or 0) or None}  # 최고 층수
            except Exception as e:
                if "HTTP 429" in str(e): globals()["LIMIT_HIT"] = True   # 하루 호출 한도 → 오늘은 그만
                return kc, str(e)[:80]
        with ThreadPoolExecutor(8) as ex:
            for kc, res in ex.map(basis, need):
                calls += 1
                if isinstance(res, dict): by_code[kc] = res
                elif not LIMIT_HIT or "429" in res: print(f"[세대수] {kc} 실패: {res}")
        for c in study["c"]:
            kc = match.get(f"{sido}|{sgg}|{c['d']}|{c['n']}")
            info = by_code.get(kc) if kc else None
            if info and info.get("h"):
                c["h"] = info["h"]
                if info.get("dong"): c["dc"] = info["dong"]
                if info.get("top"): c["tf"] = info["top"]
        json.dump(study, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
        json.dump(cache, open(PATH, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))  # 중간 저장
        if need: print(f"[세대수] {'게임' if first else '전체'} {sido} {sgg}: 이번 {len(need)}곳 조회 · 누적 호출 {calls}", flush=True)
    json.dump(cache, open(PATH, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    build_study.apply_questions()
    got = sum(1 for v in match.values() if v and by_code.get(v, {}).get("h"))
    print(f"[세대수] 이번 호출 {calls}회 · 세대수 아는 단지 {got} / 짝 시도 {len(match)}")

if __name__ == "__main__":
    main()
