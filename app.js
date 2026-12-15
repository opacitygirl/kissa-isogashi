'use strict';

/* 喫茶 いそがし - 注文ゲーム本体 */

const MENU = [
  { id: 'coffee',   name: 'コーヒー',           icon: '☕', price: 500 },
  { id: 'melon',    name: 'メロンクリームソーダ', icon: '🍈', price: 700 },
  { id: 'tea',      name: '紅茶',               icon: '🫖', price: 550 },
  { id: 'juice',    name: 'オレンジジュース',     icon: '🍊', price: 600 },
  { id: 'napolitan',name: 'ナポリタン',         icon: '🍝', price: 950 },
  { id: 'omurice',  name: 'オムライス',         icon: '🍳', price: 1000 },
  { id: 'sand',     name: 'ミックスサンド',       icon: '🥪', price: 800 },
  { id: 'curry',    name: 'カレーライス',       icon: '🍛', price: 1050 },
  { id: 'chiffon',  name: '黒糖シフォン',       icon: '🍰', price: 650 },
  { id: 'pudding',  name: 'プリン',             icon: '🍮', price: 600 },
  { id: 'parfait',  name: 'チョコパフェ',       icon: '🍨', price: 900 },
  { id: 'toast',    name: '小倉トースト',       icon: '🍞', price: 700 },
];
const MENU_BY_ID = Object.fromEntries(MENU.map((m) => [m.id, m]));

const DIFFICULTIES = {
  yuttari:    { label: 'ゆったり', seats: 4, seconds: 120, patience: [34, 44], spawnEvery: [3.2, 5.2], orderMax: 2 },
  futsuu:     { label: 'ふつう',   seats: 6, seconds: 90,  patience: [26, 36], spawnEvery: [2.4, 4.2], orderMax: 3 },
  ooisogashi: { label: '大忙し',   seats: 8, seconds: 90,  patience: [21, 30], spawnEvery: [1.8, 3.4], orderMax: 3 },
};

// 客タイプ: 忍耐倍率 / チップ倍率 / 注文数
const CUSTOMER_TYPES = [
  { id: 'normal',  label: '',         weight: 55, patienceMul: 1.0,  tipMul: 1.0, orderBonus: 0, face: '🙂' },
  { id: 'regular', label: '常連さん',   weight: 18, patienceMul: 1.45, tipMul: 1.5, orderBonus: 0, face: '😊' },
  { id: 'impatient', label: 'せっかちさん', weight: 15, patienceMul: 0.6, tipMul: 1.8, orderBonus: 0, face: '😤' },
  { id: 'bigeater', label: '大食いさん', weight: 12, patienceMul: 1.1,  tipMul: 1.2, orderBonus: 1, face: '😋' },
];
const HAIR_COLORS = ['#4a2f22', '#222222', '#7a4a21', '#b07d4f', '#888888', '#5b3a6e'];
const SHIRT_COLORS = ['#c96f4a', '#5b8e7d', '#4a6fa5', '#c9a227', '#a55b7d', '#6e7f4f', '#7d5ba6'];

const $ = (id) => document.getElementById(id);
const els = {
  tables: $('tables'), menu: $('menu'), tray: $('tray'),
  orderDetail: $('order-detail'), message: $('message'),
  time: $('hud-time'), score: $('hud-score'), hearts: $('hud-hearts'), combo: $('hud-combo'),
  rush: $('rush-banner'), serve: $('btn-serve'), clear: $('btn-clear'),
  title: $('title-screen'), pause: $('pause-screen'), result: $('result-screen'),
  titleRanking: $('title-ranking'), resultRanking: $('result-ranking'),
};

const state = {
  running: false,
  paused: false,
  difficulty: localStorage.getItem('kissa-difficulty') || 'futsuu',
  rankDifficulty: null,
  sound: localStorage.getItem('kissa-sound') !== 'off',
  seats: [],
  selected: -1,
  tray: [],
  timeLeft: 0,
  score: 0,
  sales: 0,
  hearts: 3,
  combo: 0,
  maxCombo: 0,
  served: 0,
  angry: 0,
  cleaned: 0,
  spawnTimer: 0,
  lastTick: 0,
  submitted: false,
};
if (!DIFFICULTIES[state.difficulty]) state.difficulty = 'futsuu';
state.rankDifficulty = state.difficulty;

const rand = (min, max) => min + Math.random() * (max - min);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const yen = (n) => '¥' + n.toLocaleString('ja-JP');

function setMessage(text) { els.message.textContent = text; }

/* ---------- 音 ---------- */
let audioCtx = null;
function beep(freq, dur = 0.09, type = 'sine', delay = 0) {
  if (!state.sound) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch (_) { /* 音が出なくてもゲームは続く */ }
}
const sfx = {
  tap: () => beep(660, 0.05),
  serve: () => { beep(880, 0.09); beep(1174, 0.12, 'sine', 0.08); },
  wrong: () => beep(196, 0.18, 'square'),
  clean: () => beep(1046, 0.07, 'triangle'),
  sparkle: () => { beep(1318, 0.08, 'triangle'); beep(1568, 0.1, 'triangle', 0.07); },
  angry: () => beep(147, 0.25, 'sawtooth'),
  bell: () => beep(1568, 0.15, 'sine'),
};

/* ---------- ランキングAPI ---------- */
async function fetchRanking(difficulty) {
  const res = await fetch('/api/scores?difficulty=' + encodeURIComponent(difficulty));
  if (!res.ok) throw new Error('ranking fetch failed');
  const data = await res.json();
  return data.scores || [];
}

function renderRanking(listEl, scores, highlightName) {
  listEl.textContent = '';
  if (!scores.length) {
    const li = document.createElement('li');
    li.className = 'rank-empty';
    li.textContent = 'まだ記録がありません。最初の1位になろう！';
    listEl.appendChild(li);
    return;
  }
  scores.forEach((s, i) => {
    const li = document.createElement('li');
    if (highlightName && s.name === highlightName) li.className = 'me';
    const rank = document.createElement('span');
    rank.className = 'r-rank';
    rank.textContent = ['🥇', '🥈', '🥉'][i] || (i + 1) + '位';
    const name = document.createElement('span');
    name.className = 'r-name';
    name.textContent = s.name;
    const score = document.createElement('span');
    score.className = 'r-score';
    score.textContent = Number(s.score).toLocaleString('ja-JP') + '点';
    const sales = document.createElement('span');
    sales.className = 'r-sales';
    sales.textContent = yen(Number(s.sales) || 0);
    const date = document.createElement('span');
    date.className = 'r-date';
    const d = new Date(s.createdAt);
    date.textContent = isNaN(d) ? '' : (d.getMonth() + 1) + '/' + d.getDate();
    li.append(rank, name, score, sales, date);
    listEl.appendChild(li);
  });
}

async function refreshTitleRanking() {
  document.querySelectorAll('[data-rank]').forEach((b) => {
    b.classList.toggle('chosen', b.dataset.rank === state.rankDifficulty);
  });
  try {
    const scores = await fetchRanking(state.rankDifficulty);
    renderRanking(els.titleRanking, scores);
  } catch (_) {
    els.titleRanking.textContent = '';
    const li = document.createElement('li');
    li.className = 'rank-empty';
    li.textContent = 'ランキングを取得できませんでした';
    els.titleRanking.appendChild(li);
  }
}

/* ---------- 席とお客さん ---------- */
function makeOrder(type) {
  const conf = DIFFICULTIES[state.difficulty];
  let count = 1;
  const r = Math.random();
  if (conf.orderMax >= 3) count = r < 0.35 ? 1 : r < 0.75 ? 2 : 3;
  else count = r < 0.55 ? 1 : 2;
  count = Math.min(3, count + type.orderBonus);
  const order = [];
  for (let i = 0; i < count; i++) order.push(pick(MENU).id);
  return order;
}

function pickCustomerType() {
  const total = CUSTOMER_TYPES.reduce((a, t) => a + t.weight, 0);
  let r = Math.random() * total;
  for (const t of CUSTOMER_TYPES) {
    r -= t.weight;
    if (r <= 0) return t;
  }
  return CUSTOMER_TYPES[0];
}

function seatCustomer(seat) {
  const conf = DIFFICULTIES[state.difficulty];
  const type = pickCustomerType();
  const patienceMax = rand(conf.patience[0], conf.patience[1]) * type.patienceMul;
  seat.state = 'waiting';
  seat.type = type;
  seat.order = makeOrder(type);
  seat.patienceMax = patienceMax;
  seat.patience = patienceMax;
  seat.eatTimer = 0;
  seat.dirtyTaps = 0;
  seat.hair = pick(HAIR_COLORS);
  seat.shirt = pick(SHIRT_COLORS);
  sfx.bell();
}

function buildSeats() {
  const conf = DIFFICULTIES[state.difficulty];
  state.seats = [];
  els.tables.textContent = '';
  els.tables.className = 'seats-' + conf.seats;
  for (let i = 0; i < conf.seats; i++) {
    const seat = { index: i, state: 'empty', order: [], patience: 0, patienceMax: 1, eatTimer: 0, dirtyTaps: 0, type: null, hair: '', shirt: '' };
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seat';
    btn.setAttribute('aria-label', (i + 1) + '番の席');
    btn.innerHTML =
      '<span class="chair c1"></span><span class="chair c2"></span>' +
      '<span class="chair c3"></span><span class="chair c4"></span>' +
      '<span class="table-top"></span>';
    btn.addEventListener('click', () => onSeatTap(i));
    seat.el = btn;
    state.seats.push(seat);
    els.tables.appendChild(btn);
  }
}

function floatText(seat, text, color) {
  const span = document.createElement('span');
  span.className = 'float-score';
  span.textContent = text;
  if (color) span.style.color = color;
  seat.el.appendChild(span);
  setTimeout(() => span.remove(), 1150);
}

function renderSeat(seat) {
  const el = seat.el;
  el.classList.toggle('selected', state.selected === seat.index && seat.state === 'waiting');
  el.classList.toggle('dirty', seat.state === 'dirty');
  // 椅子とテーブル以外を描き直す
  el.querySelectorAll('.customer, .bubble, .seat-badge, .seat-state').forEach((n) => n.remove());
  const top = el.querySelector('.table-top');
  top.textContent = '';

  if (seat.state === 'waiting' || seat.state === 'eating') {
    const cust = document.createElement('span');
    cust.className = 'customer' + (seat.state === 'eating' ? ' eating' : '');
    cust.innerHTML =
      '<span class="shoulders"></span>' +
      '<span class="head"><span class="hair"></span><span class="face"></span></span>';
    cust.querySelector('.shoulders').style.background = seat.shirt;
    cust.querySelector('.hair').style.background = seat.hair;
    cust.querySelector('.face').textContent =
      seat.state === 'eating' ? '😋' : seat.patience / seat.patienceMax < 0.3 ? '😠' : seat.type.face;
    el.appendChild(cust);
  }

  if (seat.state === 'waiting') {
    const bubble = document.createElement('span');
    bubble.className = 'bubble';
    if (seat.type.label) {
      const label = document.createElement('div');
      label.className = 'type-label';
      label.textContent = seat.type.label;
      bubble.appendChild(label);
    }
    const icons = document.createElement('div');
    icons.className = 'order-icons';
    icons.textContent = seat.order.map((id) => MENU_BY_ID[id].icon).join('');
    bubble.appendChild(icons);
    const bar = document.createElement('div');
    const ratio = Math.max(0, seat.patience / seat.patienceMax);
    bar.className = 'patience' + (ratio < 0.3 ? ' low' : '');
    const fill = document.createElement('div');
    fill.style.width = Math.round(ratio * 100) + '%';
    bar.appendChild(fill);
    bubble.appendChild(bar);
    el.appendChild(bubble);
    top.textContent = '🍽️';
  } else if (seat.state === 'eating') {
    top.textContent = seat.order.slice(0, 2).map((id) => MENU_BY_ID[id].icon).join('');
    const st = document.createElement('span');
    st.className = 'seat-state';
    st.textContent = '食事中…';
    el.appendChild(st);
  } else if (seat.state === 'dirty') {
    top.textContent = '🍽️💦';
    const badge = document.createElement('span');
    badge.className = 'seat-badge';
    badge.textContent = '片付け！' + '●'.repeat(seat.dirtyTaps);
    el.appendChild(badge);
  } else {
    top.textContent = '🌸';
    const st = document.createElement('span');
    st.className = 'seat-state';
    st.textContent = '空席';
    el.appendChild(st);
  }
}

function renderAllSeats() { state.seats.forEach(renderSeat); }

function renderHud() {
  const t = Math.max(0, Math.ceil(state.timeLeft));
  els.time.textContent = '⏱ ' + t;
  els.time.style.color = t <= 10 && state.running ? '#ff9d9d' : '';
  els.score.textContent = state.score.toLocaleString('ja-JP') + '点';
  els.hearts.textContent = '❤️'.repeat(Math.max(0, state.hearts)) + '🖤'.repeat(Math.max(0, 3 - state.hearts));
  els.combo.textContent = state.combo >= 2 ? state.combo + 'コンボ' : '';
  els.rush.hidden = !(state.running && state.timeLeft <= 30 && state.timeLeft > 0);
}

function renderTray() {
  els.tray.textContent = '';
  if (!state.tray.length) {
    const span = document.createElement('span');
    span.className = 'tray-empty';
    span.textContent = 'トレイは空っぽ';
    els.tray.appendChild(span);
  } else {
    state.tray.forEach((id, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tray-item';
      b.textContent = MENU_BY_ID[id].icon;
      b.title = MENU_BY_ID[id].name + '（タップで戻す）';
      b.setAttribute('aria-label', MENU_BY_ID[id].name + 'をトレイから戻す');
      b.addEventListener('click', () => {
        state.tray.splice(i, 1);
        sfx.tap();
        renderTray();
      });
      els.tray.appendChild(b);
    });
  }
  const seat = state.seats[state.selected];
  if (seat && seat.state === 'waiting') {
    const names = seat.order.map((id) => MENU_BY_ID[id].icon + MENU_BY_ID[id].name).join('、');
    els.orderDetail.textContent = (seat.index + 1) + '番席の注文：' + names;
  } else {
    els.orderDetail.textContent = '席をタップして注文を選んでね';
  }
  els.serve.disabled = !(seat && seat.state === 'waiting' && state.tray.length > 0);
}

/* ---------- 操作 ---------- */
function onSeatTap(index) {
  if (!state.running || state.paused) return;
  const seat = state.seats[index];
  if (seat.state === 'dirty') {
    seat.dirtyTaps -= 1;
    if (seat.dirtyTaps <= 0) {
      seat.state = 'empty';
      seat.order = [];
      state.score += 15;
      state.cleaned += 1;
      floatText(seat, 'ピカピカ！+15点', '#1e8449');
      setMessage((index + 1) + '番席、片付け完了！次のお客さんどうぞ');
      sfx.sparkle();
      state.spawnTimer = Math.min(state.spawnTimer, rand(0.6, 1.6));
    } else {
      floatText(seat, 'ゴシゴシ…', '#8a6844');
      setMessage('あと' + seat.dirtyTaps + '回拭いてね');
      sfx.clean();
    }
    renderSeat(seat);
    renderHud();
    return;
  }
  if (seat.state === 'waiting') {
    state.selected = index;
    sfx.tap();
    setMessage((index + 1) + '番席の注文をトレイにのせよう');
  } else if (seat.state === 'eating') {
    setMessage('食事中だよ。終わったら片付けよう');
  } else {
    setMessage('空席だよ。注文している席を選んでね');
  }
  renderAllSeats();
  renderTray();
}

function onMenuTap(id) {
  if (!state.running || state.paused) return;
  const seat = state.seats[state.selected];
  if (!seat || seat.state !== 'waiting') {
    setMessage('先に注文している席をタップしてね');
    return;
  }
  if (state.tray.length >= 3) {
    setMessage('トレイはいっぱい！タップで戻せるよ');
    return;
  }
  state.tray.push(id);
  sfx.tap();
  renderTray();
}

function sameOrder(a, b) {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((v, i) => v === sortedB[i]);
}

function onServe() {
  if (!state.running || state.paused) return;
  const seat = state.seats[state.selected];
  if (!seat || seat.state !== 'waiting' || !state.tray.length) return;

  if (!sameOrder(state.tray, seat.order)) {
    state.combo = 0;
    seat.patience = Math.max(1, seat.patience - seat.patienceMax * 0.18);
    seat.el.classList.remove('shake');
    void seat.el.offsetWidth;
    seat.el.classList.add('shake');
    setMessage('ちがう！注文をよく見てね（トレイの品はタップで戻せる）');
    sfx.wrong();
    renderSeat(seat);
    renderHud();
    return;
  }

  const sales = seat.order.reduce((sum, id) => sum + MENU_BY_ID[id].price, 0);
  const ratio = Math.max(0, seat.patience / seat.patienceMax);
  const rush = state.timeLeft <= 30;
  let tip = Math.round(sales * 0.3 * ratio * seat.type.tipMul);
  if (rush) tip *= 2;
  state.combo += 1;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  const gained = 100 + seat.order.length * 30 + Math.round(ratio * 100) + (state.combo - 1) * 15 + Math.round(tip / 10);
  state.score += gained;
  state.sales += sales + tip;
  state.served += 1;

  seat.state = 'eating';
  seat.eatTimer = rand(4, 7);
  floatText(seat, '+' + gained + '点' + (tip ? ' チップ' + yen(tip) : ''));
  setMessage('お待たせしました！売上' + yen(sales) + (tip ? '＋チップ' + yen(tip) : ''));
  sfx.serve();

  state.tray = [];
  // 次に待っている席を自動で選ぶ
  const next = state.seats.find((s) => s.state === 'waiting');
  state.selected = next ? next.index : -1;
  renderAllSeats();
  renderTray();
  renderHud();
}

function customerLeavesAngry(seat) {
  state.hearts -= 1;
  state.combo = 0;
  state.angry += 1;
  seat.state = 'dirty';
  seat.dirtyTaps = 1;
  seat.order = [];
  if (state.selected === seat.index) {
    state.selected = -1;
    state.tray = [];
  }
  floatText(seat, '帰っちゃった…', '#c0392b');
  setMessage('お客さんが怒って帰っちゃった。席を片付けよう');
  sfx.angry();
  renderSeat(seat);
  renderTray();
  renderHud();
  if (state.hearts <= 0) endGame(true);
}

/* ---------- ゲーム進行 ---------- */
function tick(now) {
  if (!state.running) return;
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - state.lastTick) / 1000 || 0);
  state.lastTick = now;
  if (state.paused) return;

  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    renderHud();
    endGame(false);
    return;
  }

  // 来店
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const conf = DIFFICULTIES[state.difficulty];
    state.spawnTimer = rand(conf.spawnEvery[0], conf.spawnEvery[1]);
    const empty = state.seats.filter((s) => s.state === 'empty');
    if (empty.length) {
      const seat = pick(empty);
      seatCustomer(seat);
      if (state.selected === -1) state.selected = seat.index;
      renderSeat(seat);
      renderTray();
    }
  }

  for (const seat of state.seats) {
    if (seat.state === 'waiting') {
      seat.patience -= dt;
      if (seat.patience <= 0) {
        customerLeavesAngry(seat);
        if (!state.running) return;
      } else {
        renderSeat(seat);
      }
    } else if (seat.state === 'eating') {
      seat.eatTimer -= dt;
      if (seat.eatTimer <= 0) {
        seat.state = 'dirty';
        seat.dirtyTaps = 2;
        setMessage((seat.index + 1) + '番席のお客さんが帰ったよ。片付けよう！');
        renderSeat(seat);
      }
    }
  }
  renderHud();
}

function startGame() {
  const conf = DIFFICULTIES[state.difficulty];
  state.running = true;
  state.paused = false;
  state.selected = -1;
  state.tray = [];
  state.timeLeft = conf.seconds;
  state.score = 0;
  state.sales = 0;
  state.hearts = 3;
  state.combo = 0;
  state.maxCombo = 0;
  state.served = 0;
  state.angry = 0;
  state.cleaned = 0;
  state.submitted = false;
  buildSeats();
  // 開店直後から数席に座ってもらう
  const initial = Math.max(2, conf.seats - 2);
  for (let i = 0; i < initial; i++) seatCustomer(state.seats[i]);
  state.selected = 0;
  state.spawnTimer = rand(2, 3.5);
  els.title.hidden = true;
  els.result.hidden = true;
  els.pause.hidden = true;
  setMessage('いらっしゃいませ！注文をさばこう');
  renderAllSeats();
  renderTray();
  renderHud();
  state.lastTick = performance.now();
  requestAnimationFrame(tick);
}

function resultTitleText() {
  const s = state.score;
  if (state.hearts <= 0) return '早じまい…でもおつかれさま';
  if (s >= 6000) return '伝説のマスター';
  if (s >= 4500) return '行列のできる喫茶店';
  if (s >= 3200) return '常連さんに愛される店';
  if (s >= 2000) return 'なかなかの腕前';
  if (s >= 1000) return '修行中の店員さん';
  return 'のんびり営業でした';
}

function endGame(early) {
  if (!state.running) return;
  state.running = false;
  state.paused = false;
  els.pause.hidden = true;
  const total = state.served + state.angry;
  const satisfaction = total ? Math.round((state.served / total) * 100) : 100;
  $('result-heading').textContent = early ? '早じまい…' : '閉店！おつかれさま';
  $('result-title').textContent = '称号：' + resultTitleText();
  $('result-stats').innerHTML =
    '<div><dt>スコア</dt><dd>' + state.score.toLocaleString('ja-JP') + '点</dd></div>' +
    '<div><dt>売上（チップ込み）</dt><dd>' + yen(state.sales) + '</dd></div>' +
    '<div><dt>最大コンボ</dt><dd>' + state.maxCombo + '</dd></div>' +
    '<div><dt>満足度</dt><dd>' + satisfaction + '%</dd></div>' +
    '<div><dt>提供したお客さん</dt><dd>' + state.served + '人</dd></div>' +
    '<div><dt>片付けた席</dt><dd>' + state.cleaned + '席</dd></div>';
  $('result-rank-diff').textContent = DIFFICULTIES[state.difficulty].label;
  const nameInput = $('player-name');
  nameInput.value = localStorage.getItem('kissa-name') || '';
  $('btn-submit-score').disabled = false;
  $('submit-note').textContent = '';
  els.result.hidden = false;
  renderHud();
  fetchRanking(state.difficulty)
    .then((scores) => renderRanking(els.resultRanking, scores))
    .catch(() => renderRanking(els.resultRanking, []));
  sfx.bell();
}

/* ---------- 初期化とボタン ---------- */
function buildMenu() {
  els.menu.textContent = '';
  for (const item of MENU) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    b.setAttribute('aria-label', item.name + ' ' + yen(item.price));
    const icon = document.createElement('span');
    icon.className = 'mi-icon';
    icon.textContent = item.icon;
    const name = document.createElement('span');
    name.className = 'mi-name';
    name.textContent = item.name;
    const price = document.createElement('span');
    price.className = 'mi-price';
    price.textContent = yen(item.price);
    b.append(icon, name, price);
    b.addEventListener('click', () => onMenuTap(item.id));
    els.menu.appendChild(b);
  }
}

function refreshDifficultyButtons() {
  document.querySelectorAll('[data-difficulty]').forEach((b) => {
    b.classList.toggle('chosen', b.dataset.difficulty === state.difficulty);
  });
}

function refreshSoundButton() {
  $('btn-sound').textContent = state.sound ? '🔊' : '🔇';
}

document.querySelectorAll('[data-difficulty]').forEach((b) => {
  b.addEventListener('click', () => {
    state.difficulty = b.dataset.difficulty;
    localStorage.setItem('kissa-difficulty', state.difficulty);
    state.rankDifficulty = state.difficulty;
    refreshDifficultyButtons();
    refreshTitleRanking();
    sfx.tap();
  });
});
document.querySelectorAll('[data-rank]').forEach((b) => {
  b.addEventListener('click', () => {
    state.rankDifficulty = b.dataset.rank;
    refreshTitleRanking();
  });
});

$('btn-start').addEventListener('click', startGame);
$('btn-again').addEventListener('click', startGame);
$('btn-to-title').addEventListener('click', () => {
  els.result.hidden = true;
  els.title.hidden = false;
  state.rankDifficulty = state.difficulty;
  refreshTitleRanking();
});
els.serve.addEventListener('click', onServe);
els.clear.addEventListener('click', () => {
  state.tray = [];
  sfx.tap();
  renderTray();
});
$('btn-sound').addEventListener('click', () => {
  state.sound = !state.sound;
  localStorage.setItem('kissa-sound', state.sound ? 'on' : 'off');
  refreshSoundButton();
  sfx.tap();
});
$('btn-pause').addEventListener('click', () => {
  if (!state.running) return;
  state.paused = true;
  els.pause.hidden = false;
});
$('btn-resume').addEventListener('click', () => {
  state.paused = false;
  els.pause.hidden = true;
  state.lastTick = performance.now();
});
$('btn-quit').addEventListener('click', () => {
  state.running = false;
  state.paused = false;
  els.pause.hidden = true;
  els.title.hidden = false;
  refreshTitleRanking();
});

$('score-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (state.submitted) return;
  const name = $('player-name').value.trim().slice(0, 12) || '名無しさん';
  localStorage.setItem('kissa-name', name);
  const btn = $('btn-submit-score');
  const note = $('submit-note');
  btn.disabled = true;
  note.textContent = '送信中…';
  try {
    const res = await fetch('/api/scores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        score: state.score,
        sales: state.sales,
        difficulty: state.difficulty,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '送信に失敗しました');
    state.submitted = true;
    note.textContent = '🎉 ' + DIFFICULTIES[state.difficulty].label + 'で ' + data.rank + '位にランクイン！';
    renderRanking(els.resultRanking, data.scores || [], name);
    sfx.sparkle();
  } catch (err) {
    btn.disabled = false;
    note.textContent = '送れなかった…（' + err.message + '）もう一度試してね';
  }
});

// キーボード: 1〜8で席選択、Enterで提供、Backspaceでトレイを空に
document.addEventListener('keydown', (e) => {
  if (!state.running || state.paused) return;
  if (e.key >= '1' && e.key <= '8') {
    const i = Number(e.key) - 1;
    if (state.seats[i]) onSeatTap(i);
  } else if (e.key === 'Enter') {
    onServe();
  } else if (e.key === 'Backspace') {
    state.tray = [];
    renderTray();
  }
});

buildMenu();
buildSeats();
refreshDifficultyButtons();
refreshSoundButton();
renderAllSeats();
renderTray();
renderHud();
refreshTitleRanking();
