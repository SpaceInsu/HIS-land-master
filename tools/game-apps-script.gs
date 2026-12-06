/**
 * 집값 관상가 — 구글 시트 연결 (의견 + 점수판) 한 파일
 * 붙이는 곳: 의견 시트 → 확장 프로그램 → Apps Script (예전 의견 코드가 있으면 전부 지우고 이것만 붙임)
 * 배포: 배포 → 새 배포 → 유형 '웹 앱' → 실행 사용자 '나' → 액세스 '모든 사용자' → 배포
 *  → 나온 주소(…/exec)를 알려 주면 게임의 feedback.js / scoreboard.js 에 넣습니다.
 * 처음 한 번: 위쪽 함수 목록에서 setup 을 골라 ▶실행 (점수·순위표 탭이 생김)
 */
const FEEDBACK_SHEETS = ['의견', '시트1'];   // 탭 이름이 '의견'이든 '시트1'이든 찾음 (2026-12-05 사용자가 '의견'으로 바꿈)
const SCORE_SHEET = '점수';
const BOARD_SHEET = '순위표';
const DUEL_SHEET = '대결';         // 2인 대결 문제 보관 (짧은 대결 코드 → 문제 5개). 처음 쓸 때 자동으로 생김
const MAX_SCORE = 50000;           // 예전 10라운드 기록도 받도록 여유 (지금은 5라운드 × 5,000점)

function setup() {
  const ss = SpreadsheetApp.getActive();
  let sc = ss.getSheetByName(SCORE_SHEET);
  if (!sc) {
    sc = ss.insertSheet(SCORE_SHEET);
    sc.appendRow(['받은 시각', '닉네임', '점수', '라운드', '출제 지역', '라운드별 점수', '기기']);
    sc.setFrozenRows(1);
  }
  let bd = ss.getSheetByName(BOARD_SHEET);
  if (!bd) bd = ss.insertSheet(BOARD_SHEET);
  bd.clear();
  bd.getRange('A1').setValue('전체 순위 (닉네임별 최고 점수)');
  bd.getRange('A2').setFormula(`=QUERY(${SCORE_SHEET}!A:C,"select B, max(C), count(C) where C is not null group by B order by max(C) desc limit 50 label B '닉네임', max(C) '최고 점수', count(C) '플레이 횟수'",1)`);
  bd.getRange('E1').setValue('최근 7일 순위');
  bd.getRange('E2').setFormula(`=QUERY(${SCORE_SHEET}!A:C,"select B, max(C) where A >= datetime '"&TEXT(NOW()-7,"yyyy-mm-dd HH:mm:ss")&"' group by B order by max(C) desc limit 20 label B '닉네임', max(C) '최고 점수'",1)`);
  bd.getRange('H1').setValue('요약');
  bd.getRange('H2:I4').setValues([['총 플레이', ''], ['참가자 수', ''], ['평균 점수', '']]);
  bd.getRange('I2').setFormula(`=COUNT(${SCORE_SHEET}!C:C)`);
  bd.getRange('I3').setFormula(`=IFERROR(ROWS(UNIQUE(FILTER(${SCORE_SHEET}!B2:B, ${SCORE_SHEET}!B2:B<>""))),0)`);
  bd.getRange('I4').setFormula(`=IFERROR(ROUND(AVERAGE(${SCORE_SHEET}!C2:C)),0)`);
}

function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (d.type === 'duel') return saveDuel(d);
    return d.type === 'score' ? saveScore(d) : saveFeedback(d);
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

// 순위 읽기: …/exec?action=top
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'duel') return loadDuel(p.code);
  if (p.action !== 'top') return out({ ok: true, hello: '집값 관상가' });
  const sh = SpreadsheetApp.getActive().getSheetByName(SCORE_SHEET);
  const rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues() : [];
  const weekAgo = Date.now() - 7 * 864e5;
  const best = (list) => {
    const m = {};
    list.forEach(([t, n, s]) => { if (n && (!(n in m) || s > m[n].score)) m[n] = { name: n, score: s, at: t }; });
    return Object.values(m).sort((a, b) => b.score - a.score);
  };
  const all = best(rows), week = best(rows.filter(r => new Date(r[0]).getTime() >= weekAgo));
  const me = p.name ? all.findIndex(x => x.name === p.name) + 1 : 0;
  return out({ ok: true, plays: rows.length, players: all.length, all: all.slice(0, 20), week: week.slice(0, 10), myRank: me || null });
}

function saveScore(d) {
  const name = clean(d.name, 12);
  const score = Math.round(Number(d.score));
  const rounds = (d.rounds || []).map(Number);
  if (name.length < 2) return out({ ok: false, error: 'name' });
  if (!(score >= 0 && score <= MAX_SCORE)) return out({ ok: false, error: 'score' });
  if (rounds.length && rounds.reduce((a, b) => a + b, 0) !== score) return out({ ok: false, error: 'sum' });
  if (!tooFast('sc_', d, 20)) return out({ ok: false, error: 'too-fast' });
  const sh = SpreadsheetApp.getActive().getSheetByName(SCORE_SHEET) || (setup(), SpreadsheetApp.getActive().getSheetByName(SCORE_SHEET));
  sh.appendRow([new Date(), name, score, rounds.length, clean(d.regions, 20), rounds.join(' / '), clean(d.device, 20)]);
  return out({ ok: true });
}

// 2인 대결: 게임이 만든 짧은 코드(6자)와 문제 묶음(뒤섞인 글자)을 한 줄로 보관
function saveDuel(d) {
  const code = String(d.code || '').toUpperCase();
  const pool = String(d.pool || '');
  if (!/^[A-Z2-9]{6}$/.test(code) || !pool || pool.length > 20000 || /^[=+\-@]/.test(pool)) return out({ ok: false, error: 'bad' });
  if (!tooFast('du_', d, 5)) return out({ ok: false, error: 'too-fast' });
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(DUEL_SHEET);
  if (!sh) { sh = ss.insertSheet(DUEL_SHEET); sh.appendRow(['만든 시각', '대결 코드', '문제(뒤섞인 글자)']); sh.setFrozenRows(1); }
  if (sh.getLastRow() > 1 && sh.getRange(2, 2, sh.getLastRow() - 1, 1).createTextFinder(code).matchEntireCell(true).findNext()) return out({ ok: false, error: 'dup' });
  sh.appendRow([new Date(), code, pool]);
  return out({ ok: true });
}
function loadDuel(code) {
  code = String(code || '').toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) return out({ ok: false, error: 'bad' });
  const sh = SpreadsheetApp.getActive().getSheetByName(DUEL_SHEET);
  const hit = sh && sh.getLastRow() > 1 && sh.getRange(2, 2, sh.getLastRow() - 1, 1).createTextFinder(code).matchEntireCell(true).findNext();
  if (!hit) return out({ ok: false, error: 'none' });
  return out({ ok: true, code: code, pool: String(sh.getRange(hit.getRow(), 3).getValue()) });
}

function saveFeedback(d) {
  const body = clean(d.body, 2000);
  if (!body) return out({ ok: false, error: 'empty' });
  if (!tooFast('fb_', d, 10)) return out({ ok: false, error: 'too-fast' });
  const ss = SpreadsheetApp.getActive();
  const sh = FEEDBACK_SHEETS.map(n => ss.getSheetByName(n)).find(Boolean) || ss.getSheets()[0];
  sh.appendRow([new Date(), body, clean(d.page, 100), clean(d.item, 200), clean(d.viewport, 20), clean(d.ua, 200), '']);
  return out({ ok: true });
}

// 같은 기기에서 너무 자주 보내면 막기
function tooFast(prefix, d, sec) {
  const cache = CacheService.getScriptCache();
  const key = prefix + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(d.ua || '') + String(d.viewport || '') + String(d.device || '')));
  if (cache.get(key)) return false;
  cache.put(key, '1', sec);
  return true;
}
// 셀이 수식으로 실행되지 않게 맨 앞 = + - @ 를 글자로 바꿈
function clean(v, n) {
  let s = String(v == null ? '' : v).trim().slice(0, n);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
