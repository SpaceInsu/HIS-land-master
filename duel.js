// ===== 2인 대결 모드 (각자 폰, 같은 문제) =====
// 1) 한 사람이 '대결 만들기' → 문제 5개를 담은 대결 링크가 생김 → 카톡 등으로 친구에게 보냄
// 2) 친구가 링크를 열면 똑같은 문제가 나옴. 둘이 각자 폰으로 풂
// 3) 끝나면 '내 결과 보내기' 링크를 서로 주고받으면 두 사람 점수가 나란히 비교됨
// 서버 없이 링크 안에 문제와 결과를 담습니다(정답 가격은 알아보기 어렵게 뒤섞어 둠).
// 게임 스크립트(index.html)는 window.GAME 으로 상태·채점·시작 함수만 빌려 줍니다.
(() => {
  const G = window.GAME;
  if (!G) return;
  const $ = s => document.querySelector(s);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS_MODE = 'hisMode', LS_RES = 'hisDuel:';
  const KEEP = ['name', 'region', 'sido', 'sgg', 'dong', 'area', 'floor', 'built', 'builtNote', 'date', 'ym', 'price', 'lat', 'lng',
    'households', 'hhNote', 'real', 'kb', 'kbAvg', 'sqm'];
  const D = { active: false, pool: null, id: null, code: null, vs: null, incoming: false };
  window.DUEL = D;

  // ---------- 링크 안에 담기 (압축 + 뒤섞기 + 주소용 글자) ----------
  const KEY = [104, 105, 115, 108, 97, 110, 100];
  const mix = u8 => u8.map((b, i) => b ^ KEY[i % KEY.length]);
  const b64 = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const pipe = async (u8, stream) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
  const canZip = typeof CompressionStream === 'function';
  async function pack(obj) {
    const u8 = new TextEncoder().encode(JSON.stringify(obj));
    if (canZip) return 'z' + b64(mix(await pipe(u8, new CompressionStream('deflate-raw'))));
    return 'p' + b64(mix(u8));
  }
  async function unpack(s) {
    const u8 = mix(unb64(s.slice(1)));
    const raw = s[0] === 'z' ? await pipe(u8, new DecompressionStream('deflate-raw')) : u8;
    return JSON.parse(new TextDecoder().decode(raw));
  }
  // 같은 대결인지 알아보는 짧은 이름표(대결 코드)
  const idOf = code => { let h = 2166136261; for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6); };
  const base = () => location.origin + location.pathname;
  const myName = () => (($('#nick-input') && $('#nick-input').value.trim()) || localStorage.getItem('hisNick') || '나');
  const duelLink = () => `${base()}?d=${D.code}`;
  // ---------- 짧은 대결 코드: 문제 묶음을 구글 시트(대결 탭)에 맡기고 6자 코드로 찾음 ----------
  // 시트 쪽 코드는 tools/game-apps-script.gs (saveDuel/loadDuel). 연결이 안 되면 예전처럼 긴 링크로 대신함
  const ENDPOINT = 'https://script.google.com/macros/s/AKfycbw9SrdIomW-XZ8PYfUMJuw_qm8GhTlqnfX4DkIUs2NY0L3LavYMXzvqn-Ub1sRBTvnyTg/exec';
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const isShort = c => /^[A-Z2-9]{6}$/.test(String(c || '').toUpperCase());
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CHARS[b % CHARS.length]).join('');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function fetchDuel(code) {
    const r = await fetch(`${ENDPOINT}?action=duel&code=${encodeURIComponent(code)}&t=${Date.now()}`);
    const j = await r.json();
    return j && j.ok && j.pool ? j.pool : null;
  }
  async function register(packed) {
    if (!ENDPOINT) return null;
    const code = newCode();
    try {
      await fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ type: 'duel', code, pool: packed, device: localStorage.getItem('hisDevice') || '', ua: navigator.userAgent.slice(0, 180), viewport: `${innerWidth}x${innerHeight}` }) });
      for (const ms of [800, 1500, 2500]) {      // 시트에 적혔는지 확인(응답을 바로 못 읽는 방식이라)
        await wait(ms);
        if (await fetchDuel(code).catch(() => null) === packed) return code;
      }
    } catch (e) { /* 아래에서 긴 링크로 */ }
    return null;
  }
  const resultLink = r => `${base()}?d=${D.code}&r=${String(r.name).replace(/[&#?~%+\s]/g, '')}~${r.g.map(g => Math.round(g / 100).toString(36)).join('.')}`;
  const parseResult = s => { const [n, g] = String(s || '').split('~'); return n && g ? { name: n, g: g.split('.').map(x => parseInt(x, 36) * 100) } : null; };
  const saved = id => { try { return JSON.parse(localStorage.getItem(LS_RES + id) || 'null'); } catch (e) { return null; } };

  // ---------- 시작 화면 ----------
  const startCard = $('#s-start .card');
  const nick = $('#s-start .nick');            // scoreboard.js가 만든 닉네임 칸
  const startBtn = $('#btn-start');
  const regions = $('#s-start .regions');
  const mode = document.createElement('fieldset');
  mode.className = 'regions duel-mode';
  mode.innerHTML = `<legend>게임 방식</legend>
    <label><input type="radio" name="mode" value="solo"><span>혼자 하기</span></label>
    <label><input type="radio" name="mode" value="duel"><span>친구와 대결</span></label>`;
  startCard.insertBefore(mode, nick || regions);
  const help = document.createElement('p');
  help.className = 'duel-help';
  startBtn.insertAdjacentElement('beforebegin', help);
  const radios = [...mode.querySelectorAll('input')];
  // 친구에게 받은 코드로 들어가기
  const join = document.createElement('form');
  join.className = 'duel-join';
  join.innerHTML = `<label for="duel-code-input">친구에게 받은 대결 코드가 있으면</label>
    <div class="row"><input id="duel-code-input" maxlength="6" autocomplete="off" autocapitalize="characters" placeholder="예: K7QM2X"><button type="submit" class="ghost">입장</button></div>`;
  startBtn.insertAdjacentElement('afterend', join);
  join.addEventListener('submit', e => {
    e.preventDefault();
    const c = join.querySelector('input').value.trim().toUpperCase();
    if (!isShort(c)) { $('#region-msg').textContent = '대결 코드 6자리를 확인해 주세요.'; return; }
    location.href = `${base()}?d=${c}`;
  });
  function label() {
    if (D.incoming) { startBtn.textContent = '대결 시작'; return; }
    startBtn.textContent = D.active ? '대결 만들기' : '게임 시작';
  }
  function setMode(m) {
    D.active = m === 'duel';
    radios.forEach(r => r.checked = r.value === m);
    document.body.classList.toggle('duel-on', D.active);
    help.hidden = join.hidden = !D.active || D.incoming;
    help.innerHTML = `문제 ${G.rounds()}개가 담긴 <b>대결 링크</b>가 만들어져요. 카톡으로 친구에게 보내고 각자 폰으로 풀어요.`;
    label();
    try { if (!D.incoming) localStorage.setItem(LS_MODE, m); } catch (e) {}
  }
  radios.forEach(r => r.addEventListener('change', () => { setMode(r.value); $('#region-msg').textContent = ''; }));
  // 게임 스크립트가 버튼 글씨를 '문제 만드는 중…' → '게임 시작'으로 되돌리므로 다시 고쳐 씀
  new MutationObserver(() => { if (startBtn.textContent === '게임 시작' && (D.active || D.incoming)) label(); })
    .observe(startBtn, { childList: true, characterData: true, subtree: true });

  // 받은 대결 링크 안내
  const invite = document.createElement('div');
  invite.className = 'duel-invite'; invite.hidden = true;
  startCard.insertBefore(invite, mode);

  // 시작 버튼: 받은 대결이면 그 문제로 시작 (닉네임 확인은 scoreboard.js가 먼저 함)
  startBtn.addEventListener('click', e => {
    if (!D.incoming) return;
    e.stopImmediatePropagation();
    D.started = true;
    G.startWith(D.pool.map(q => ({ ...q })));
  }, true);
  // '다시 하기'는 대결이 아닌 새 판(대결 모드면 새 대결 만들기)
  $('#btn-again').addEventListener('click', () => {
    document.body.classList.remove('duel-direct');
    if (D.incoming) { D.incoming = false; D.code = null; D.vs = null; history.replaceState(null, '', base()); }
  }, true);

  // ---------- 대결 만들기: 첫 라운드가 그려질 때 문제를 링크로 ----------
  const label0 = $('#round-label');
  if (label0) new MutationObserver(async () => {
    const st = G.state;
    if (!D.active || D.incoming || !st || st.i !== 0 || st.pool === D.made) return;
    D.made = st.pool;
    D.pool = st.pool.map(q => Object.fromEntries(KEEP.filter(k => q[k] !== undefined && q[k] !== null).map(k => [k, q[k]])));
    D.vs = null; D.started = true; D.code = null; D.id = '······';
    openShare('대결 링크 만드는 중…', `친구도 똑같은 아파트 ${D.pool.length}채를 풀게 돼요. 잠시만 기다려 주세요.`, '', '링크 만드는 중…', '바로 시작하기');
    share.querySelector('.duel-send').disabled = true;
    const packed = await pack(D.pool);
    const short = await register(packed);
    if (st.pool !== D.made) return;          // 그 사이 새 판을 시작했으면 무시
    D.code = short || packed; D.id = short || idOf(packed);
    openShare('대결 링크가 만들어졌어요', `이 링크(또는 코드)를 친구에게 보내 주세요. 친구도 똑같은 아파트 ${D.pool.length}채를 풀게 돼요. 끝나면 서로 결과 링크를 주고받으면 점수가 나란히 비교돼요.`, duelLink(), '친구에게 링크 보내기', '바로 시작하기', share.classList.contains('on'));
  }).observe(label0, { childList: true, characterData: true, subtree: true });

  // ---------- 링크 보내기 창 ----------
  const share = document.createElement('div');
  share.className = 'modal duel-share';
  share.setAttribute('role', 'dialog'); share.setAttribute('aria-modal', 'true'); share.setAttribute('aria-label', '링크 보내기');
  share.innerHTML = `<div class="modal-box duel-share-box">
      <p class="duel-code"></p><h3 class="duel-share-title"></h3><p class="duel-share-msg"></p>
      <button type="button" class="duel-send"></button>
      <p class="duel-copied" aria-live="polite"></p>
      <button type="button" class="ghost duel-close"></button></div>`;
  document.body.appendChild(share);
  let shareUrl = '';
  function openShare(title, msg, url, sendText, closeText, show = true) {
    shareUrl = url;
    share.querySelector('.duel-send').disabled = false;
    share.querySelector('.duel-code').textContent = `대결 코드 ${D.id}`;
    share.querySelector('.duel-share-title').textContent = title;
    share.querySelector('.duel-share-msg').textContent = msg;
    share.querySelector('.duel-send').textContent = sendText;
    share.querySelector('.duel-close').textContent = closeText;
    share.querySelector('.duel-copied').textContent = '';
    if (show) share.classList.add('on');
  }
  share.querySelector('.duel-close').addEventListener('click', () => share.classList.remove('on'));
  share.querySelector('.duel-send').addEventListener('click', async () => {
    const text = `집값 관상가 대결! 같은 아파트 ${D.pool.length}채, 누가 시세를 더 잘 맞히나 (코드 ${D.id})`;
    if (navigator.share) {
      try { await navigator.share({ title: '집값 관상가 대결', text, url: shareUrl }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text}\n${shareUrl}`); share.querySelector('.duel-copied').textContent = '링크를 복사했어요. 카톡 대화창에 붙여 넣어 주세요.'; }
    catch (e) { window.prompt('이 링크를 복사해 친구에게 보내 주세요', shareUrl); }
  });

  // ---------- 끝: 내 결과 저장 + 비교 ----------
  const box = document.createElement('div');
  box.id = 'duel-final'; box.hidden = true;
  $('#f-max').insertAdjacentElement('afterend', box);
  window.addEventListener('game:finish', () => {
    const st = G.state;
    if (!D.code || !D.started || !st || st.log.length !== D.pool.length) { box.hidden = true; return; }
    D.started = false;
    const me = { name: myName(), g: st.log.map(r => r.g), at: Date.now() };
    try { localStorage.setItem(LS_RES + D.id, JSON.stringify(me)); } catch (e) {}
    renderCompare(me, D.vs);
  });

  function renderCompare(me, vs) {
    const pool = D.pool;
    const sc = r => r.g.map((g, k) => G.scoreOf(g, pool[k].price));
    const a = sc(me), b = vs ? sc(vs) : null;
    const tA = a.reduce((x, y) => x + y, 0), tB = b ? b.reduce((x, y) => x + y, 0) : 0;
    let head;
    if (!b) head = `<p class="duel-wait">대결 코드 <b>${D.id}</b> · 친구 결과를 기다리는 중이에요.<br>아래 버튼으로 내 결과를 보내면 친구 화면에서 바로 비교돼요.</p>`;
    else {
      const w = tA === tB ? -1 : tA > tB ? 0 : 1;
      head = `<p class="duel-winner">${w < 0 ? '🤝 무승부' : `🏆 <span class="p${w}">${esc(w ? vs.name : me.name)}</span> 승리`}</p>
        <p class="duel-sum"><span class="p0">${esc(me.name)} ${tA.toLocaleString()}점</span> : <span class="p1">${esc(vs.name)} ${tB.toLocaleString()}점</span></p>`;
    }
    const rows = pool.map((q, k) => {
      const win = b ? (a[k] === b[k] ? -1 : a[k] > b[k] ? 0 : 1) : -1;
      return `<tr><td>${k + 1}</td><td>${esc(q.name)}<br><small>${esc(String(q.region || '').split(' ').slice(-2).join(' '))}</small></td><td class="num">${G.won(q.price)}</td>
        <td class="num${win === 0 ? ' won' : ''}">${G.won(me.g[k])}<br><small>${a[k].toLocaleString()}점</small></td>
        ${b ? `<td class="num${win === 1 ? ' won' : ''}">${G.won(vs.g[k])}<br><small>${b[k].toLocaleString()}점</small></td>` : ''}</tr>`;
    }).join('');
    box.innerHTML = `${head}
      <table class="duel-table"><tr><th>#</th><th>아파트</th><th class="num">실제</th><th class="num p0">${esc(me.name)}</th>${b ? `<th class="num p1">${esc(vs.name)}</th>` : ''}</tr>${rows}</table>
      <div class="row duel-btns"><button type="button" class="duel-mine">${b ? '친구에게 내 결과 보내기' : '내 결과 보내기'}</button>
      <button type="button" class="ghost duel-again">대결 링크 다시 보내기</button></div>`;
    box.hidden = false;
    box.querySelector('.duel-mine').addEventListener('click', () => openShare('내 결과 보내기', '이 링크를 받은 친구는 (아직 안 풀었다면 같은 문제를 풀고 나서) 두 사람 점수를 나란히 보게 돼요.', resultLink(me), '결과 링크 보내기', '닫기'));
    box.querySelector('.duel-again').addEventListener('click', () => openShare('대결 링크', '아직 안 푼 친구에게 이 링크를 보내 주세요.', duelLink(), '친구에게 링크 보내기', '닫기'));
  }

  // ---------- 주소에 대결 링크가 있으면 ----------
  (async () => {
    const p = new URLSearchParams(location.search);
    let code = p.get('d');
    if (!code) { setMode(localStorage.getItem(LS_MODE) === 'duel' ? 'duel' : 'solo'); return; }
    let packed = code;
    if (isShort(code)) {
      code = code.toUpperCase();
      startBtn.disabled = true; startBtn.textContent = '대결 문제 불러오는 중…';
      packed = await fetchDuel(code).catch(() => null);
      startBtn.disabled = false;
    }
    try { D.pool = packed ? await unpack(packed) : null; } catch (e) { D.pool = null; }
    if (!Array.isArray(D.pool) || !D.pool.length) {
      setMode('duel');
      $('#region-msg').textContent = isShort(code) ? `대결 코드 ${code.toUpperCase()}를 찾지 못했어요. 코드를 다시 확인해 주세요.` : '대결 링크가 깨졌어요. 친구에게 다시 보내 달라고 해 주세요.';
      return;
    }
    D.code = code; D.id = isShort(code) ? code : idOf(code); D.incoming = true; D.vs = parseResult(p.get('r'));
    setMode('duel');
    if (regions) regions.hidden = true;
    ['#rounds-note', '#big-only-wrap'].forEach(sel => { const el = $(sel); if (el) el.hidden = true; });
    mode.hidden = true;
    invite.hidden = false;
    invite.innerHTML = `<p class="duel-code">대결 코드 ${D.id}</p>
      <p>${D.vs ? `<b class="p1">${esc(D.vs.name)}</b> 님이 결과를 보냈어요. ` : '친구가 대결을 신청했어요. '}같은 아파트 ${D.pool.length}채로 겨뤄요.</p>
      <a class="duel-leave" href="${esc(base())}">대결 말고 혼자 하기</a>`;
    // 이미 이 대결을 풀었으면 바로 비교 화면
    const mine = saved(D.id);
    if (mine) {
      $('#s-final h2').textContent = '대결 결과';
      document.body.classList.add('duel-direct');
      $('#f-max').textContent = '';
      $('#f-table').innerHTML = '';
      const fb = $('#f-board'); if (fb) fb.hidden = true;
      renderCompare(mine, D.vs);
      G.show('s-final');
    }
  })();
})();
