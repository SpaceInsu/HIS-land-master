// ===== 2인 대결 모드 (한 폰으로 번갈아 하기) =====
// 라운드마다 1번 선수가 가격을 찍고 → 폰 넘기기 화면 → 2번 선수가 찍으면
// 정답과 두 사람 점수를 함께 공개합니다. 마지막에 승자를 보여 줍니다.
// 게임 스크립트(index.html)는 window.GAME 으로 상태·채점만 빌려 주고, 나머지는 이 파일이 처리합니다.
// 대결 점수는 순위표에 올리지 않습니다(혼자 하기 점수만 기록).
(() => {
  const G = window.GAME;
  if (!G) return;
  const $ = s => document.querySelector(s);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const validName = n => n.length >= 1 && n.length <= 12 && !/[<>=+@]/.test(n);
  const LS_MODE = 'hisMode', LS_P2 = 'hisNick2';
  const D = { active: false, names: ['', ''], turn: 0, guessA: null, totals: [0, 0], wins: [0, 0], log: [] };
  window.DUEL = D;

  // --- 시작 화면: 혼자 / 둘이 대결 고르기 + 2번 선수 이름 칸 ---
  const startCard = $('#s-start .card');
  const nick = $('#s-start .nick');            // scoreboard.js가 만든 닉네임 칸
  const mode = document.createElement('fieldset');
  mode.className = 'regions duel-mode';
  mode.innerHTML = `<legend>게임 방식</legend>
    <label><input type="radio" name="mode" value="solo"><span>혼자 하기</span></label>
    <label><input type="radio" name="mode" value="duel"><span>둘이 대결</span></label>`;
  startCard.insertBefore(mode, nick || $('#s-start .regions'));
  const p2 = document.createElement('div');
  p2.className = 'nick duel-p2';
  p2.innerHTML = `<label for="nick2-input">2번 선수 닉네임</label>
    <input id="nick2-input" maxlength="12" placeholder="함께 할 친구 이름">`;
  (nick || mode).insertAdjacentElement('afterend', p2);
  const p2in = p2.querySelector('input');
  p2in.value = localStorage.getItem(LS_P2) || '';
  const nickLabel = nick && nick.querySelector('label');
  const radios = [...mode.querySelectorAll('input')];
  const startBtn = $('#btn-start');
  function setMode(m) {
    D.active = m === 'duel';
    radios.forEach(r => r.checked = r.value === m);
    p2.hidden = !D.active;
    if (nickLabel) nickLabel.textContent = D.active ? '1번 선수 닉네임' : '닉네임';
    startBtn.textContent = D.active ? '대결 시작' : '게임 시작';
    document.body.classList.toggle('duel-on', D.active);
    try { localStorage.setItem(LS_MODE, m); } catch (e) {}
  }
  radios.forEach(r => r.addEventListener('change', () => { setMode(r.value); $('#region-msg').textContent = ''; }));
  setMode(localStorage.getItem(LS_MODE) === 'duel' ? 'duel' : 'solo');
  // 게임 스크립트가 버튼 글씨를 '문제 만드는 중…' → '게임 시작'으로 되돌리므로 대결이면 다시 고쳐 씀
  new MutationObserver(() => { if (D.active && startBtn.textContent === '게임 시작') startBtn.textContent = '대결 시작'; })
    .observe(startBtn, { childList: true, characterData: true, subtree: true });

  // 시작 전 확인: 2번 선수 이름
  startBtn.addEventListener('click', e => {
    if (!D.active) return;
    const n2 = p2in.value.trim();
    const n1 = (nick && nick.querySelector('input').value.trim()) || '1번';
    if (!validName(n2) || n2 === n1) {
      e.stopImmediatePropagation();
      $('#region-msg').textContent = n2 === n1 && n2 ? '두 선수 닉네임을 다르게 적어 주세요.' : '2번 선수 닉네임을 적어 주세요. (기호 < > = + @ 제외)';
      p2in.focus(); return;
    }
    localStorage.setItem(LS_P2, n2);
  }, true);
  // 새 판 시작(시작·다시 하기)마다 대결 기록 초기화
  const reset = () => {
    if (!D.active) return;
    D.names = [(nick && nick.querySelector('input').value.trim()) || '1번', p2in.value.trim() || '2번'];
    D.turn = 0; D.guessA = null; D.totals = [0, 0]; D.wins = [0, 0]; D.log = [];
    banner();
  };
  startBtn.addEventListener('click', reset, true);
  $('#btn-again').addEventListener('click', reset, true);

  // --- 라운드 화면: 누구 차례인지 띠 ---
  const bar = document.createElement('div');
  bar.className = 'duel-bar';
  bar.setAttribute('aria-live', 'polite');
  const roundScreen = $('#s-round');
  roundScreen.insertBefore(bar, roundScreen.querySelector('.grid'));
  function banner() {
    const [a, b] = D.names;
    bar.innerHTML = `<span class="who p${D.turn}"><b>${esc(D.names[D.turn])}</b> 차례</span>
      <span class="sc"><span class="p0">${esc(a)} ${D.totals[0].toLocaleString()}</span> : <span class="p1">${esc(b)} ${D.totals[1].toLocaleString()}</span></span>`;
  }
  // 새 라운드가 그려지면(라운드 글씨가 바뀌면) 1번 선수 차례로
  const label = $('#round-label');
  D.startGuess = 50000;
  if (label) new MutationObserver(() => {
    if (!D.active) return;
    D.turn = 0; D.guessA = null; banner();
    setTimeout(() => { D.startGuess = +$('#guess-num').value || D.startGuess; });  // 라운드 시작 가격 기억
  })
    .observe(label, { childList: true, characterData: true, subtree: true });

  // --- 폰 넘기기 화면 ---
  const pass = document.createElement('div');
  pass.className = 'modal duel-pass';
  pass.setAttribute('role', 'dialog'); pass.setAttribute('aria-modal', 'true'); pass.setAttribute('aria-label', '폰 넘기기');
  pass.innerHTML = `<div class="modal-box duel-pass-box">
      <p class="duel-lock" aria-hidden="true">🤫</p>
      <p class="duel-pass-msg"></p>
      <button type="button" class="duel-go"></button></div>`;
  document.body.appendChild(pass);
  pass.querySelector('.duel-go').addEventListener('click', () => {
    pass.classList.remove('on');
    D.turn = 1; banner();
    window.scrollTo(0, 0);
  });

  // --- 제출 가로채기 ---
  $('#btn-submit').addEventListener('click', e => {
    if (!D.active) return;
    e.stopImmediatePropagation();
    const g = +$('#guess-num').value;
    if (D.turn === 0) {
      D.guessA = g;
      G.setGuess(D.startGuess);              // 1번 선수 답이 보이지 않게 슬라이더 되돌리기
      pass.querySelector('.duel-pass-msg').innerHTML = `<b>${esc(D.names[0])}</b> 님 답을 몰래 적어 뒀어요.<br>이제 폰을 <b>${esc(D.names[1])}</b> 님에게 넘겨 주세요.`;
      pass.querySelector('.duel-go').textContent = `${D.names[1]} 차례 시작`;
      pass.classList.add('on');
      return;
    }
    reveal(D.guessA, g);
  }, true);

  function reveal(gA, gB) {
    const st = G.state, q = st.pool[st.i];
    const sA = G.scoreOf(gA, q.price), sB = G.scoreOf(gB, q.price);
    D.totals[0] += sA; D.totals[1] += sB;
    const win = sA === sB ? -1 : sA > sB ? 0 : 1;
    if (win >= 0) D.wins[win]++;
    D.log.push({ q, g: [gA, gB], s: [sA, sB], win });
    $('#r-name').textContent = q.name;
    $('#r-addr').textContent = [q.region, q.area ? `${q.area}㎡` : '', q.floor ? `${q.floor}층` : '', q.date ? `${q.date} 거래` : (q.ym || '')].filter(Boolean).join(' · ');
    $('#r-actual').textContent = G.won(q.price) + (q.real ? ' (실거래가)' : '');
    let box = $('#duel-result');
    if (!box) {
      box = document.createElement('div'); box.id = 'duel-result';
      $('#r-score').insertAdjacentElement('beforebegin', box);
    }
    const row = k => `<tr class="p${k}${win === k ? ' won' : ''}"><th>${esc(D.names[k])}${win === k ? ' <em>승</em>' : ''}</th>
      <td class="num">${G.won(D.log.at(-1).g[k])}</td><td class="num">+${D.log.at(-1).s[k].toLocaleString()}점</td></tr>`;
    const diff = Math.abs(sA - sB);
    box.innerHTML = `<table class="duel-table">${row(0)}${row(1)}</table>
      <p class="duel-verdict">${win < 0 ? '🤝 무승부!' : `🏆 <b>${esc(D.names[win])}</b> 님 라운드 승리 <small>(${diff.toLocaleString()}점 차)</small>`}</p>
      <p class="duel-sum">누적 <span class="p0">${esc(D.names[0])} ${D.totals[0].toLocaleString()}점</span> : <span class="p1">${esc(D.names[1])} ${D.totals[1].toLocaleString()}점</span></p>`;
    const last = st.i + 1 >= G.rounds();
    $('#btn-next').textContent = last ? '최종 승자 보기' : `다음 라운드 (${D.names[0]} 먼저)`;
    G.show('s-result');
    window.scrollTo(0, 0);
  }

  // --- 마지막 라운드 뒤: 대결 결과 화면 ---
  $('#btn-next').addEventListener('click', e => {
    if (!D.active) return;
    const st = G.state;
    if (st.i + 1 < G.rounds()) return;      // 다음 라운드는 게임 스크립트가 진행
    e.stopImmediatePropagation();
    st.i++;
    finish();
  }, true);

  const fTitle = $('#s-final h2'), fMax = $('#f-max');
  const solo = { title: fTitle.textContent, max: fMax.textContent };
  function finish() {
    const [a, b] = D.names, [tA, tB] = D.totals;
    const w = tA === tB ? -1 : tA > tB ? 0 : 1;
    fTitle.textContent = '대결 결과';
    $('#f-total').innerHTML = w < 0 ? '🤝 무승부' : `🏆 <span class="p${w}">${esc(D.names[w])}</span> 승리`;
    fMax.innerHTML = `<span class="p0">${esc(a)} ${tA.toLocaleString()}점</span> : <span class="p1">${esc(b)} ${tB.toLocaleString()}점</span>
      <br><small>라운드 승수 ${D.wins[0]} : ${D.wins[1]}</small>`;
    $('#f-table').innerHTML = `<tr><th>#</th><th>지역</th><th class="num">실제</th><th class="num p0">${esc(a)}</th><th class="num p1">${esc(b)}</th></tr>` +
      D.log.map((r, k) => `<tr><td>${k + 1}</td><td>${esc(String(r.q.region).split(' ').slice(-2).join(' '))}</td><td class="num">${G.won(r.q.price)}</td>` +
        [0, 1].map(p => `<td class="num${r.win === p ? ' won' : ''}">${G.won(r.g[p])}<br><small>${r.s[p].toLocaleString()}점</small></td>`).join('') + '</tr>').join('');
    G.show('s-final');
    window.scrollTo(0, 0);
  }
  // 혼자 하기로 끝나면 원래 글씨로 되돌림
  window.addEventListener('game:finish', () => { fTitle.textContent = solo.title; fMax.textContent = solo.max; });
})();
