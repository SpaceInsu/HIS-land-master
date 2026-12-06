// ===== 공부하기: 실거래 단지를 지도에 놓고, 같은 평수끼리 가격을 색으로 칠하기 =====
// 자료: data/study/index.json (시군구 목록) + data/study/<시도>/<시군구>.json (그 지역 모든 거래)
// 위치: 카카오 주소검색으로 찾고, 한 번 찾은 좌표는 이 기기에 기억(다음엔 바로 뜸)
{
const KAKAO_JS_KEY = 'c7a52d3a99f13330a901185af887216d';
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PY = 3.3058; // 1평 = 3.3058㎡

// 평수 구간 (전용면적 기준). 괄호 안은 흔히 부르는 공급면적 평형
const BANDS = [
  { id: 'b40', label: '~40㎡', sub: '원룸·소형', min: 0, max: 40 },
  { id: 'b50', label: '40㎡대', sub: '18평형 안팎', min: 40, max: 50 },
  { id: 'b59', label: '59㎡', sub: '24평형', min: 50, max: 65 },
  { id: 'b74', label: '74㎡', sub: '29평형', min: 65, max: 76 },
  { id: 'b84', label: '84㎡', sub: '34평형', min: 76, max: 95 },
  { id: 'b110', label: '100~124㎡', sub: '40평형대', min: 95, max: 125 },
  { id: 'b135', label: '125㎡ 이상', sub: '대형', min: 125, max: 1e9 },
  { id: 'all', label: '전체', sub: '평당가로', min: 0, max: 1e9, perPy: true },
];
// 색: 빨강 한 가지로 연한 분홍 → 새빨강 (진할수록 비쌈). 가장 비싼 곳은 갈색이 아니라 선명한 빨강
// (사용자 요청 2026-12-05: 무지개는 정신없음, 한 색의 채도로, 가장 비싼 곳은 확실히 빨갛게). 단계 간 밝기 차 검사 통과
const COLORS = ['#fcd9d1', '#f7ad9d', '#f07e68', '#e6513a', '#da2614', '#b80000'];
// 색은 구간으로 끊지 않고 가격에 따라 연속으로 (사용자 요청 2026-12-06: 16억과 25억이 같은 색이면 안 됨)
// t(0~1) → 위 6색 사이를 부드럽게 섞음. t가 0.5 이상이면 흰 글씨
const hex2rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
const RGB = COLORS.map(hex2rgb);
function colorAt(t) {
  t = Math.max(0, Math.min(1, t)) * (RGB.length - 1);
  const k = Math.min(RGB.length - 2, Math.floor(t)), f = t - k;
  return '#' + RGB[k].map((c, j) => Math.round(c + (RGB[k + 1][j] - c) * f).toString(16).padStart(2, '0')).join('');
}
const gradCss = dir => `linear-gradient(${dir}, ${COLORS.join(', ')})`;
const FIXED = { price: [30000, 50000, 70000, 100000, 150000], perPy: [1500, 2500, 4000, 6000, 9000] };

// picks: 고른 시군구들 ["서울|강남구", "경기|성남시 분당구", ...] (여러 시도에 걸쳐도 됨)
const S = { index: null, sido: '서울', picks: [], band: 'b84', scale: 'rank', showEmpty: true,
  data: null, list: [], breaks: [], selected: null, token: 0 };
try {
  const saved = JSON.parse(localStorage.getItem('studyPrefs') || '{}');
  if (!Array.isArray(saved.picks) && saved.sgg) saved.picks = [`${saved.sido}|${saved.sgg}`]; // 예전 한 곳 선택 기억 옮기기
  delete saved.sgg;
  Object.assign(S, saved, { data: null, list: [], selected: null, token: 0 });
} catch (e) {}
const savePrefs = () => { try { localStorage.setItem('studyPrefs', JSON.stringify({ sido: S.sido, picks: S.picks, band: S.band, scale: S.scale, showEmpty: S.showEmpty })); } catch (e) {} };
const pickName = k => k.split('|')[1];
// 제목용 이름: 1곳이면 그 이름, 여러 곳이면 "강남구 외 2곳"
const areaLabel = () => S.picks.length <= 1 ? (S.picks[0] ? pickName(S.picks[0]) : '') : `${pickName(S.picks[0])} 외 ${S.picks.length - 1}곳`;

// ---------- 숫자 모양 ----------
function won(man) {
  const eok = Math.floor(man / 10000), rest = Math.round(man % 10000);
  if (eok && rest) return `${eok}억 ${rest.toLocaleString()}만`;
  if (eok) return `${eok}억`;
  return `${rest.toLocaleString()}만`;
}
const shortWon = man => man >= 10000 ? `${(man / 10000).toFixed(man >= 100000 ? 0 : 1).replace(/\.0$/, '')}억` : `${Math.round(man / 100) * 100 >= 1000 ? (Math.round(man / 100) * 100).toLocaleString() : Math.round(man)}만`;
const pyWon = man => `${Math.round(man / 10) * 10 >= 1000 ? (Math.round(man / 10) * 10).toLocaleString() : Math.round(man)}만`;
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const band = () => BANDS.find(b => b.id === S.band) || BANDS[4];

// ---------- 카카오 지도 ----------
let map = null, kakaoReady = false;
function loadKakao() {
  return new Promise(res => {
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_JS_KEY}&autoload=false&libraries=services`;
    s.onload = () => kakao.maps.load(() => { kakaoReady = true; res(true); });
    s.onerror = () => res(false);
    document.head.appendChild(s);
  });
}
function initMap() {
  map = new kakao.maps.Map($('kakaomap'), { center: new kakao.maps.LatLng(37.5665, 126.978), level: 7 });
  map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
  const zoomClass = () => $('mapbox').classList.toggle('far', map.getLevel() >= 6);
  kakao.maps.event.addListener(map, 'zoom_changed', zoomClass);
  zoomClass();
}

// 주소 → 좌표 (이 기기에 기억)
let GEO = {};
try { GEO = JSON.parse(localStorage.getItem('studyGeo') || '{}'); } catch (e) { GEO = {}; }
let geoSaveTimer = null;
const saveGeo = () => { clearTimeout(geoSaveTimer); geoSaveTimer = setTimeout(() => { try { localStorage.setItem('studyGeo', JSON.stringify(GEO)); } catch (e) {} }, 800); };
const addrOf = c => `${c.sido} ${c.sgg} ${c.d} ${c.j}`.replace(/\s+/g, ' ').trim();
function geocodeOne(c) {
  const addr = addrOf(c);
  if (addr in GEO) return Promise.resolve(GEO[addr]);
  return new Promise(res => {
    new kakao.maps.services.Geocoder().addressSearch(addr, (d, st) => {
      if (st === kakao.maps.services.Status.OK && d[0]) { GEO[addr] = [+d[0].y, +d[0].x]; saveGeo(); return res(GEO[addr]); }
      // 주소로 못 찾으면 단지 이름으로 한 번 더
      new kakao.maps.services.Places().keywordSearch(`${c.sgg} ${c.d.split(' ').pop()} ${c.n}`, (p, st2) => {
        const hit = st2 === kakao.maps.services.Status.OK && (p.find(x => /아파트/.test(x.category_name)) || p[0]);
        GEO[addr] = hit ? [+hit.y, +hit.x] : 0; saveGeo(); res(GEO[addr]);
      }, { size: 5 });
    });
  });
}

// ---------- 자료 ----------
async function loadIndex() {
  try {
    S.index = await fetch('data/study/index.json', { cache: 'no-store' }).then(r => r.json());
  } catch (e) { $('meta').textContent = '공부하기 자료가 아직 없어요. (자동 수집이 한 번 돌면 생겨요)'; return false; }
  return true;
}
function fillSelects() {
  const sidos = [...new Set(S.index.regions.map(r => r.sido))];
  if (!sidos.includes(S.sido)) S.sido = sidos[0];
  $('sel-sido').innerHTML = sidos.map(s => `<option${s === S.sido ? ' selected' : ''}>${esc(s)}</option>`).join('');
  S.picks = S.picks.filter(k => S.index.regions.some(r => `${r.sido}|${r.sgg}` === k));
  if (!S.picks.length) {
    const rs = S.index.regions.filter(r => r.sido === S.sido);
    const big = rs.slice().sort((a, b) => b.complexes - a.complexes)[0];
    if (big) S.picks = [`${big.sido}|${big.sgg}`];
  }
  renderSggChips();
}
// 시군구 단추: 눌러서 켜고 끄기 (여러 개 가능)
function renderSggChips() {
  const rs = S.index.regions.filter(r => r.sido === S.sido);
  $('sggs').innerHTML = rs.map(r => {
    const k = `${r.sido}|${r.sgg}`, on = S.picks.includes(k);
    return `<button type="button" class="chip sm${on ? ' on' : ''}" aria-pressed="${on}" data-k="${esc(k)}">${esc(r.sgg)}<small>${r.complexes}</small></button>`;
  }).join('');
  const other = S.picks.filter(k => !k.startsWith(S.sido + '|'));
  $('sgg-sum').innerHTML = `<b>${S.picks.length}곳</b> 골랐어요` +
    (other.length ? ` <small>(다른 시도: ${other.map(k => esc(k.replace('|', ' '))).join(', ')})</small>` : '') +
    (S.picks.length > 1 ? ` <button type="button" class="linkish" id="sgg-clear">하나만 남기기</button>` : '');
}
const FILES = {};
async function loadRegion() {
  const regs = S.picks.map(k => S.index.regions.find(r => `${r.sido}|${r.sgg}` === k)).filter(Boolean);
  if (!regs.length) return;
  const token = ++S.token;
  $('meta').textContent = `${areaLabel()} 불러오는 중…`;
  const ds = await Promise.all(regs.map(r => FILES[r.file] || (FILES[r.file] = fetch('data/study/' + r.file.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' }).then(x => x.json()))));
  if (token !== S.token) return;
  // 여러 시군구를 한 목록으로: 단지마다 시도·시군구를 붙여 둠
  const cs = [];
  ds.forEach(d => d.c.forEach(c => { c.sido = d.sido; c.sgg = d.sgg; cs.push(c); }));
  const months = [...new Set(ds.flatMap(d => d.months || []))].sort().reverse();
  S.data = { c: cs, months, updated: ds.map(d => d.updated).sort().pop(), multi: ds.length > 1 };
  S.selected = null;
  S.list = cs.map((c, i) => ({ c, i }));
  const ym = m => `${m.slice(2, 4)}.${m.slice(4)}`;
  const trades = cs.reduce((n, c) => n + c.t.length, 0);
  $('meta').innerHTML = `${ds.length > 1 ? `<b>${ds.length}</b>개 시군구 · ` : ''}단지 <b>${cs.length.toLocaleString()}</b>곳 · 거래 <b>${trades.toLocaleString()}</b>건 · ${months.length ? `${ym(months[months.length - 1])}~${ym(months[0])} 계약` : ''} <small>(국토부 실거래가, ${esc(S.data.updated)} 갱신)</small>`;
  clearPins();
  renderDetail(null);
  recompute();
  placePins(token);
}

// 단지마다 '지금 고른 평수'의 값(중앙값) 구하기
function recompute() {
  const b = band();
  // 지도 표시(pos·el)를 잃지 않도록 같은 객체를 고쳐 씀
  S.list.forEach(x => {
    x.ts = x.c.t.filter(t => t[0] >= b.min && t[0] < b.max);
    const vals = x.ts.map(t => b.perPy ? t[1] / (t[0] / PY) : t[1]);
    x.v = vals.length ? median(vals) : null; x.rank = null;
  });
  const vals = S.list.filter(x => x.v != null).map(x => x.v).sort((a, b2) => a - b2);
  if (S.scale === 'fixed') S.breaks = b.perPy ? FIXED.perPy : FIXED.price;
  else {
    const q = k => vals[Math.min(vals.length - 1, Math.floor(vals.length * k / 6))];
    S.breaks = vals.length >= 6 ? [1, 2, 3, 4, 5].map(q) : vals.length ? [vals[0], vals[vals.length - 1]] : [];
    S.breaks = S.breaks.filter((x, k, a) => k === 0 || x > a[k - 1]);
  }
  S.vals = vals;
  S.list.forEach(x => {
    if (x.v == null) { x.t = null; x.cls = -1; x.col = '#b7ae9c'; x.ink = 0; return; }
    x.t = colorT(x.v); x.cls = Math.round(x.t * 5); x.col = colorAt(x.t); x.ink = x.t >= 0.5 ? 1 : 0;
  });
  const ranked = S.list.filter(x => x.v != null).sort((a, b2) => b2.v - a.v);
  ranked.forEach((x, k) => { x.rank = k + 1; });
  S.ranked = ranked;
  renderLegend(); renderTable(); updatePins();
  if (S.selected != null) renderDetail(S.selected);
}
// 가격 → 색 위치 t(0~1)
// 이 지역 안 순위: 가장 싼 곳 0, 가장 비싼 곳 1, 그 사이는 순서대로 고르게 (같은 값끼리는 같은 색)
// 정해진 금액: 로그 눈금으로 하한~상한 사이 위치 (다른 지역과 비교해도 같은 금액 = 같은 색)
function fixedRange() { const b = S.breaks; return [b[0] / 2, b[b.length - 1] * 2]; }
function colorT(v) {
  if (S.scale === 'fixed') {
    const [lo, hi] = fixedRange();
    return (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
  }
  const a = S.vals, n = a.length;
  if (n < 2 || a[0] === a[n - 1]) return 0.5;
  let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
  let last = lo; while (last + 1 < n && a[last + 1] === v) last++;
  return ((lo + last) / 2) / (n - 1);
}

// ---------- 지도 위 단지 표시 ----------
let pins = [];
function clearPins() { pins.forEach(p => p.ov && p.ov.setMap(null)); pins = []; }
// 동그라미 크기 = 평수 (사용자 요청 2026-12-05). 정확한 비례는 아니고 큰 평수일수록 커지게
// 지금 고른 평수 구간의 거래(없으면 전체 거래) 전용면적 가운데값 → 0~1
const sizeOf = x => {
  const ts = x.ts && x.ts.length ? x.ts : x.c.t;
  const a = median(ts.map(t => t[0]));
  return Math.max(0, Math.min(1, (Math.sqrt(a) - Math.sqrt(30)) / (Math.sqrt(150) - Math.sqrt(30))));
};
function pinHtml(x) {
  const b = band();
  const label = x.v == null ? '' : b.perPy ? pyWon(x.v) : shortWon(x.v);
  return `<button type="button" class="pin${x.v == null ? ' empty' : ''}${S.selected === x.i ? ' sel' : ''}" data-i="${x.i}"
    style="--z:${sizeOf(x).toFixed(2)};--c:${x.col};--t:${x.ink ? '#fffdf7' : '#1b1a17'}"
    title="${esc(x.c.n)}${x.v == null ? ' (이 평수 거래 없음)' : ' · ' + esc(b.perPy ? pyWon(x.v) + '/평' : won(x.v))}"><span>${esc(label)}</span></button>`;
}
async function placePins(token) {
  if (!kakaoReady) { $('map-msg').textContent = '카카오 지도를 불러오지 못했어요. 아래 표로 먼저 보세요.'; $('map-msg').hidden = false; return; }
  const todo = S.list.slice();
  let done = 0, found = 0, fitted = false;
  const bounds = new kakao.maps.LatLngBounds();
  const msg = $('map-msg');
  msg.hidden = false;
  const step = async () => {
    while (todo.length) {
      const x = todo.shift();
      const pos = await geocodeOne(x.c);
      if (token !== S.token) return;
      done++;
      msg.textContent = `단지 위치 찾는 중… ${done} / ${S.list.length}`;
      if (!pos) continue;
      found++;
      x.pos = new kakao.maps.LatLng(pos[0], pos[1]);
      bounds.extend(x.pos);
      const el = document.createElement('div');
      el.innerHTML = pinHtml(x);
      const ov = new kakao.maps.CustomOverlay({ position: x.pos, content: el, yAnchor: 0.5, xAnchor: 0.5, zIndex: x.v == null ? 1 : 2 + x.cls });
      x.el = el; x.ov = ov; pins.push(x);
      if (x.v != null || S.showEmpty) ov.setMap(map);
      if (!fitted && found >= 15) { fitted = true; map.setBounds(bounds); }
    }
  };
  await Promise.all([step(), step(), step(), step(), step(), step()]);
  if (token !== S.token) return;
  if (found) map.setBounds(bounds);
  const miss = S.list.length - found;
  msg.textContent = miss ? `위치를 못 찾은 단지 ${miss}곳은 표에만 있어요` : '';
  msg.hidden = !miss;
  if (miss) setTimeout(() => { if (token === S.token) msg.hidden = true; }, 5000);
}
function updatePins() {
  pins.forEach(x => {
    x.el.innerHTML = pinHtml(x);
    x.ov.setZIndex(S.selected === x.i ? 99 : x.v == null ? 1 : 2 + x.cls);
    x.ov.setMap(x.v != null || S.showEmpty ? map : null);
  });
}
$('kakaomap').addEventListener('click', e => {
  const b = e.target.closest('.pin');
  if (b) select(+b.dataset.i, false);
});

// ---------- 범례 ----------
function renderLegend() {
  const b = band(), f = b.perPy ? v => pyWon(v) : v => shortWon(v);
  const a = S.vals || [];
  // 눈금: 색 막대(아래 싼 곳 → 위 비싼 곳) 옆에 금액 몇 개
  let ticks = [];
  if (a.length && S.scale === 'fixed') {
    const [lo, hi] = fixedRange();
    ticks = [[0, `${f(lo)} 이하`], ...S.breaks.map(v => [colorT(v), f(v)]), [1, `${f(hi)} 이상`]];
  } else if (a.length) {
    const q = k => a[Math.round((a.length - 1) * k)];
    ticks = (a.length >= 5 ? [0, 0.25, 0.5, 0.75, 1] : a.length > 1 ? [0, 1] : [0.5]).map(k => [k, f(q(k))]);
    if (a.length > 1) { ticks[0][1] += ' (가장 쌈)'; ticks[ticks.length - 1][1] += ' (가장 비쌈)'; }
  }
  const scaleHtml = ticks.length
    ? `<div class="lg-grad"><i style="background:${gradCss('to top')}"></i><ul>${ticks.map(([t, txt]) => `<li style="bottom:${(t * 100).toFixed(1)}%">${txt}</li>`).join('')}</ul></div>`
    : '<ul><li>이 평수 거래가 없어요</li></ul>';
  $('legend').innerHTML = `<b>${esc(b.label)} ${b.perPy ? '전용 1평당 가격' : '가격'}</b>
    <small>${S.scale === 'rank' ? '이 지역 안 순서대로 연하게 → 진하게' : '금액에 따라 연하게 → 진하게 (다른 지역과 비교용)'}</small>
    ${scaleHtml}
    ${S.showEmpty ? '<div class="lg-empty"><i></i>이 평수 거래 없음</div>' : ''}
    <div class="lg-size"><span style="--z:0"></span><span style="--z:.5"></span><span style="--z:1"></span>평수 <small>(클수록 넓은 평)</small></div>`;
}

// ---------- 표 ----------
function renderTable() {
  const b = band();
  $('list-title').textContent = `${areaLabel()} · ${b.label}${b.perPy ? ' (평당가)' : ` (${b.sub})`} 가격 순위`;
  $('list-meta').textContent = `${S.ranked.length}곳에서 거래 · 6개월 안 거래가의 가운데값`;
  $('rank').innerHTML = `<thead><tr><th>#</th><th>단지</th><th>동네</th><th class="num">준공</th><th class="num">세대수</th><th class="num">${b.perPy ? '평당가' : '가격'}</th><th class="num">거래</th></tr></thead><tbody>` +
    S.ranked.map(x => `<tr data-i="${x.i}" tabindex="0"${S.selected === x.i ? ' class="sel"' : ''}>
      <td>${x.rank}</td><td><i class="dot" style="background:${x.col}"></i><span class="nm">${esc(x.c.n)}<small>${S.data.multi ? `${esc(x.c.sgg.split(' ').pop())} ` : ''}${esc(x.c.d)}</small></span></td><td>${S.data.multi ? `${esc(x.c.sgg.split(' ').pop())} ` : ''}${esc(x.c.d)}</td>
      <td class="num">${x.c.b || '-'}</td><td class="num">${x.c.h ? x.c.h.toLocaleString() : '-'}</td><td class="num">${b.perPy ? pyWon(x.v) : won(x.v)}</td><td class="num">${x.ts.length}건</td></tr>`).join('') +
    (S.ranked.length ? '' : `<tr><td colspan="7">이 지역에는 ${esc(b.label)} 거래가 없어요. 다른 평수를 골라 보세요.</td></tr>`) + '</tbody>';
}
$('rank').addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (tr) select(+tr.dataset.i, true); });
$('rank').addEventListener('keydown', e => { const tr = e.target.closest('tr[data-i]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(+tr.dataset.i, true); } });

// ---------- 펼쳐보기 (단지 전단) ----------
function select(i, pan) {
  S.selected = i;
  updatePins();
  document.querySelectorAll('#rank tr.sel').forEach(t => t.classList.remove('sel'));
  const tr = document.querySelector(`#rank tr[data-i="${i}"]`); if (tr) tr.classList.add('sel');
  const x = S.list[i];
  if (pan && x.pos && map) { if (map.getLevel() > 4) map.setLevel(4); map.panTo(x.pos); }
  renderDetail(i);
  if (window.innerWidth <= 800) $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function renderDetail(i) {
  const box = $('detail');
  if (i == null) { box.classList.remove('open'); return; }
  box.classList.add('open');
  const x = S.list[i], c = x.c, b = band();
  const age = c.b ? new Date().getFullYear() - c.b : null;
  // 평형(전용면적)별로 묶기
  const types = {};
  c.t.forEach(t => { const k = Math.floor(t[0]); (types[k] = types[k] || []).push(t); });
  const rows = Object.entries(types).sort((a, b2) => a[0] - b2[0]).map(([k, ts]) => {
    const inBand = ts[0][0] >= b.min && ts[0][0] < b.max && !b.perPy;
    const last = ts[0];
    return `<tr${inBand ? ' class="on"' : ''}><td>${k}㎡<small>${Math.round(k / PY)}평</small></td>
      <td class="num">${won(median(ts.map(t => t[1])))}</td>
      <td class="num">${won(last[1])}<small>${last[2].slice(2).replace(/-/g, '.')} · ${last[3] || '-'}층</small></td>
      <td class="num">${ts.length}건</td></tr>`;
  }).join('');
  const all = c.t.map(t => `<li><span>${t[2].replace(/-/g, '.')}</span><span>${t[0]}㎡ · ${t[3] || '-'}층</span><b>${won(t[1])}</b></li>`).join('');
  const rankTxt = x.v == null ? `이 지역 ${esc(b.label)} 거래 없음`
    : `${esc(areaLabel())} ${esc(b.label)} ${S.ranked.length}곳 중 <b>${x.rank}번째</b>로 비싸요`;
  const pos = x.pos ? `https://map.kakao.com/link/map/${encodeURIComponent(c.n)},${x.pos.getLat()},${x.pos.getLng()}` : null;
  box.innerHTML = `
    <div class="d-head">
      <div class="d-kicker">${esc(c.sido)} ${esc(c.sgg)} ${esc(c.d)}</div>
      <h2>${esc(c.n)}</h2>
      <div class="d-rank"${x.v != null ? ` style="--c:${x.col}"` : ''}>${rankTxt}</div>
      <button type="button" class="d-close ghost" aria-label="닫기">닫기</button>
    </div>
    <div class="hints">
      <div><span>주소</span><span>${esc(c.d)} ${esc(c.j)}</span></div>
      <div><span>준공</span><span>${c.b ? `${c.b}년 <small>${age}년차</small>` : '-'}</span></div>
      <div><span>세대수</span>${c.h ? `<span>${c.h.toLocaleString()}세대${c.dc || c.tf ? ` <small>${[c.dc ? c.dc + '개 동' : '', c.tf ? '최고 ' + c.tf + '층' : ''].filter(Boolean).join(' · ')}</small>` : ''}</span>` : `<span class="soon">${S.data.c.some(x => x.h) ? '정보 없음 <small>단지 정보에서 못 찾음</small>' : '준비 중 <small>단지 정보 받는 중</small>'}</span>`}</div>
      <div class="sec">평수별 거래 <small>(최근 6개월)</small></div>
    </div>
    <table class="types"><thead><tr><th>전용</th><th class="num">가운데값</th><th class="num">최근 거래</th><th class="num">건수</th></tr></thead><tbody>${rows}</tbody></table>
    <details class="all"><summary>거래 ${c.t.length}건 모두 보기</summary><ul>${all}</ul></details>
    <div class="hints">
      <div class="sec">동네 살펴보기</div>
      <div><span>언덕</span><span id="d-slope">${x.pos ? '확인 중…' : '-'}</span></div>
      <div><span>초등학교</span><span id="d-school">${x.pos ? '확인 중…' : '-'}</span></div>
      <div><span>역세권</span><span id="d-station">${x.pos ? '확인 중…' : '-'}</span></div>
    </div>
    ${pos ? `<p class="d-link"><a href="${pos}" target="_blank" rel="noopener">카카오맵에서 크게 보기 ↗</a></p>` : ''}`;
  box.querySelector('.d-close').addEventListener('click', () => { S.selected = null; updatePins(); document.querySelectorAll('#rank tr.sel').forEach(t => t.classList.remove('sel')); renderDetail(null); });
  if (x.pos) enrich(x);
}
// 동네 정보: 게임 '매물 정보'와 같은 방법 (카카오 장소검색 + Open-Meteo 고도)
const split = t => { const m = String(t).match(/^(.*?)\s*\((.*)\)$/); return m ? `<em class="tag">${esc(m[1])}</em><small>${esc(m[2])}</small>` : esc(t); };
async function enrich(x) {
  const c = x.c;
  const put = (id, html) => { if (S.list[S.selected] === x && $(id)) $(id).innerHTML = html; };
  if (c.near) { put('d-slope', c.near.slope); put('d-school', c.near.school); put('d-station', c.near.station); return; }
  const lat = x.pos.getLat(), lng = x.pos.getLng();
  const [slope, school, station] = await Promise.all([
    findSlope(lat, lng).catch(() => null), findSchool(lat, lng).catch(() => null), findStation(lat, lng).catch(() => null)]);
  c.near = { slope: slope ? split(slope) : '-', school: school ? (school.includes(' · ') ? `${esc(school.split(' · ')[0])}<small>${esc(school.split(' · ')[1])}</small>` : esc(school)) : '-', station: station ? (typeof station === 'string' ? split(station) : stationHtml(station)) : '-' };
  put('d-slope', c.near.slope); put('d-school', c.near.school); put('d-station', c.near.station);
}
const stationHtml = st => { const m = st.text.match(/^(.*?)\s*\((.*)\)$/); return `<em class="tag">${esc(m[1])}</em><small>${window.SUBWAY ? SUBWAY.badges(st.lines) : ''}${esc(m[2])}</small>`; };
const distTxt = m => m >= 1000 ? (m / 1000).toFixed(1) + 'km' : Math.round(m / 10) * 10 + 'm';
function findSchool(lat, lng) {
  return new Promise(res => new kakao.maps.services.Places().categorySearch('SC4', (d, st) => {
    const e = st === kakao.maps.services.Status.OK && d.find(x => /초등학교/.test(x.place_name));
    if (!e) return res('반경 1.5km 안에 없음');
    const m = +e.distance;
    res(`${e.place_name.replace(/^.*\s/, '')} · 약 ${distTxt(m)} (도보 ${Math.max(1, Math.round(m / 67))}분)`);
  }, { location: new kakao.maps.LatLng(lat, lng), radius: 1500, sort: kakao.maps.services.SortBy.DISTANCE }));
}
function findStation(lat, lng) {
  return new Promise(res => new kakao.maps.services.Places().categorySearch('SW8', (d, st) => {
    if (st !== kakao.maps.services.Status.OK || !d.length) return res('역 없음 (반경 3km 안에 지하철역 없음)');
    const n = window.SUBWAY ? SUBWAY.nearest(d) : { name: d[0].place_name, m: +d[0].distance, lines: [] };
    const m = n.m;
    const label = m <= 500 ? '역세권' : m <= 1000 ? '역 근처' : '역과 멂';
    res({ text: `${label} (${n.name} · 약 ${distTxt(m)}, 도보 ${Math.max(1, Math.round(m / 67))}분)`, lines: n.lines });
  }, { location: new kakao.maps.LatLng(lat, lng), radius: 3000, sort: kakao.maps.services.SortBy.DISTANCE }));
}
async function findSlope(lat, lng) {
  const dl = 0.00135, dg = 0.0017;
  const pts = [[0, 0], [dl, 0], [-dl, 0], [0, dg], [0, -dg]].map(([a, b]) => [lat + a, lng + b]);
  const u = `https://api.open-meteo.com/v1/elevation?latitude=${pts.map(p => p[0].toFixed(5)).join(',')}&longitude=${pts.map(p => p[1].toFixed(5)).join(',')}`;
  const el = (await fetch(u).then(r => r.json())).elevation;
  if (!el || el.length < 5) return null;
  const diff = Math.max(...el) - Math.min(...el);
  const label = diff < 8 ? '평지' : diff < 20 ? '약간 경사' : '언덕·경사 심함';
  return `${label} (주변 150m 고도차 약 ${Math.round(diff)}m, 추정)`;
}

// ---------- 조건 고르기 ----------
function renderChips() {
  $('bands').innerHTML = BANDS.map(b => `<button type="button" class="chip${b.id === S.band ? ' on' : ''}" role="radio" aria-checked="${b.id === S.band}" data-v="${b.id}">${esc(b.label)}<small>${esc(b.sub)}</small></button>`).join('');
  document.querySelectorAll('#scale .chip').forEach(c => { c.classList.toggle('on', c.dataset.v === S.scale); c.setAttribute('aria-checked', c.dataset.v === S.scale); });
  $('show-empty').checked = S.showEmpty;
}
$('bands').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; S.band = c.dataset.v; savePrefs(); renderChips(); if (S.data) recompute(); });
$('scale').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; S.scale = c.dataset.v; savePrefs(); renderChips(); if (S.data) recompute(); });
$('show-empty').addEventListener('change', e => { S.showEmpty = e.target.checked; savePrefs(); if (S.data) { renderLegend(); updatePins(); } });
// 시도를 바꾸면 그 시도의 시군구 단추만 보여 줌 (이미 고른 곳은 그대로)
$('sel-sido').addEventListener('change', e => { S.sido = e.target.value; savePrefs(); renderSggChips(); });
$('sggs').addEventListener('click', e => {
  const c = e.target.closest('.chip'); if (!c) return;
  const k = c.dataset.k, i = S.picks.indexOf(k);
  if (i >= 0) { if (S.picks.length === 1) return; S.picks.splice(i, 1); } // 마지막 하나는 남김
  else S.picks.push(k);
  savePrefs(); renderSggChips(); loadRegion();
});
$('sgg-sum').addEventListener('click', e => {
  if (e.target.id !== 'sgg-clear') return;
  S.picks = [S.picks[S.picks.length - 1]];
  S.sido = S.picks[0].split('|')[0]; $('sel-sido').value = S.sido;
  savePrefs(); renderSggChips(); loadRegion();
});

(async () => {
  renderChips();
  const [ok, k] = await Promise.all([loadIndex(), loadKakao()]);
  if (k) initMap();
  if (!ok) return;
  fillSelects();
  loadRegion();
})();
}
