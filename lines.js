// ===== 지하철 노선 아이콘 (게임·공부하기 공통) =====
// 카카오 장소검색(SW8) 결과의 이름 "강남역 2호선", 분류 "... > 수도권2호선"에서 노선을 읽어
// 실제 노선 색 동그라미/알약 아이콘으로 그립니다. 색은 각 운영사 공식 노선색.
window.SUBWAY = (() => {
  const L = [
    // [찾을 이름, 아이콘 글자, 색]
    ['1호선', '1', '#0052A4'], ['2호선', '2', '#00A84D'], ['3호선', '3', '#EF7C1C'], ['4호선', '4', '#00A5DE'],
    ['5호선', '5', '#996CAC'], ['6호선', '6', '#CD7C2F'], ['7호선', '7', '#747F00'], ['8호선', '8', '#E6186C'],
    ['9호선', '9', '#BDB092'],
    ['인천1호선', '인천1', '#7CA8D5'], ['인천2호선', '인천2', '#ED8B00'],
    ['수인분당선', '수인분당', '#F5A200'], ['분당선', '수인분당', '#F5A200'], ['수인선', '수인분당', '#F5A200'],
    ['신분당선', '신분당', '#D4003B'], ['경의중앙선', '경의중앙', '#77C4A3'], ['중앙선', '경의중앙', '#77C4A3'],
    ['공항철도', '공항', '#0090D2'], ['경춘선', '경춘', '#0C8E72'], ['경강선', '경강', '#003DA5'],
    ['서해선', '서해', '#81A914'], ['김포골드라인', '김포', '#A17800'], ['신림선', '신림', '#6789CA'],
    ['우이신설선', '우이신설', '#B0CE18'], ['우이신설', '우이신설', '#B0CE18'], ['에버라인', '용인', '#509F22'],
    ['의정부경전철', '의정부', '#FDA600'], ['의정부선', '의정부', '#FDA600'], ['GTX-A', 'GTX-A', '#9A6292'],
    ['GTX', 'GTX-A', '#9A6292'], ['동해선', '동해', '#0054A6'],
  ];
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 장소 하나 → 노선 [글자, 색, 원래이름] (못 읽으면 null)
  function lineOf(p) {
    const tail = (String(p.place_name).match(/역\s+(.+)$/) || [])[1] || '';
    const cat = String(p.category_name || '').split('>').pop().trim().replace(/^수도권\s*/, '');
    for (const src of [tail, cat]) {
      const s = src.replace(/\s/g, '');
      if (!s) continue;
      // 긴 이름부터 맞춰 봄 (예: 인천1호선이 1호선보다 먼저)
      const hit = L.filter(([k]) => s.includes(k)).sort((a, b) => b[0].length - a[0].length)[0];
      if (hit) return [hit[1], hit[2], src];
    }
    return tail ? [tail.replace(/선$/, ''), '#6d665a', tail] : null;
  }
  const stationName = p => String(p.place_name).replace(/역\s+.*$/, '역');
  // 가장 가까운 역 + 그 역에 다니는 모든 노선(환승역)
  function nearest(list) {
    if (!list || !list.length) return null;
    const first = list[0], name = stationName(first);
    const lines = [];
    list.filter(p => stationName(p) === name && +p.distance - +first.distance < 400).forEach(p => {
      const l = lineOf(p);
      if (l && !lines.some(x => x[0] === l[0])) lines.push(l);
    });
    return { name, m: +first.distance, lines };
  }
  const badge = ([t, c, full]) => `<i class="ln${t.length > 1 ? ' wide' : ''}" style="--lc:${c}" title="${esc(full)}">${esc(t)}</i>`;
  const badges = lines => (lines && lines.length ? `<span class="lns">${lines.map(badge).join('')}</span>` : '');
  // 아이콘 모양 (두 화면이 같은 CSS를 쓰도록 여기서 한 번 넣음)
  const css = document.createElement('style');
  css.textContent = `.lns{display:inline-flex;gap:3px;vertical-align:-3px;margin-right:4px}
  .ln{font-style:normal;display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 3px;
   border-radius:10px;background:var(--lc);color:#fff;font-size:11px;font-weight:700;line-height:1;letter-spacing:-.3px;
   box-shadow:0 0 0 1.5px #fffdf7,0 0 0 2.5px var(--lc);margin:0 2px}
  .ln.wide{padding:0 6px;font-size:10.5px}`;
  document.head.appendChild(css);
  return { lineOf, nearest, badges };
})();
