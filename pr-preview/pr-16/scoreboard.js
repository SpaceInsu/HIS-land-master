// ===== 닉네임 + 점수판 =====
// 시작 화면에서 닉네임을 받고, 한 판이 끝나면 점수를 구글 시트(점수 탭)에 기록하고 순위를 보여 줍니다.
// 시트 쪽 코드는 tools/game-apps-script.gs (의견 보내기와 같은 웹 앱 주소를 씀)
// 게임 스크립트(index.html)는 끝날 때 'game:finish' 신호만 보내고, 나머지는 이 파일이 처리합니다.
(() => {
  // 구글 Apps Script 웹 앱 주소(…/exec). 비어 있으면 이 기기 기록만 보여 줍니다.
  const ENDPOINT = 'https://script.google.com/macros/s/AKfycbw9SrdIomW-XZ8PYfUMJuw_qm8GhTlqnfX4DkIUs2NY0L3LavYMXzvqn-Ub1sRBTvnyTg/exec';
  const $ = s => document.querySelector(s);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_NAME = 'hisNick', LS_LOCAL = 'hisScores', LS_DEV = 'hisDevice';
  const device = localStorage.getItem(LS_DEV) || (() => { const d = Math.random().toString(36).slice(2, 10); localStorage.setItem(LS_DEV, d); return d; })();
  const validName = n => n.length >= 2 && n.length <= 12 && !/[<>=+@]/.test(n);

  // --- 시작 화면: 닉네임 칸 + 순위표 버튼 ---
  const startCard = $('#s-start .card');
  const nick = document.createElement('div');
  nick.className = 'nick';
  nick.innerHTML = `<label for="nick-input">닉네임</label>
    <input id="nick-input" maxlength="12" autocomplete="nickname" placeholder="2~12자, 순위표에 보여요">`;
  startCard.insertBefore(nick, $('#s-start .regions'));
  const input = nick.querySelector('input');
  input.value = localStorage.getItem(LS_NAME) || '';

  const boardBtn = document.createElement('button');
  boardBtn.type = 'button'; boardBtn.className = 'board-open secondary'; boardBtn.textContent = '순위표 보기';
  $('#btn-start').insertAdjacentElement('afterend', boardBtn);

  // 닉네임 없으면 시작 막기 (게임 스크립트보다 먼저 확인)
  $('#btn-start').addEventListener('click', e => {
    const n = input.value.trim();
    if (!validName(n)) {
      e.stopImmediatePropagation();
      $('#region-msg').textContent = '닉네임을 2~12자로 적어 주세요. (기호 < > = + @ 제외)';
      input.focus(); return;
    }
    localStorage.setItem(LS_NAME, n);
  }, true);

  // --- 순위표 창 ---
  const modal = document.createElement('div');
  modal.className = 'modal'; modal.id = 'board-modal';
  modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', '순위표');
  modal.innerHTML = `<div class="modal-box board-box">
      <div class="modal-head"><b>순위표</b><button type="button" class="board-close">닫기</button></div>
      <div class="board-body" id="board-body"></div></div>`;
  document.body.appendChild(modal);
  const close = () => modal.classList.remove('on');
  modal.querySelector('.board-close').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.classList.contains('on')) close(); });
  boardBtn.addEventListener('click', async () => {
    modal.classList.add('on');
    const body = $('#board-body');
    body.innerHTML = '<p class="board-msg">불러오는 중…</p>';
    body.innerHTML = render(await loadTop(input.value.trim()), input.value.trim());
  });

  // --- 순위 불러오기 ---
  function localTop(name) {
    const list = JSON.parse(localStorage.getItem(LS_LOCAL) || '[]');
    const m = {};
    list.forEach(r => { if (!(r.name in m) || r.score > m[r.name].score) m[r.name] = r; });
    const all = Object.values(m).sort((a, b) => b.score - a.score);
    const week = Date.now() - 7 * 864e5;
    return { local: true, plays: list.length, players: all.length, all: all.slice(0, 20),
      week: all.filter(r => new Date(r.at).getTime() >= week).slice(0, 10),
      myRank: name ? (all.findIndex(r => r.name === name) + 1 || null) : null };
  }
  async function loadTop(name) {
    if (!ENDPOINT) return localTop(name);
    try {
      const r = await fetch(`${ENDPOINT}?action=top&name=${encodeURIComponent(name || '')}&t=${Date.now()}`);
      const d = await r.json();
      if (d.ok) return d;
    } catch (e) { /* 실패하면 이 기기 기록 */ }
    return { ...localTop(name), offline: true };
  }
  function table(list, name) {
    if (!list.length) return '<p class="board-msg">아직 기록이 없어요. 첫 번째 주인공이 되어 보세요!</p>';
    return '<table class="board-table"><tr><th>순위</th><th>닉네임</th><th class="num">최고 점수</th></tr>' +
      list.map((r, k) => `<tr${r.name === name ? ' class="me"' : ''}><td>${k + 1}</td><td>${esc(r.name)}</td><td class="num">${Number(r.score).toLocaleString()}</td></tr>`).join('') + '</table>';
  }
  function render(d, name) {
    const note = d.local ? `<p class="board-msg">${d.offline ? '온라인 순위표에 연결하지 못해 ' : '온라인 순위표 연결 전이라 '}이 기기 기록만 보여요.</p>` : '';
    return `${note}
      ${d.myRank ? `<p class="board-me"><b>${esc(name)}</b> 님은 전체 <b>${d.myRank}위</b></p>` : ''}
      <div class="board-cols">
        <section><h3>이번 주</h3>${table(d.week || [], name)}</section>
        <section><h3>전체</h3>${table(d.all || [], name)}</section>
      </div>
      <p class="board-sum">참가 ${Number(d.players || 0).toLocaleString()}명 · 플레이 ${Number(d.plays || 0).toLocaleString()}판</p>`;
  }

  // --- 한 판 끝: 점수 보내고 최종 화면에 순위 표시 ---
  window.addEventListener('game:finish', async e => {
    const { total, rounds, regions } = e.detail;
    const name = localStorage.getItem(LS_NAME) || input.value.trim();
    let box = $('#f-board');
    if (!box) {
      box = document.createElement('div'); box.id = 'f-board'; box.className = 'f-board';
      $('#f-table').insertAdjacentElement('afterend', box);
    }
    box.innerHTML = '<p class="board-msg">순위표에 기록하는 중…</p>';
    const rec = { type: 'score', name, score: total, rounds, regions, device, at: new Date().toISOString(),
      ua: navigator.userAgent.slice(0, 180), viewport: `${innerWidth}x${innerHeight}` };
    const list = JSON.parse(localStorage.getItem(LS_LOCAL) || '[]');
    list.push({ name, score: total, at: rec.at }); localStorage.setItem(LS_LOCAL, JSON.stringify(list.slice(-200)));
    if (ENDPOINT) {
      try {
        // text/plain + no-cors: 사전 확인 없이 바로 전달 (응답은 못 읽음)
        await fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(rec) });
        await new Promise(r => setTimeout(r, 1500));  // 시트에 적히는 시간
      } catch (err) { /* 이 기기에는 남아 있음 */ }
    }
    box.innerHTML = render(await loadTop(name), name);
  });
})();
