"""예비 길: 국토부 실거래가 공개시스템(rt.molit.go.kr)의 [CSV 다운] 버튼과 같은 요청으로
서울·인천·경기 최근 3개월 아파트 매매 자료를 받아 data/questions.json 에 합칩니다.
(사이트 규칙: 하루 다운로드 100회까지 → 우리는 하루 최대 3회만 씀)
"""
import datetime, http.cookiejar, json, os, sys, time, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from import_molit_csv import main as import_csv

BASE = "https://rt.molit.go.kr"
SIDOS = [("11000", "서울특별시"), ("28000", "인천광역시"), ("41000", "경기도")]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

def _download(form, data, name):
    jar = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    op.addheaders = [("User-Agent", UA), ("Referer", f"{BASE}/pt/xls/xls.do?mobileAt=")]
    op.open(f"{BASE}/pt/xls/xls.do?mobileAt=", timeout=60).read()
    chk = op.open(f"{BASE}/pt/xls/ptXlsDownDataCheck.do", data, timeout=60).read()
    print(f"[예비 길] {name} 자료 확인: {chk[:120].decode('utf-8', 'replace')}")
    return op.open(f"{BASE}/pt/xls/ptXlsCSVDown.do", data, timeout=300).read()

def run(force=False):
    force = force or os.environ.get("MOLIT_FORCE") == "1"
    try:
        if not force and json.load(open("data/questions.json", encoding="utf-8")).get("updated") == datetime.date.today().isoformat():
            print("[예비 길] 오늘 이미 갱신돼서 건너뜀"); return True
    except Exception:
        pass
    to = datetime.date.today()
    frm = (to.replace(day=1) - datetime.timedelta(days=62)).replace(day=1)  # 이번 달 포함 3개월
    ok = 0
    for code, name in SIDOS:
        form = {"srhThingNo": "A", "srhDelngSecd": "1", "srhAddrGbn": "1", "srhLfstsSecd": "1",
                "sidoNm": name, "sggNm": "전체", "emdNm": "전체", "loadNm": "전체", "areaNm": "전체", "hsmpNm": "전체",
                "mobileAt": "", "srhFromDt": frm.isoformat(), "srhToDt": to.isoformat(), "srhNewRonSecd": "",
                "srhSidoCd": code, "srhSggCd": "", "srhEmdCd": "", "srhRoadNm": "", "srhLoadCd": "", "srhHsmpCd": "",
                "srhArea": "", "srhFromAmount": "", "srhToAmount": "", "srhLrArea": ""}
        data = urllib.parse.urlencode(form).encode()
        body = None
        for attempt in range(3):  # 한 번 받으면 서버가 연결을 끊는 일이 있어 매번 새 접속으로 다시 시도
            try:
                body = _download(form, data, name)
                break
            except Exception as e:
                print(f"[예비 길] {name} {attempt + 1}번째 실패: {type(e).__name__} {str(e)[:150]}")
                time.sleep(20 * (attempt + 1))
        if body is None:
            continue
        if b'"NO"' not in body[:6000]:
            print(f"[예비 길] {name}: CSV가 아닌 응답 {len(body)}바이트: {body[:200]!r}"); continue
        path = f"/tmp/molit_{code}.csv"
        open(path, "wb").write(body)
        print(f"[예비 길] {name}: {len(body)//1024}KB 받음")
        import_csv(path, 3); ok += 1
        time.sleep(15)
    return ok > 0

if __name__ == "__main__":
    sys.exit(0 if run(force="--force" in sys.argv) else 1)
