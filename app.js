/* Chess opening trainer. Plain JavaScript, no libraries.
   engine.js   the rules of chess and a small fallback engine (window.Chess)
   book.json   every book position: [games, ECO code, name, "move,games,White %,next position,flags ..."]
   lessons.json  openings, lines, the reason for each move, and what each choice is about */
{
const $ = i => document.getElementById(i), C = window.Chess;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const wait = ms => new Promise(r => setTimeout(r, ms));
const store = { get(k) { try { return JSON.parse(localStorage.getItem('oco.' + k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('oco.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const LEVEL = { 1: { name: 'Beginner', ply: 12, say: 'Tests cover the first 6 moves of the simplest lines. Chess terms are underlined; tap one to see what it means.' }, 2: { name: 'Club player', ply: 20, say: 'Tests cover the first 10 moves and add the main variations.' }, 3: { name: 'Advanced', ply: 99, say: 'Tests cover every line in full, with win rates shown.' } };

/* ---------- the book ---------- */
let raw = [], O = [], NOTE = {}, FORK = {}, META = {}; const cache = [];
const STAT = 1, TAUGHT = 2, NAMED = 4, SHAKY = 8;
function node(i) {
  if (i === undefined || i < 0) return null; if (cache[i]) return cache[i]; const r = raw[i];
  return cache[i] = { total: r[0], eco: r[1], name: r[2], e: r[3] ? r[3].split(' ').map(x => { const p = x.split(','); return { u: p[0], n: +p[1], w: +p[2], c: +p[3], f: +p[4] }; }) : [] };
}
const edge = (i, u) => { const n = node(i); return n && n.e.find(x => x.u === u); };
const good = i => { const n = node(i); return n ? n.e.filter(x => !(x.f & SHAKY)) : []; };
const key = () => C.fen().split(' ', 3).join(' ');
let keys = null, parent = null;
function links() { if (parent) return parent; parent = new Array(raw.length).fill(null); parent[0] = [-1, '']; const q = [0]; for (let h = 0; h < q.length; h++) for (const x of node(q[h]).e) if (!parent[x.c]) { parent[x.c] = [q[h], x.u]; q.push(x.c); } return parent; }
const pathTo = i => { const P = links(), o = []; while (i > 0) { o.unshift(P[i][1]); i = P[i][0]; } return o; };
async function indexKeys() { /* finds a book position again after the moves came in another order */
  const m = new Map(), q = [[0, START]], seen = new Uint8Array(raw.length); seen[0] = 1;
  for (let h = 0; h < q.length;) { const keep = C.fen(), end = performance.now() + 7; while (h < q.length && performance.now() < end) { const [i, f] = q[h++]; C.load(f); m.set(key(), i); for (const x of node(i).e) if (!seen[x.c]) { seen[x.c] = 1; const mv = C.fromUci(x.u); C.make(mv); q.push([x.c, C.fen()]); C.unmake(); } } C.load(keep); await wait(4); }
  keys = m;
}
const pct = (x, n) => n.total ? x.n / n.total * 100 : 0;
const share = v => v >= 1 ? Math.round(v) + '%' : v > 0 ? 'under 1%' : '0%';
const num = (p, san) => (p >> 1) + 1 + (p & 1 ? '...' : '.') + san;

/* ---------- what is remembered ----------
   log: every event ever, never trimmed. k 'a' an answer (i move id, o opening, r 1, .5 or 0), 'n' a name-the-opening answer,
   'L' a lesson finished, 'g' a game (side, opening, moves, status of each move). */
const dev = store.get('dev') || Math.random().toString(36).slice(2, 8); store.set('dev', dev);
let log = store.get('log') || [], prefs = Object.assign({ lv: 1, side: 'all', kind: 'next', scope: 'auto', mode: 'any', op: 'italian', line: 'all', play: 'w', vary: 'mix', str: 1, reset: 0 }, store.get('prefs') || {}), localOK = true, cloud = null, sent = {}, busy = false, dirty = false;
const GAP = [0, 1, 3, 7, 16, 35, 80], DAY = 864e5; let mem = new Map(), doneL = new Set();
function digest() { mem = new Map(); doneL = new Set(); for (const e of log) if (e.k === 'a') take(e); else if (e.k === 'L') doneL.add(e.o + '|' + e.l); }
function take(e) { let m = mem.get(e.i); if (!m) mem.set(e.i, m = { box: 0, due: 0, n: 0, right: 0 }); m.n++; if (e.r === 1) { m.right++; if (e.t >= m.due) m.box = Math.min(6, m.box + 1); m.due = Math.max(m.due, e.t + GAP[m.box] * DAY - 36e5 * 4); } else if (e.r) { m.due = e.t + DAY * .8; m.box = Math.max(1, m.box); } else { m.box = 0; m.due = e.t; } }
function add(e) { e.t = Date.now(); while (log.some(x => x.t === e.t)) e.t++; e.d = dev; log.push(e); if (e.k === 'a') take(e); if (e.k === 'L') doneL.add(e.o + '|' + e.l); keep(); }
function keep() { localOK = store.set('log', log) && store.set('prefs', prefs); push(); saySave(); }
async function push() {
  if (!cloud) return; if (busy) { dirty = true; return; } busy = true;
  try { do { dirty = false; const mine = log.filter(e => e.d === dev); for (let k = 0; k * 100 < mine.length; k++) { const part = mine.slice(k * 100, k * 100 + 100), id = 'log-' + dev + '-' + k, tag = part.length + ':' + part[part.length - 1].t; if (sent[id] !== tag) { await cloud.doc(id).set({ e: part }); sent[id] = tag; } } const pt = JSON.stringify(prefs); if (sent.prefs !== pt) { await cloud.doc('prefs').set(JSON.parse(pt)); sent.prefs = pt; } } while (dirty); cloud.ok = true; } catch (e) { cloud.ok = false; }
  busy = false; saySave();
}
async function link() {
  if (!window.claude || !window.claude.use) return;
  const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]), id = user && await user.id(); if (!db || !id) return;
  const col = db.collection('data/users/' + id); let docs; try { docs = (await col.get()).docs; } catch (e) { return; }
  const have = new Set(log.map(e => e.t)), fresh = !log.length;
  for (const d of docs) { const v = d.data(); if (d.id === 'prefs') { if ((v.reset || 0) > (prefs.reset || 0)) prefs.reset = v.reset; if (fresh && LEVEL[v.lv]) prefs.lv = v.lv; } else for (const e of v.e || []) if (!have.has(e.t)) { have.add(e.t); log.push({ ...e }); } }
  log = log.filter(e => e.t > (prefs.reset || 0)).sort((a, b) => a.t - b.t); cloud = { doc: x => col.doc(x), col, ok: true }; digest(); keep(); if (view === 'learn') drawHome(); if (view === 'test') drawTest(); if (view === 'play') drawPlay();
}
function saySave() { $('save').textContent = cloud && cloud.ok ? 'Your progress is saved to your Claude account, private to you.' : localOK ? 'Your progress is saved in this browser on this device only.' : 'This browser is blocking storage, so progress will be lost when you close the page.'; }

/* ---------- Stockfish: judges moves that aren't book, and plays on when the book ends ---------- */
const SF = { state: 'loading', jobs: [], cur: null };
function sfStart() {
  let w; const url = new URL('stockfish.js', document.baseURI).href, wasm = encodeURIComponent(new URL('stockfish.wasm', document.baseURI).href);
  const hook = x => { w = x; w.onmessage = e => sfLine(String(e.data)); w.postMessage('uci'); w.postMessage('setoption name Hash value 16'); w.postMessage('isready'); SF.w = w; };
  const viaText = () => fetch('stockfish.js').then(r => r.text()).then(t => { hook(new Worker(URL.createObjectURL(new Blob([t], { type: 'text/javascript' })) + '#' + wasm)); w.onerror = sfOff; }).catch(sfOff);
  try { hook(new Worker(url + '#' + wasm)); w.onerror = () => { if (SF.state === 'loading') { w.terminate(); viaText(); } else sfOff(); }; } catch (e) { viaText(); }
  setTimeout(() => SF.state === 'loading' && sfOff(), 25000);
}
function sfOff() { if (SF.state === 'off') return; SF.state = 'off'; for (const j of [SF.cur, ...SF.jobs]) j && j.done(null); SF.cur = null; SF.jobs = []; saySF(); }
function sfLine(l) {
  if (l === 'readyok') { SF.state = 'on'; saySF(); sfNext(); return; } const j = SF.cur; if (!j) return;
  const m = l.match(/ score (cp|mate) (-?\d+).* pv (\S+)/); if (m && !/(upper|lower)bound/.test(l)) j.r = { m: m[3], mate: m[1] === 'mate' ? +m[2] : 0, s: m[1] === 'mate' ? (m[2] > 0 ? 20000 - m[2] : -20000 - m[2]) : +m[2] };
  if (l.startsWith('bestmove')) { SF.cur = null; const b = l.split(' ')[1]; j.done(b && b !== '(none)' ? { ...(j.r || { s: 0 }), m: b } : { m: '', s: j.r ? j.r.s : 0, over: true }); sfNext(); }
}
function sfNext() { if (SF.cur || SF.state !== 'on' || !SF.jobs.length) return; const j = SF.cur = SF.jobs.shift(), w = SF.w; w.postMessage('setoption name UCI_LimitStrength value ' + !!j.elo); if (j.elo) w.postMessage('setoption name UCI_Elo value ' + j.elo); w.postMessage('position fen ' + j.fen); w.postMessage('go ' + (j.elo ? 'movetime 500' : 'nodes ' + (j.nodes || 200000)) + (j.only ? ' searchmoves ' + j.only.join(' ') : '')); }
const sf = (fen, o) => new Promise(done => { if (SF.state === 'off') return done(null); SF.jobs.push({ fen, ...o, done }); sfNext(); });
const ELO = { 1: 1320, 2: 1700, 3: 2200 };
function saySF() { $('asf').textContent = SF.state === 'on' ? 'Running on your device. It judges any move you play outside the book and takes over when the book ends. Gentle, Club and Strong set it to 1320, 1700 and 2200 on its own strength scale, which may not match your rating app.' : SF.state === 'off' ? 'It could not load here, so a much simpler built-in engine plays after the book and moves outside the book get no verdict.' : 'Loading\u2026'; }

/* ---------- reasons ---------- */
const WORD = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
function auto(fen, u) { /* a plain description worked out from the position, used where nothing was written */
  const back = C.fen(); C.load(fen); const m = C.fromUci(u); if (!m) { C.load(back); return ''; } const a = m & 127, b = m >> 7 & 127, fl = m >> 21, t = C.bd[a] & 7, cap = fl === 1 ? 1 : C.bd[b] & 7, us = C.side, home = us ? 7 : 0, f = b & 7, r = us ? 7 - (b >> 4) : b >> 4; let s;
  if (fl === 2) s = b > a ? 'Castles short, bringing the king to safety and a rook toward the center' : 'Castles long, which puts a rook on the d-file right away';
  else if (cap) s = `Takes the ${WORD[cap]} on ${C.sqName(b)}`;
  else if (t === 1) s = (f === 3 || f === 4) && r >= 3 ? 'Takes space in the center' : (f === 2 || f === 5) && r >= 3 ? 'Challenges the center from the side' : f > 1 && f < 6 ? 'Supports the center and opens a line for a piece' : f === 1 || f === 6 ? (r === 2 ? 'Makes room for a bishop on the long diagonal' : 'Gains space on the wing') : 'A small pawn move that controls a side square';
  else if ((t === 2 || t === 3) && a >> 4 === home) s = `Develops the ${WORD[t]}`; else s = `Moves the ${WORD[t]} to ${C.sqName(b)}`;
  C.make(m);
  if (C.inCheck()) s += ' with check'; else { C.pass(); const hit = C.legal().filter(x => (x & 127) === b && x >> 14 & 15).map(x => x >> 7 & 127).filter(q => (C.bd[q] & 7) > 1).sort((x, y) => (C.bd[y] & 7) - (C.bd[x] & 7)); if (hit.length) s += ` and attacks the ${WORD[C.bd[hit[0]] & 7]} on ${C.sqName(hit[0])}`; C.unpass(); }
  C.load(back); return s + '.';
}
const TERM = { 'long diagonal': 'One of the two longest diagonals, a1 to h8 or h1 to a8. A bishop there reaches across the whole board.', 'tempo': 'One move\u2019s worth of time. You gain a tempo when your move forces your opponent to spend theirs answering it.', 'gain of time': 'Your move makes a threat, so your opponent has to spend a move answering it.', 'gains time': 'Your move makes a threat, so your opponent has to spend a move answering it.', 'pins': 'A pinned piece can\u2019t move without exposing a more valuable piece behind it.', 'pin': 'A pinned piece can\u2019t move without exposing a more valuable piece behind it.', 'fork': 'One piece attacks two things at once.', 'isolated pawn': 'A pawn with no friendly pawns on the files next to it. It gives active pieces but needs guarding.', 'doubled pawns': 'Two pawns of the same color on one file. They can\u2019t protect each other.', 'bishop pair': 'Having both bishops when your opponent doesn\u2019t. They cover squares of both colors, which helps in open positions.', 'two bishops': 'Having both bishops when your opponent doesn\u2019t. They cover squares of both colors, which helps in open positions.', 'majority': 'More pawns than your opponent on one side of the board. It can become a passed pawn later.', 'castle long': 'Castling on the queen\u2019s side, written O-O-O.', 'castling long': 'Castling on the queen\u2019s side, written O-O-O.', 'castles short': 'Castling on the king\u2019s side, written O-O.', 'castle short': 'Castling on the king\u2019s side, written O-O.', 'open file': 'A file with no pawns on it. Rooks love these.', 'half-open file': 'A file where only your opponent has a pawn. Your rook can press on it.', 'initiative': 'Making threats that keep your opponent busy answering.', 'develops': 'Development means bringing pieces off the back row to useful squares.', 'development': 'Bringing pieces off the back row to useful squares.', 'gambit': 'Offering a pawn or more in the opening in return for time or activity.', 'discovered attack': 'Moving one piece uncovers an attack from another piece behind it.', 'discovered check': 'Moving one piece uncovers a check from another piece behind it.', 'chain': 'Pawns linked diagonally, each guarding the next. The rearmost pawn is the weak point.', 'break': 'A pawn move that attacks the opponent\u2019s pawns to open lines.', 'bind': 'A grip on key squares that stops your opponent\u2019s freeing moves.', 'center': 'The squares e4, d4, e5 and d5. Pieces near them reach the most squares.', 'space': 'How much room your pawns give your pieces behind them.', 'tension': 'Pawns or pieces that could capture each other but haven\u2019t yet.', 'opposite-side castling': 'One king goes to each side, so both players can attack with pawns freely.' };
const TRE = new RegExp('\\b(' + Object.keys(TERM).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'i');
function words(t) { if (prefs.lv > 1) return esc(t); const m = t.match(TRE); if (!m) return esc(t); const i = m.index; return esc(t.slice(0, i)) + `<button class="gl" data-gl="${esc(m[1].toLowerCase())}">${esc(m[0])}</button>` + esc(t.slice(i + m[0].length)); }
function leads(i, u) { /* the named opening that most real games reach next, following the most played moves */
  let x = edge(i, u); if (!x) return ''; const c = node(x.c); if (c.name) return ''; let n = x.c; for (let k = 0; k < 8; k++) { const e = good(n)[0]; if (!e || !e.n) return ''; n = e.c; const d = node(n); if (d.name) return ` Most often leads to the ${d.name}.`; } return '';
}
const reason = (i, u, fen) => NOTE[i + '|' + u] ? { t: NOTE[i + '|' + u] } : { t: auto(fen, u) + leads(i, u), auto: true };
const whyHTML = r => r.t ? `<p class="why">${words(r.t)}</p>` + (r.auto ? '<p class="auto small">Automatic note. No written explanation for this move yet.</p>' : '') : '';

/* ---------- the board ---------- */
const B = $('board'), sqs = {}, at = {}; let flip = false, sel = null, dots = [], onMove = null;
for (let i = 0; i < 64; i++) { const b = document.createElement('button'); b.type = 'button'; if ((i + (i >> 3)) % 2) b.className = 'k'; b.dataset.i = i; B.append(b); }
B.insertAdjacentHTML('beforeend', '<svg id="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>');
const cells = [...B.querySelectorAll('button')];
const idxOf = s => flip ? (s >> 4) * 8 + 7 - (s & 7) : (7 - (s >> 4)) * 8 + (s & 7), sqAt = i => flip ? (i >> 3) * 16 + 7 - (i & 7) : (7 - (i >> 3)) * 16 + (i & 7);
const svgPiece = p => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'pc ' + (p >> 3 ? 'B' : 'W')); s.innerHTML = '<use href="#p' + (p & 7) + '"/>'; return s; };
function place(el, s) { const i = idxOf(s); el.style.transform = `translate(${(i & 7) * 100}%,${(i >> 3) * 100}%)`; }
function orient(f) { flip = f; cells.forEach((b, i) => { const s = sqAt(i); b.innerHTML = (!(i & 7) ? '<i class="r">' + ((s >> 4) + 1) + '</i>' : '') + (i >= 56 ? '<i class="f">' + 'abcdefgh'[s & 7] + '</i>' : ''); sqs[s] = b; }); }
function setup() { for (const k in at) { at[k].remove(); delete at[k]; } for (let s = 0; s < 120; s++) if (!(s & 0x88) && C.bd[s]) { const el = svgPiece(C.bd[s]); place(el, s); B.append(el); at[s] = el; } label(); }
function label() { for (let s = 0; s < 120; s++) { if (s & 0x88) continue; const p = C.bd[s], b = sqs[s]; b.setAttribute('aria-label', C.sqName(s) + (p ? ', ' + (p >> 3 ? 'black ' : 'white ') + WORD[p & 7] : '')); b.classList.toggle('mine', !!onMove && !!p && p >> 3 === C.side); } }
function glide(m) {
  const a = m & 127, b = m >> 7 & 127, fl = m >> 21, el = at[a]; if (!el) return setup(); const gone = fl === 1 ? (b > a ? b - 16 : b + 16) : b;
  if (at[gone] && gone !== a) { at[gone].remove(); delete at[gone]; } delete at[a]; at[b] = el; el.classList.remove('lift'); void el.getBoundingClientRect(); place(el, b);
  if (fl === 2) { const ra = b > a ? b + 1 : b - 2, rb = b > a ? b - 1 : b + 1, r = at[ra]; delete at[ra]; at[rb] = r; place(r, rb); }
  if (m >> 18 & 7) el.innerHTML = '<use href="#p' + (m >> 18 & 7) + '"/>'; label();
}
function mark(cls, list) { cells.forEach(b => b.classList.remove(cls)); for (const s of list) sqs[s].classList.add(cls); }
const markMove = u => mark('hl', u ? [C.sqFrom(u.slice(0, 2)), C.sqFrom(u.slice(2, 4))] : []);
function arrow(u, color) { const P = s => { const i = idxOf(C.sqFrom(s)); return [(i & 7) + .5, (i >> 3) + .5]; }; if (!u) { $('arrows').innerHTML = ''; return; } const [x, y] = P(u.slice(0, 2)), [X, Y] = P(u.slice(2, 4)), d = Math.hypot(X - x, Y - y), c = (X - x) / d, s = (Y - y) / d, e = d - .42; $('arrows').innerHTML = `<path d="M${x + c * .3} ${y + s * .3}L${x + c * e} ${y + s * e}" stroke="${color || '#0a7a52'}" stroke-width=".17" opacity=".9"/><path d="M${X - c * .08} ${Y - s * .08}L${x + c * e - s * .27} ${y + s * e + c * .27}L${x + c * e + s * .27} ${y + s * e - c * .27}Z" fill="${color || '#0a7a52'}" opacity=".9"/>`; }
function pick(s) { sel = s; mark('sel', s === null ? [] : [s]); mark('dot', []); mark('take', []); dots = []; if (s === null) return; for (const m of C.legal()) if ((m & 127) === s) { const t = m >> 7 & 127; dots.push(t); sqs[t].classList.add(C.bd[t] || m >> 21 === 1 ? 'take' : 'dot'); } }
let drag = null;
B.addEventListener('pointerdown', e => {
  const b = e.target.closest('#board>button'); if (!b || !onMove) return; const s = sqAt(+b.dataset.i), p = C.bd[s];
  if (sel !== null && dots.includes(s)) { const a = sel; pick(null); tryMove(a, s); return; }
  if (p && p >> 3 === C.side) { const was = sel === s; pick(s); drag = { s, x: e.clientX, y: e.clientY, on: false, was, id: e.pointerId }; try { B.setPointerCapture(e.pointerId); } catch (x) {} } else pick(null);
});
B.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.on && Math.hypot(dx, dy) < 7) return;
  drag.on = true; const el = at[drag.s], r = B.getBoundingClientRect(), c = r.width / 8; if (!el) return; el.classList.add('lift'); el.style.transform = `translate(${e.clientX - r.left - c / 2}px,${e.clientY - r.top - c * (e.pointerType === 'touch' ? .95 : .5)}px)`;
});
function drop(e) {
  if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null; if (!d.on) { if (d.was) pick(null); return; }
  const r = B.getBoundingClientRect(), f = Math.floor((e.clientX - r.left) / r.width * 8), k = Math.floor((e.clientY - r.top) / r.height * 8), el = at[d.s], t = f >= 0 && f < 8 && k >= 0 && k < 8 && e.type !== 'pointercancel' ? sqAt(k * 8 + f) : -1;
  if (dots.includes(t)) { pick(null); tryMove(d.s, t); } else if (el) { el.classList.remove('lift'); place(el, d.s); if (t !== d.s) pick(null); }
}
B.addEventListener('pointerup', drop); B.addEventListener('pointercancel', drop);
B.addEventListener('click', e => { if (e.detail) return; const b = e.target.closest('#board>button'); if (!b || !onMove) return; const s = sqAt(+b.dataset.i); if (sel !== null && dots.includes(s)) { const a = sel; pick(null); tryMove(a, s); } else if (C.bd[s] && C.bd[s] >> 3 === C.side) pick(sel === s ? null : s); else pick(null); });
function tryMove(a, b) {
  const ms = C.legal().filter(m => (m & 127) === a && (m >> 7 & 127) === b), go = m => { const f = onMove; if (f) f(C.uci(m)); }; if (!ms.length) return; if (ms.length === 1) return go(ms[0]);
  const box = document.createElement('div'), row = document.createElement('div'); box.id = 'promo'; box.append(row);
  for (const t of [5, 4, 3, 2]) { const m = ms.find(x => (x >> 18 & 7) === t), q = document.createElement('button'); q.setAttribute('aria-label', 'Promote to ' + WORD[t]); q.append(svgPiece(C.side << 3 | t)); q.onclick = e => { e.stopPropagation(); box.remove(); go(m); }; row.append(q); }
  box.onclick = () => { box.remove(); at[a].classList.remove('lift'); place(at[a], a); }; B.append(box); row.firstChild.focus();
}
function mini(fen, black) { /* a small still picture of a position */
  let s = '', q = ''; for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2) q += `M${f} ${r}h1v1h-1z`; let r = 0, f = 0;
  for (const c of fen.split(' ')[0]) { if (c === '/') { r++; f = 0; } else if (c > '0' && c < '9') f += +c; else { const x = black ? 7 - f : f, y = black ? 7 - r : r, lo = c.toLowerCase(); s += `<use href="#p${' pnbrqk'.indexOf(lo)}" class="${c === lo ? 'B' : 'W'}" x="${x}" y="${y}" width="1" height="1"/>`; f++; } }
  return `<svg class="mini" viewBox="0 0 8 8" aria-hidden="true"><path class="q" d="${q}"/>${s}</svg>`;
}

/* ---------- a line of moves on the board ----------
   S.mv[i] = { u, san, n, st }: n is the book position before the move (-1 outside the book), st how it counted. S.node = position after the last move. */
let S = { mv: [], fens: [START], nodes: [0], at: 0 }, run = 0;
function fresh() { run++; S = { mv: [], fens: [START], nodes: [0], at: 0 }; pick(null); arrow(); onMove = null; }
function append(u, st) {
  const i = S.mv.length, fen = S.fens[i], n = S.nodes[i]; C.load(fen); const m = C.fromUci(u); if (!m) return null; const san = C.san(m); C.make(m); const x = edge(n, u); let to = x ? x.c : -1; if (to < 0 && keys) { const k = keys.get(key()); if (k !== undefined) to = k; }
  S.mv.push({ u, san, n, st: st || (x && !(x.f & SHAKY) ? 'b' : 'x') }); S.fens.push(C.fen()); S.nodes.push(to); return S.mv[i];
}
function cut(n) { S.mv.length = n; S.fens.length = S.nodes.length = n + 1; }
function show(i, still) { /* puts the board at move i, sliding when it is one step ahead */
  const step = !still && i === S.at + 1; pick(null); arrow(); if (step) { C.load(S.fens[i - 1]); const m = C.fromUci(S.mv[i - 1].u); C.make(m); glide(m); C.load(S.fens[i]); label(); } else { C.load(S.fens[i]); setup(); }
  S.at = i; markMove(i ? S.mv[i - 1].u : ''); strip(); title();
}
function nameAt(i) { for (; i >= 0; i--) { const n = node(S.nodes[i]); if (n && n.name) return n; } return null; }
function title(force) { const n = nameAt(S.at); $('ttl').textContent = force || (n ? n.name : S.title || 'Starting position'); $('eco').textContent = force ? '' : n ? n.eco : ''; }
function strip() { const extra = S.total ? Math.max(0, S.total - S.mv.length) : 0; $('strip').innerHTML = S.mv.map((m, i) => `<button data-at="${i + 1}" class="${m.st === 'x' || m.st === 'l' ? 'x' : m.st === 'f' ? 'f' : i % 2 ? '' : 'w'}${i + 1 === S.at ? ' at' : ''}" aria-label="${esc(num(i, m.san))}" tabindex="-1"></button>`).join('') + '<button class="t" tabindex="-1" aria-hidden="true" disabled></button>'.repeat(extra); }
const say = (b, s, c) => { $('big').textContent = b; $('sub').textContent = s || ''; $('say').className = c || ''; };
let acts = [];
function ctl(list, four) { acts = list.filter(Boolean); $('ctl').innerHTML = `<div class="${four ? 'four' : 'row'}">` + acts.map((a, i) => `<button class="btn ${a.c || ''}" data-c="${i}" ${a.off ? 'disabled' : ''} ${a.l ? `aria-label="${esc(a.l)}"` : ''}>${esc(a.t)}</button>`).join('') + '</div>'; }
$('ctl').onclick = e => { const b = e.target.closest('[data-c]'); if (b) acts[+b.dataset.c].f(); };
let altDo = null; const panel = h => { $('panel').innerHTML = h; };
$('panel').onclick = e => {
  const g = e.target.closest('[data-gl]'); if (g) { const old = $('gloss'); if (old) old.remove(); const d = document.createElement('p'); d.id = 'gloss'; d.innerHTML = `<b>${esc(g.textContent)}</b>: ${esc(TERM[g.dataset.gl])}`; g.closest('p,.t').after(d); e.stopPropagation(); return; }
  const a = e.target.closest('[data-u]'); if (a && altDo) { scrollTo(0, 0); return altDo(a.dataset.u); } const o = e.target.closest('[data-op]'); if (o) return openOp(o.dataset.op); const j = e.target.closest('[data-at]'); if (j && S.jump) S.jump(+j.dataset.at); const x = e.target.closest('[data-x]'); if (x) more[x.dataset.x]();
};
const more = {};
$('strip').onclick = e => { const b = e.target.closest('[data-at]'); if (b && S.jump) S.jump(+b.dataset.at); };
$('flip').onclick = () => { const a = S.arrow; orient(!flip); pick(null); show(S.at, true); if (a) arrow(a); };

/* The list of book moves from a position, each with its reason. o.skip leaves one out, o.all shows rare ones too. */
function alts(i, fen, o) {
  o = o || {}; const n = node(i); if (!n) return ''; const back = C.fen(), ply = o.ply || 0, here = nameAtNode(o.name);
  let L = n.e.filter(x => x.u !== o.skip).map(x => ({ x, p: pct(x, n), taught: NOTE[i + '|' + x.u] })); if (o.sound) L = L.filter(a => !(a.x.f & SHAKY));
  L.sort((a, b) => (a.x.f & SHAKY) - (b.x.f & SHAKY) || b.x.n - a.x.n); const main = L.filter(a => !(a.x.f & SHAKY) && (a.taught || a.p >= 5)), rest = L.filter(a => !main.includes(a)), shown = o.all ? L : main.length ? main : L.slice(0, 4); C.load(fen);
  const h = shown.map(({ x, p, taught }) => { const m = C.fromUci(x.u); if (!m) return ''; const san = C.san(m), nm = node(x.c).name, shaky = x.f & SHAKY; return `<button class="alt ${shaky ? 'sh' : ''}" data-u="${x.u}"><span class="t"><b>${esc(num(ply, san))}</b> ${nm && nm !== here ? `<em>${esc(nm)}</em><br>` : ''}${taught ? esc(taught) : `<span class="auto">${esc(auto(fen, x.u) + leads(i, x.u))}</span>`}${shaky ? ' It has a name, but Stockfish rates it at least 0.6 pawns worse than the best move and masters rarely play it, so it doesn\u2019t count as book here.' : ''}</span><span class="meta"><u><i style="width:${Math.max(x.n ? 1 : 0, p)}%"></i></u><span>${x.n ? `${share(p)} of ${n.total.toLocaleString('en-US')} games${prefs.lv === 3 && x.n >= 50 ? `, White scores ${x.w}%` : ''}` : 'Not in the counted games'}</span></span></button>`; }).join('');
  C.load(back); return `<div class="alts">${h}</div>` + (!o.all && shown.length < L.length ? `<button class="link" data-x="rare">Show ${plural(L.length - shown.length, 'rarer move')}</button>` : '');
}
const nameAtNode = n => n || '';
const choices = (i, fen, o) => { const n = node(i); if (!n || n.e.length < 2) return ''; const f = FORK[i], a = alts(i, fen, o); more.rare = () => { panel($('panel').innerHTML); const box = $('panel').querySelector('.alts'); if (box) { const t = document.createElement('div'); t.innerHTML = alts(i, fen, { ...o, all: true }); box.replaceWith(t.firstChild); $('panel').querySelector('[data-x=rare]').remove(); } }; return (f || a.includes('class="alt')) ? `<h3>${esc(o.head || 'Other book moves here')}</h3>` + (f ? `<p>${words(f)}</p>` : '') + a : ''; };

/* ---------- moving between screens ---------- */
let view = '', from = 'learn';
const VIEWS = { learn: ['home', 'about'], op: ['open'], board: ['bv'], test: ['test'], play: ['play'] };
function go(v, tab) { view = v; for (const k in VIEWS) for (const id of VIEWS[k]) $(id).hidden = !VIEWS[v].includes(id); if (tab) document.querySelectorAll('#tabs button').forEach(b => b.dataset.t === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); scrollTo(0, 0); }
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b) route(b.dataset.t); };
function route(t) { run++; if (!raw.length) return; if (t === 'explore') explore(S.mode === 'explore' ? null : []); else if (t === 'test') { drawTest(); go('test', 'test'); } else if (t === 'play') { drawPlay(); go('play', 'play'); } else { drawHome(); go('learn', 'learn'); } try { history.replaceState(null, '', '#' + t); } catch (e) {} }
$('bback').onclick = () => { run++; onMove = null; if (S.mode === 'game' && !S.over) return route('play'); S.back ? S.back() : route('learn'); };

/* ---------- learn ---------- */
const op = id => O.find(o => o.id === id), sideOf = o => o.side === 'White' ? 0 : 1;
const known = new Map();
function items(o, lv, line) { /* the moves you are asked for: your side of each line, up to your level's depth */
  const id = o.id + lv + (line === undefined ? '' : ':' + line); if (known.has(id)) return known.get(id); const m = new Map();
  o.lines.forEach((L, li) => { if (line !== undefined ? li !== line : L.lv > lv) return; const end = line !== undefined ? L.m.length : Math.min(L.m.length, LEVEL[lv].ply); for (let p = L.s; p < end; p++) if (p % 2 === sideOf(o)) { const k = L.k[p] + L.m[p]; if (!m.has(k)) m.set(k, { i: k, o, li, p, u: L.m[p] }); } });
  const r = [...m.values()]; known.set(id, r); return r;
}
const learned = o => { const I = items(o, prefs.lv); return [I.filter(x => (mem.get(x.i) || {}).box >= 2).length, I.length]; };
const order = () => ({ 1: [1, 2, 3], 2: [2, 1, 3], 3: [3, 2, 1] })[prefs.lv];
function nextUp() { const l = prefs.last; if (l && op(l.o) && op(l.o).lines[l.l] && !doneL.has(l.o + '|' + op(l.o).lines[l.l].name)) return { o: op(l.o), li: l.l, cont: true }; for (const lv of order()) for (const o of O) { if (o.lv !== lv || (prefs.side !== 'all' && o.side !== prefs.side)) continue; const li = o.lines.findIndex(L => L.lv <= prefs.lv && !doneL.has(o.id + '|' + L.name)); if (li >= 0) return { o, li }; } return { o: O[0], li: 0 }; }
function drawHome() {
  document.querySelectorAll('[data-lv]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.lv === prefs.lv)); $('lvsay').textContent = LEVEL[prefs.lv].say; document.querySelectorAll('[data-s]').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === prefs.side));
  const N = nextUp(), L = N.o.lines[N.li], due = dueItems().length;
  $('next').innerHTML = `<div><h2>${esc(N.o.name)}</h2><p>${esc(L.name)}. ${esc(L.pick)}</p><button class="btn" id="goNext">${N.cont ? 'Continue this lesson' : 'Start this lesson'}</button>${due ? `<p><button class="link" id="goDue" style="color:#fff">Review ${plural(due, 'move')} due today</button></p>` : ''}</div>` + mini(N.o.fen, N.o.side === 'Black');
  $('goNext').onclick = () => lesson(N.o, N.li, N.cont ? prefs.last.at : 0); if (due) $('goDue').onclick = () => { prefs.scope = 'auto'; startTest('next'); };
  const T = { 1: 'First openings', 2: 'Club openings', 3: 'Openings with more theory' };
  $('groups').innerHTML = order().map(lv => { const L = O.filter(o => o.lv === lv && (prefs.side === 'all' || o.side === prefs.side)); return L.length ? `<h2>${T[lv]}</h2><div class="ops">` + L.map(o => { const [a, b] = learned(o); return `<button class="op" data-op="${o.id}">${mini(o.fen, o.side === 'Black')}<div><b>${esc(o.name)}</b><span>For ${o.side}. ${plural(o.lines.length, 'line')}. ${a ? `${a} of ${b} moves known` : 'Not started'}</span><u><i style="width:${b ? a / b * 100 : 0}%"></i></u></div></button>`; }).join('') + '</div>' : ''; }).join('');
}
$('lv').onclick = e => { const b = e.target.closest('[data-lv]'); if (b) { prefs.lv = +b.dataset.lv; prefs.str = prefs.lv; keep(); drawHome(); } };
$('side').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { prefs.side = b.dataset.s; keep(); drawHome(); } };
$('groups').onclick = e => { const b = e.target.closest('[data-op]'); if (b) openOp(b.dataset.op); };
$('opback').onclick = () => route('learn');
function openOp(id) {
  const o = op(id); if (!o) return; run++; const [a, b] = learned(o), lines = o.lines.map((L, i) => ({ L, i })).sort((x, y) => (x.L.lv > prefs.lv) - (y.L.lv > prefs.lv));
  $('opbody').innerHTML = `<div class="l">${mini(o.fen, o.side === 'Black')}<section><h1>${esc(o.name)}</h1><p class="dim">For ${o.side}. ${esc(o.moves)}</p><p>${words(o.idea)}</p><p class="dim small">${a} of ${b} moves known at your level</p></section></div><div>
  <section><h2>Lines to learn</h2>${lines.map(({ L, i }) => `<div class="ln"><h3>${esc(L.name)}</h3><p>${esc(L.pick)}</p><p class="dim small">${LEVEL[L.lv].name}${L.lv === 3 ? '' : ' and up'}. ${Math.ceil(L.m.length / 2)} moves.${doneL.has(o.id + '|' + L.name) ? ' Lesson finished.' : ''}</p><div class="row"><button class="btn ${doneL.has(o.id + '|' + L.name) ? '' : 'go'}" data-learn="${i}">Learn</button><button class="btn" data-drill="${i}">Test</button><button class="btn" data-game="${i}">Play</button></div></div>`).join('')}</section>
  ${o.trap ? `<section><h2>A trap to know</h2><h3>${esc(o.trap.name)}</h3><p>${esc(o.trap.text)}</p><div class="row"><button class="btn" data-trap="1" style="flex:none">Show me on the board</button></div></section>` : ''}
  <section><h2>The plans</h2><p><b>White:</b> ${words(o.white)}</p><p><b>Black:</b> ${words(o.black)}</p></section>
  <section><h2>A little history</h2><p>${esc(o.history)}</p></section></div>`;
  $('opbody').onclick = e => { const g = e.target.closest('[data-gl]'); if (g) { const x = $('gloss'); if (x) x.remove(); const d = document.createElement('p'); d.id = 'gloss'; d.textContent = g.textContent + ': ' + TERM[g.dataset.gl]; g.closest('p').after(d); return; } const t = e.target.closest('button'); if (!t) return; const d = t.dataset; if (d.learn) lesson(o, +d.learn, 0); else if (d.drill) drill(o, +d.drill); else if (d.game) { prefs.mode = 'one'; prefs.op = o.id; prefs.line = d.game; prefs.play = o.side === 'White' ? 'w' : 'b'; keep(); startGame(); } else if (d.trap) lesson(o, -1, 0); };
  go('op', 'learn'); try { history.replaceState(null, '', '#o-' + o.id); } catch (e) {}
}
function lesson(o, li, start) {
  const trap = li < 0, L = trap ? { name: o.trap.name, m: o.trap.m, pick: o.trap.text } : o.lines[li]; fresh(); S.mode = 'lesson'; S.back = () => openOp(o.id); S.title = o.name; L.m.forEach(u => append(u, 'b')); orient(o.side === 'Black' && !trap); if (trap) S.trap = true;
  if (!trap) { prefs.last = { o: o.id, l: li, at: 0 }; }
  const at = i => {
    show(i, i !== S.at + 1); C.load(S.fens[i]); const end = i === S.mv.length; if (!trap) { prefs.last.at = end ? 0 : i; store.set('prefs', prefs); }
    onMove = end ? null : u => { if (u === S.mv[i].u) return at(i + 1); const x = edge(S.nodes[i], u); show(i, true); C.load(S.fens[i]); onMove = keepMove; label(); C.load(S.fens[i]); const m = C.fromUci(u), san = C.san(m); if (x && !(x.f & SHAKY)) { const r = reason(S.nodes[i], u, S.fens[i]); say(`${san} is a book move too`, (node(x.c).name ? node(x.c).name + '. ' : '') + 'This line goes another way.', 'ok'); panel(whyHTML(r)); } else say(`${san} isn\u2019t the move here`, `This lesson plays ${num(i, S.mv[i].san)}.`, 'off'); }; const keepMove = onMove; label();
    if (!i) { say(L.name, trap ? 'Step through it with the arrows.' : `You play ${o.side}. Step through, or play the moves yourself.`); panel(`<p class="why">${words(L.pick)}</p>`); }
    else { const m = S.mv[i - 1], r = trap ? { t: i === S.mv.length ? o.trap.text : NOTE[m.n + '|' + m.u] || '' } : reason(m.n, m.u, S.fens[i - 1]); say(num(i - 1, m.san), i % 2 ? 'White\u2019s move' : 'Black\u2019s move'); panel(whyHTML(r) + (trap ? '' : choices(m.n, S.fens[i - 1], { skip: m.u, ply: i - 1, sound: prefs.lv < 3 }))); }
    altDo = u => { const p = S.mv.slice(0, i - 1).map(x => x.u); explore([...p, u], () => lesson(o, li, i)); };
    if (end && !trap && !doneL.has(o.id + '|' + L.name)) add({ k: 'L', o: o.id, l: L.name });
    ctl([{ t: '‹', l: 'Back one move', c: 'step', off: !i, f: () => at(i - 1) }, end ? trap ? { t: 'Back to the opening', c: 'go', f: () => openOp(o.id) } : { t: 'Now test yourself', c: 'go', f: () => drill(o, li) } : { t: 'Next move', c: 'go', f: () => at(i + 1) }, end && !trap ? { t: 'Play it', f: () => { prefs.mode = 'one'; prefs.op = o.id; prefs.line = String(li); prefs.play = o.side === 'White' ? 'w' : 'b'; startGame(); } } : null]);
    if (!trap && i === LEVEL[prefs.lv].ply && !end) $('panel').insertAdjacentHTML('afterbegin', `<p class="dim small">Tests at your level stop here. The line runs ${plural(Math.ceil((S.mv.length - i) / 2), 'more move')} if you want it.</p>`);
  };
  S.jump = at; go('board', 'learn'); S.at = -5; at(Math.min(start || 0, S.mv.length));
}

/* ---------- explore ---------- */
function explore(path, back) {
  if (path || S.mode !== 'explore') { fresh(); S.mode = 'explore'; S.back = back || (() => route('learn')); for (const u of path || []) append(u); orient(false); S.at = -5; }
  const at = i => {
    show(i, i !== S.at + 1); const n = S.nodes[i], fen = S.fens[i], nd = node(n), ct = good(n).length; altDo = u => { cut(i); append(u); at(i + 1); };
    onMove = u => { const x = edge(n, u); if (x) return altDo(u); C.load(fen); const san = C.san(C.fromUci(u)); show(i, true); onMove = h; label(); say(`${san} isn\u2019t in the book`, 'Pick one of the moves below, or try another.', 'off'); }; const h = onMove; C.load(fen); label();
    const last = i ? S.mv[i - 1] : null, r = last ? reason(last.n, last.u, S.fens[i - 1]) : null, les = O.find(o => o.anchors.includes(n));
    say(last ? num(i - 1, last.san) : 'Explore the book', ct ? `${plural(ct, 'book move')} from here` : 'The book ends here');
    ctl([{ t: '‹', l: 'Back one move', c: 'step', off: !i, f: () => at(i - 1) }, { t: '›', l: 'Forward one move', c: 'step', off: i >= S.mv.length, f: () => at(i + 1) }, { t: 'Start over', off: !i, f: () => explore([]) }, { t: 'Search', f: () => { panel(finder()); $('find').focus(); $('find').previousElementSibling.scrollIntoView({ block: 'start' }); } }]);
    panel((r ? whyHTML(r) : '') + (les ? `<div class="row"><button class="btn go" data-op="${les.id}" style="flex:none">Learn the ${esc(les.name)}</button></div>` : '') + (nd && nd.e.length ? choices(n, fen, { ply: i, head: 'What\u2019s played here' }) || `<h3>What\u2019s played here</h3>` + alts(n, fen, { ply: i }) : ''));
    if (nd && nd.e.length === 1) more.rare = () => {};
  };
  S.jump = at; go('board', 'explore'); at(path ? S.mv.length : Math.max(0, S.at));
}
let names = null;
function finder() { setTimeout(() => { $('find').oninput = seek; seek(); }, 0); return '<label class="lab" for="find"><b>Find an opening by name or ECO code</b></label><input id="find" type="search" autocomplete="off" placeholder="Try Marshall or B90"><div class="list" id="found"></div>'; }
function seek() {
  if (!names) { names = []; raw.forEach((r, i) => { if (r[2]) names.push([r[2], r[1], i, (r[2] + ' ' + r[1]).toLowerCase()]); }); names.sort((a, b) => a[0].length - b[0].length); }
  const q = $('find').value.toLowerCase().replace(/defence/g, 'defense').split(/\s+/).filter(Boolean), hit = q.length ? names.filter(n => q.every(w => n[3].includes(w))) : []; $('found').innerHTML = hit.slice(0, 40).map(n => `<button data-n="${n[2]}"><b>${esc(n[0])}</b><span>${esc(n[1])}</span></button>`).join('') + (hit.length > 40 ? `<p class="dim small" style="padding-top:10px">Showing 40 of ${hit.length}. Add another word to narrow it down.</p>` : q.length && !hit.length ? `<p class="dim" style="padding-top:10px">No opening matches that. Try a shorter word.</p>` : q.length ? '' : `<p class="dim small" style="padding-top:10px">${names.length.toLocaleString('en-US')} named positions to search.</p>`);
  $('found').onclick = e => { const b = e.target.closest('[data-n]'); if (b) { explore(pathTo(+b.dataset.n)); scrollTo(0, 0); } };
}

/* ---------- test ---------- */
const started = () => O.filter(o => o.lines.some(L => doneL.has(o.id + '|' + L.name)) || items(o, 3).some(x => mem.has(x.i)));
const every = () => { const m = new Map(); for (const o of O) for (const x of [...items(o, 3)]) if (mem.has(x.i) && !m.has(x.i)) m.set(x.i, x); return [...m.values()]; };
const dueItems = () => { const t = Date.now(); return every().filter(x => mem.get(x.i).due <= t); };
const TK = { next: 'You see a position and find the book move. Ten questions, with reviews first.', line: 'Play your side of a full line while the app answers for the other side.', name: 'See a position and pick which opening it is.' };
function drawTest() {
  const A = log.filter(e => e.k === 'a'), due = dueItems().length, kn = every().filter(x => mem.get(x.i).box >= 2).length;
  $('tnums').innerHTML = [[due, 'due for review'], [kn, 'moves known'], [A.length ? Math.round(A.filter(e => e.r === 1).length / A.length * 100) + '%' : '\u2013', A.length ? `right first try, of ${A.length}` : 'right first try']].map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('');
  document.querySelectorAll('#tkind button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === prefs.kind)); $('tkhint').textContent = TK[prefs.kind];
  const opts = list => ['White', 'Black'].map(s => `<optgroup label="As ${s}">` + list.filter(o => o.side === s).map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('') + '</optgroup>').join('');
  $('tscope').innerHTML = (prefs.kind === 'line' ? '' : '<option value="auto">Openings I\u2019ve started</option><option value="lv">Everything at my level</option><option value="White">All openings as White</option><option value="Black">All openings as Black</option>') + opts(O);
  if (prefs.kind === 'line' && !op(prefs.scope)) prefs.scope = (prefs.last && prefs.last.o) || 'italian'; $('tscope').value = prefs.scope; $('tscopebox').hidden = prefs.kind === 'name'; $('tlinebox').hidden = prefs.kind !== 'line';
  if (prefs.kind === 'line') $('tline').innerHTML = op(prefs.scope).lines.map((L, i) => `<option value="${i}">${esc(L.name)}</option>`).join('');
  if (prefs.kind === 'next') { const P = plan(); $('tplan').textContent = P.note; } else $('tplan').textContent = '';
  const W = new Map(); for (const e of A) { const o = W.get(e.o) || [0, 0]; o[1]++; if (e.r === 1) o[0]++; W.set(e.o, o); }
  $('tweak').innerHTML = W.size ? '<h2>Right first try, by opening</h2><div class="list">' + [...W].sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]).map(([id, [a, b]]) => op(id) ? `<button data-w="${id}"><b>${esc(op(id).name)}</b><span>${a} of ${b}</span></button>` : '').join('') + '</div>' : '';
}
$('tkind').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { prefs.kind = b.dataset.k; keep(); drawTest(); } };
$('tscope').onchange = e => { prefs.scope = e.target.value; keep(); drawTest(); };
$('tweak').onclick = e => { const b = e.target.closest('[data-w]'); if (b) { prefs.scope = b.dataset.w; prefs.kind = 'next'; keep(); startTest('next'); } };
$('tgo').onclick = () => prefs.kind === 'line' ? drill(op(prefs.scope), +$('tline').value) : startTest(prefs.kind);
function plan() { /* which ten questions come next, and a plain sentence about them */
  const t = Date.now(), sc = prefs.scope, base = op(sc) ? [op(sc)] : sc === 'auto' ? started() : sc === 'lv' ? O : O.filter(o => o.side === sc), list = base.length ? base : O.filter(o => o.lv === 1).slice(0, 1), m = new Map();
  for (const o of list) { for (const x of items(o, prefs.lv)) if (!m.has(x.i)) m.set(x.i, x); for (const x of items(o, 3)) if (mem.has(x.i) && !m.has(x.i)) m.set(x.i, x); }
  const all = [...m.values()], due = all.filter(x => mem.has(x.i) && mem.get(x.i).due <= t).sort((a, b) => mem.get(a.i).box - mem.get(b.i).box || mem.get(a.i).due - mem.get(b.i).due), nw = all.filter(x => !mem.has(x.i)), later = all.filter(x => mem.has(x.i) && mem.get(x.i).due > t).sort((a, b) => mem.get(a.i).due - mem.get(b.i).due);
  if (list.length > 1) { const by = new Map(); nw.forEach(x => { const a = by.get(x.o.id) || []; a.push(x); by.set(x.o.id, a); }); const L = [...by.values()].sort(() => Math.random() - .5); nw.length = 0; while (L.some(a => a.length)) for (const a of L) if (a.length) nw.push(a.shift()); }
  const q = [...due.slice(0, 10)]; for (const x of nw) if (q.length < 10) q.push(x); const nNew = q.length - Math.min(10, due.length); for (const x of later) if (q.length < 10) q.push(x); const early = q.length - Math.min(10, due.length) - nNew;
  const parts = [due.length && plural(Math.min(10, due.length), 'review') + ' due', nNew && nNew + ' new', early && early + ' early ' + (early === 1 ? 'review' : 'reviews')].filter(Boolean);
  return { q, note: (base.length ? '' : `You haven\u2019t started an opening yet, so this uses the ${list[0].name}. `) + 'Next up: ' + parts.join(', ') + '.' };
}
let T = null;
function startTest(kind) { if (kind === 'name') { T = { kind, i: 0, res: [], q: nameQs() }; return askName(); } T = { kind: 'next', q: plan().q, i: 0, res: [] }; ask(); }
const board = (o, tab) => { fresh(); S.mode = 'test'; S.back = () => route('test'); S.title = o ? o.name : ''; go('board', tab || 'test'); };
async function ask() {
  const it = T.q[T.i]; if (!it) return results(); const L = it.o.lines[it.li]; board(it.o); const my = run; L.m.slice(0, it.p).forEach(u => append(u, 'b')); orient(sideOf(it.o) === 1); S.at = -5; T.failed = T.hint = false; panel(''); ctl([]);
  const nm = `${it.o.name}: ${L.name}`; if (it.p) { show(it.p - 1, true); title(it.o.name); say(`Question ${T.i + 1} of ${T.q.length}`, nm); await wait(500); if (my !== run) return; } show(it.p, !it.p); title(it.o.name); C.load(S.fens[it.p]);
  prompt_(it, nm, () => { T.i++; ask(); }, r => T.res.push({ it, r }));
}
function prompt_(it, nm, next, done) { /* waits for the right move, explains it, then calls next */
  const p = it.p, fen = S.fens[p], n = S.nodes[p], who = sideOf(it.o) ? 'Black' : 'White', L = it.o.lines[it.li]; say(`${who}: what\u2019s the book move?`, nm);
  const grade = r => { if (T.graded === it) return; T.graded = it; add({ k: 'a', i: it.i, o: it.o.id, r }); done(r); };
  const buttons = () => ctl([{ t: 'Hint', off: T.hint, f: () => { T.hint = true; S.arrow = null; mark('sel', [C.sqFrom(it.u.slice(0, 2))]); say('Move the highlighted piece', 'With a hint, this one counts as half.'); buttons(); } }, { t: 'Show me', f: () => { grade(0); reveal(false); } }]);
  const again = () => { show(p, true); title(it.o.name); C.load(fen); onMove = judge; label(); };
  const reveal = ok => { onMove = null; append(it.u, 'b'); show(p + 1); title(it.o.name); const san = S.mv[p].san, r = reason(n, it.u, fen); say(ok ? (T.failed ? `${num(p, san)} is right` : `Right: ${num(p, san)}`) : `The book move is ${num(p, san)}`, ok ? (T.failed ? 'It comes back in the next test, since the first try missed.' : T.hint ? 'Counted as half because of the hint.' : '') : 'It comes back in the next test.', ok ? 'ok' : ''); panel(whyHTML(r) + choices(n, fen, { skip: it.u, ply: p, sound: true })); altDo = u => explore([...S.mv.slice(0, p).map(x => x.u), u], () => route('test')); ctl([{ t: 'Next', c: 'go', f: next }]); };
  const judge = u => {
    if (u === it.u) { grade(T.failed ? 0 : T.hint ? .5 : 1); return reveal(true); } C.load(fen); const san = C.san(C.fromUci(u)), x = edge(n, u), other = it.o.lines.find((Q, j) => j !== it.li && Q.k[p] === L.k[p] && Q.m[p] === u); again();
    if (other) say(`${san} is the ${other.name}`, `Also right in this opening. Here we\u2019re after: ${L.name}.`, 'ok'); else if (x && !(x.f & SHAKY)) say(`${san} is a book move, but not this line`, `${node(x.c).name ? node(x.c).name + '. ' : ''}No penalty. Look for the move in: ${L.name}.`, 'ok'); else { T.failed = true; grade(0); say(`${san} isn\u2019t a book move here`, 'Try again, take a hint, or see the answer.', 'off'); }
  };
  onMove = judge; label(); buttons();
}
function results() {
  const R = T.res, ok = R.filter(x => x.r === 1).length, miss = R.filter(x => x.r !== 1); board(); show(0, true); title('Test finished'); say(`${ok} of ${R.length} right first try`, miss.length ? 'The ones you missed come back next time.' : 'All right first try.', 'ok');
  const last = log.filter(e => e.k === 'a').slice(-20), up = prefs.lv < 3 && last.length === 20 && last.filter(e => e.r === 1).length >= 17;
  ctl([{ t: 'Another test', c: 'go', f: () => T.again ? T.again() : startTest(T.kind) }, { t: 'Done', f: () => route('test') }]);
  panel((up ? `<p class="why">You got ${last.filter(e => e.r === 1).length} of your last 20 right. Ready for longer lines?</p><div class="row"><button class="btn" data-x="up" style="flex:none">Switch to ${LEVEL[prefs.lv + 1].name}</button></div>` : '') + (miss.length && miss[0].it ? '<h3>Worth another look</h3><div class="list">' + [...new Set(miss.map(x => x.it.o.id))].map(id => `<button data-op="${id}"><b>${esc(op(id).name)}</b><span>${(n => n + (n === 1 ? ' miss' : ' misses'))(miss.filter(x => x.it.o.id === id).length)}</span></button>`).join('') + '</div>' : ''));
  more.up = () => { prefs.lv++; prefs.str = prefs.lv; keep(); route('test'); };
}
async function drill(o, li) { /* a whole line, your side only */
  const L = o.lines[li]; board(o); T = { kind: 'next', res: [], again: () => drill(o, li) }; const my = run; orient(sideOf(o) === 1); S.total = L.m.length; S.at = -5; show(0, true); say(L.name, `You play ${o.side}.`); ctl([]); panel('');
  const step = async () => {
    const p = S.mv.length; if (my !== run) return; if (p >= L.m.length) { await wait(300); if (my === run) { const R = T.res; results(); say(`${R.filter(x => x.r === 1).length} of ${R.length} right first try`, `${o.name}: ${L.name}`, 'ok'); } return; }
    if (p % 2 !== sideOf(o) || p < L.s) { await wait(p < L.s ? 330 : 520); if (my !== run) return; append(L.m[p], 'b'); show(p + 1); title(o.name); if (p >= L.s) { const m = S.mv[p]; T.reply = `<p class="dim">${esc(num(p, m.san))}: ${esc(reason(m.n, m.u, S.fens[p]).t)}</p>`; } return step(); }
    T.failed = T.hint = false; T.graded = null; const it = { i: L.k[p] + L.m[p], o, li, p, u: L.m[p] }; panel(T.reply || ''); T.reply = ''; prompt_(it, `${L.name}, move ${(p >> 1) + 1} of ${Math.ceil(L.m.length / 2)}`, step, r => T.res.push({ it, r }));
  }; step();
}
function nameQs() { const P = O.filter(o => o.lv <= prefs.lv || started().includes(o)), q = [...P].sort(() => Math.random() - .5).slice(0, 10); return q.map(o => { const path = o.path, on = new Set(); let n = 0; for (const u of path) { const x = edge(n, u); if (!x) break; n = x.c; on.add(n); } const no = O.filter(x => x !== o && !x.anchors.some(a => on.has(a)) && !o.anchors.some(a => reach(a, x))); const near = no.filter(x => x.path[0] === path[0]).sort(() => Math.random() - .5), far = no.filter(x => x.path[0] !== path[0]).sort(() => Math.random() - .5); return { o, opts: [o, ...[...near, ...far].slice(0, 3)].sort(() => Math.random() - .5) }; }); }
const reach = (a, x) => { let n = 0; for (const u of x.path) { const e = edge(n, u); if (!e) return false; n = e.c; if (n === a) return true; } return false; };
function askName() {
  const q = T.q[T.i]; if (!q) return results(); board(q.o); q.o.path.forEach(u => append(u, 'b')); orient(false); show(S.mv.length, true); title(`Question ${T.i + 1} of ${T.q.length}`); say('Which opening is this?', S.mv.map((m, i) => i % 2 ? m.san : (i >> 1) + 1 + '.' + m.san).join(' ')); panel('');
  ctl(q.opts.map(x => ({ t: x.name, f: () => { const ok = x === q.o; add({ k: 'n', o: q.o.id, r: ok ? 1 : 0, c: x.id }); T.res.push({ r: ok ? 1 : 0 }); say(ok ? 'Right' : `It\u2019s the ${q.o.name}`, ok ? q.o.name : `You picked the ${x.name}.`, ok ? 'ok' : 'off'); panel(`<p class="why">${words(q.o.idea)}</p><p>${esc(q.o.history)}</p><div class="row"><button class="btn" data-op="${q.o.id}" style="flex:none">Open this opening</button></div>`); ctl([{ t: 'Next', c: 'go', f: () => { T.i++; askName(); } }]); } })), true);
}

/* ---------- play ---------- */
function drawPlay() {
  const press = (id, v) => document.querySelectorAll('#' + id + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === String(v))); press('pmode', prefs.mode); press('pside', prefs.play); press('pvar', prefs.vary); press('pstr', prefs.str);
  $('phint').textContent = prefs.mode === 'any' ? 'The computer plays any book move. You get a warning when yours isn\u2019t one, and you can play it anyway.' : 'The computer steers into your opening. You get a warning when you leave it, even if your move is book in another opening.';
  $('pvhint').textContent = { main: 'It favors the moves masters play most.', mix: 'It often picks popular moves and sometimes a sideline.', rare: 'It gives every sound book move the same chance, rare ones included.' }[prefs.vary]; $('pshint').textContent = `Sets Stockfish to ${ELO[prefs.str]} on its own scale. It only matters once the book runs out or you leave it.`;
  $('popbox').hidden = $('plinebox').hidden = prefs.mode !== 'one'; $('pop').innerHTML = ['White', 'Black'].map(s => `<optgroup label="${s}\u2019s openings">` + O.filter(o => o.side === s).map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('') + '</optgroup>').join(''); $('pop').value = prefs.op; const o = op(prefs.op) || O[0];
  $('pline').innerHTML = '<option value="all">Any variation</option>' + o.lines.map((L, i) => `<option value="${i}">${esc(L.name)}</option>`).join(''); $('pline').value = prefs.line; if ($('pline').selectedIndex < 0) $('pline').value = prefs.line = 'all';
  const g = store.get('game'); $('resume').hidden = !(g && g.mv && g.mv.length);
  const P = log.map((e, i) => [e, i]).filter(x => x[0].k === 'g').reverse(); $('past').innerHTML = P.length ? `<h2>Past games</h2><div class="list">` + P.map(([e, i]) => `<button data-g="${i}"><b>${esc(e.nm || 'Game')}</b><span>${new Date(e.t).toLocaleDateString()}, ${bookRun(e.st)} in book</span></button>`).join('') + '</div>' : '';
}
const bookRun = st => { const n = st.search(/[^b]/); return plural(Math.ceil((n < 0 ? st.length : n) / 2), 'move'); };
for (const [id, k] of [['pmode', 'mode'], ['pside', 'play'], ['pvar', 'vary'], ['pstr', 'str']]) $(id).onclick = e => { const b = e.target.closest('[data-k]'); if (b) { prefs[k] = k === 'str' ? +b.dataset.k : b.dataset.k; keep(); drawPlay(); } };
$('pop').onchange = e => { prefs.op = e.target.value; prefs.line = 'all'; prefs.play = op(prefs.op).side === 'White' ? 'w' : 'b'; keep(); drawPlay(); }; $('pline').onchange = e => { prefs.line = e.target.value; keep(); };
$('pgo').onclick = () => startGame(); $('resume').onclick = () => startGame(store.get('game')); $('past').onclick = e => { const b = e.target.closest('[data-g]'); if (b) review(log[+b.dataset.g], () => route('play')); };

function inside(o, line) { /* every book position that belongs to the chosen opening, plus the ones that lead to it */
  let A = o.anchors; const canon = new Set(), use = line === 'all' ? o.lines : [o.lines[+line]]; if (line !== 'all') { const others = new Set(); o.lines.forEach((L, i) => { if (i !== +line) walk(L.m).forEach(n => others.add(n)); }); const W = walk(o.lines[+line].m), i = W.findIndex((n, j) => j > 0 && !others.has(n)); A = [W[i < 0 ? W.length - 1 : i]]; }
  for (const L of use) { let n = 0; for (const u of L.m) { canon.add(n + u); const x = edge(n, u); if (!x) break; n = x.c; } }
  const back = new Map(); raw.forEach((r, i) => { for (const x of node(i).e) if (!(x.f & SHAKY)) { const b = back.get(x.c); b ? b.push(i) : back.set(x.c, [i]); } }); const down = new Set(A), up = new Set(A); let q = [...A]; while (q.length) for (const x of good(q.pop())) if (!down.has(x.c)) { down.add(x.c); q.push(x.c); } q = [...A]; while (q.length) for (const i of back.get(q.pop()) || []) if (!up.has(i)) { up.add(i); q.push(i); } return { set: new Set([...down, ...up]), down, canon };
}
const walk = m => { const o = [0]; let n = 0; for (const u of m) { const x = edge(n, u); if (!x) break; o.push(n = x.c); } return o; };
let G = null;
function startGame(old) {
  const set = old || { mode: prefs.mode, op: prefs.op, line: prefs.line, side: prefs.play === 'r' ? Math.random() < .5 ? 0 : 1 : prefs.play === 'b' ? 1 : 0, vary: prefs.vary, str: prefs.str, mv: [], st: '' }; fresh(); S.mode = 'game'; S.back = () => route('play'); S.title = 'Practice game';
  G = { ...set, one: set.mode === 'one' ? op(set.op) : null, left: /[lxf]/.test(set.st), on: /[xf]/.test(set.st) }; G.zone = G.one ? inside(G.one, G.line) : null; G.what = G.one ? G.one.name + (G.line === 'all' ? '' : ', ' + G.one.lines[+G.line].name) : ''; set.mv.forEach((u, i) => append(u, set.st[i])); orient(G.side === 1); S.at = -5; show(S.mv.length, true); G.note = ''; go('board', 'play'); turn();
}
const saveGame = () => store.set('game', S.over ? null : { mode: G.mode, op: G.op, line: G.line, side: G.side, vary: G.vary, str: G.str, mv: S.mv.map(x => x.u), st: S.mv.map(x => x.st).join('') });
function finished() { C.load(S.fens[S.mv.length]); const f = S.fens.map(x => x.split(' ', 3).join(' ')), k = f[f.length - 1]; if (!C.legal().length) return C.inCheck() ? `Checkmate. ${C.side === G.side ? 'The computer wins' : 'You win'}` : 'Stalemate, a draw'; if (C.half >= 100) return 'Draw by the 50-move rule'; if (f.filter(x => x === k).length >= 3) return 'Draw by repetition'; let v = 0; for (let s = 0; s < 120; s++) if (!(s & 0x88) && C.bd[s]) v += [0, 9, 3, 3, 9, 9, 0][C.bd[s] & 7]; return v < 4 ? 'Draw: not enough pieces to mate' : ''; }
const inBook = () => good(S.nodes[S.mv.length]).length > 0;
function status() { const i = S.mv.length, n = S.nodes[i]; if (inBook()) return G.one && !G.left ? G.zone.down.has(n) ? `In the ${G.what}` : `On the way to the ${G.what}` : 'In book'; return S.mv.some(x => x.st === 'x' || x.st === 'f') ? 'Out of book' : 'Past the end of the book'; }
function gameCtl() { ctl([{ t: 'Book moves', off: !inBook(), f: hints }, { t: 'Undo', off: S.mv.length < 1 + G.side, f: undo }, { t: 'Finish', f: endGame }]); }
function hints() { const i = S.mv.length, n = S.nodes[i]; panel(choices(n, S.fens[i], { ply: i, sound: true, head: 'Book moves here' }) || '<h3>Book moves here</h3>' + alts(n, S.fens[i], { ply: i, sound: true })); altDo = u => mine(u); }
function undo() { run++; let n = S.mv.length - 1; while (n > 0 && n % 2 !== G.side) n--; cut(n); const st = S.mv.map(x => x.st).join(''); G.left = /[lxf]/.test(st); G.on = /[xf]/.test(st); S.at = -5; show(n, true); G.note = ''; saveGame(); turn(); }
function turn() {
  const my = run, i = S.mv.length, end = finished(); if (end) { S.over = end; return endGame(); } C.load(S.fens[i]); S.jump = null; altDo = null;
  if (!inBook() && !G.on) { G.on = true; const how = Math.ceil(i / 2); onMove = null; say('End of the book', `Every move so far was book, ${how} deep. Keep playing, or stop and review.`, 'ok'); panel(G.note); ctl([{ t: 'Keep playing', c: 'go', f: () => turn() }, { t: 'Finish and review', f: endGame }]); return; }
  if (i % 2 === G.side) { onMove = mine; label(); say(i ? 'Your move' : 'Your move. You start', status()); panel(G.note || (G.one && !i ? `<p class="why">${words(G.one.idea)}</p>` : '<p class="dim">Play a move on the board. Tap Book moves if you\u2019re stuck.</p>')); gameCtl(); }
  else { onMove = null; label(); say('Computer\u2019s move', inBook() ? 'Choosing from the book\u2026' : 'Thinking for itself\u2026'); ctl([{ t: 'Book moves', off: true, f: hints }, { t: 'Undo', off: true, f: undo }, { t: 'Finish', f: endGame }]); reply(my); }
}
const kind = u => { const i = S.mv.length, n = S.nodes[i]; if (!inBook()) return 'f'; const x = edge(n, u); if (!x || x.f & SHAKY) return 'x'; return G.one && !G.left && !G.zone.set.has(x.c) ? 'l' : 'b'; };
function mine(u) {
  const i = S.mv.length, st = kind(u); if (st === 'b' || st === 'f') return commit(u, st); const fen = S.fens[i], n = S.nodes[i], my = ++run; pick(null); C.load(fen); const m = C.fromUci(u), san = C.san(m); onMove = null; C.make(m); glide(m); markMove(u); const x = edge(n, u), nm = x && node(x.c).name;
  const back = () => { run++; S.at = -5; show(i, true); turn(); };
  if (st === 'l') say(`${san} leaves the ${G.what}`, `It\u2019s book${nm ? ' in the ' + nm.replace(/^.*?: /, '') : ' elsewhere'}, but not in the opening you chose.`, 'off'); else say(`${san} isn\u2019t a book move`, x ? `It has a name (${nm || 'rare line'}), but masters rarely play it and Stockfish doesn\u2019t like it.` : 'You can take it back or play it anyway.', 'off');
  ctl([{ t: 'Take it back', c: 'go', f: back }, { t: 'Play it anyway', c: 'warn', f: () => { run++; S.at = i; C.load(fen); setup(); commit(u, st); } }]);
  const list = () => { const h = $('bookl'); h.innerHTML = G.one && !G.left ? inZone(n, fen, i) : choices(n, fen, { ply: i, sound: true, head: 'Book moves here' }) || '<h3>Book moves here</h3>' + alts(n, fen, { ply: i, sound: true }); altDo = v => { run++; S.at = i; C.load(fen); setup(); onMove = null; mine(v); }; };
  panel(`<p class="why" id="verdict">${st === 'l' ? whyText(n, u, fen) : SF.state === 'off' ? '' : 'Stockfish is checking your move\u2026'}</p><div id="bookl"><button class="btn" data-x="list">Show the ${G.one && !G.left ? 'moves that stay in the opening' : 'book moves'}</button></div>`); more.list = list;
  if (st === 'x') verdict(fen, u).then(t => { if (my === run && $('verdict')) $('verdict').textContent = t; });
}
const whyText = (n, u, fen) => words(reason(n, u, fen).t);
function inZone(n, fen, ply) { const back = C.fen(); C.load(fen); const h = good(n).filter(x => G.zone.set.has(x.c)).sort((a, b) => G.zone.canon.has(n + b.u) - G.zone.canon.has(n + a.u) || b.n - a.n).slice(0, 8).map(x => `<button class="alt" data-u="${x.u}"><span class="t"><b>${esc(num(ply, C.san(C.fromUci(x.u))))}</b> ${esc(reason(n, x.u, fen).t)}</span></button>`).join(''); C.load(back); return `<h3>Moves that stay in the ${esc(G.what)}</h3><div class="alts">${h}</div>`; }
async function verdict(fen, u) {
  C.load(fen); const m = C.fromUci(u); C.make(m); const f2 = C.fen(), a = await sf(fen, {}), b = await sf(f2, {}); if (!a || !b) return ''; const loss = a.s + b.s, pawns = (Math.max(0, loss) / 100).toFixed(1); let r = ''; if (b.m) { const keep = C.fen(); C.load(f2); const q = C.fromUci(b.m); if (q) r = C.san(q); C.load(keep); }
  const tail = r ? ` The reply to expect is ${num(S.mv.length + 1, r)}.` : ''; if (b.s > 19000) return `Stockfish says this lets the computer force checkmate.${tail}`;
  return loss < 25 ? 'Stockfish thinks this is about as good as the best move. It just isn\u2019t in this book.' : loss < 70 ? `Stockfish thinks it\u2019s a little worse than the best move, by about ${pawns} pawns.` + tail : loss < 180 ? `Stockfish thinks it\u2019s clearly worse than the best move, by about ${pawns} pawns.` + tail : `Stockfish thinks it\u2019s a serious mistake${loss < 5000 ? `, worse by about ${pawns} pawns` : ''}.` + tail;
}
function commit(u, st) {
  run++; const i = S.mv.length, before = nameAt(i), m = append(u, st); if (st === 'l') G.left = true; if (st === 'x') G.left = G.on = true; show(i + 1); onMove = null; const now = nameAt(i + 1), r = st === 'f' ? null : reason(m.n, u, S.fens[i]);
  const me = i % 2 === G.side; G.note = (me ? '' : G.note) + (r && r.t && st !== 'x' ? `<p class="${me ? 'dim' : 'why'}"><b>${esc(num(i, m.san))}</b> ${now && now !== before ? `<b>${esc(now.name)}.</b> ` : ''}${me ? esc(r.t) : words(r.t)}</p>` : me ? '' : `<p class="why"><b>${esc(num(i, m.san))}</b>${st === 'f' ? ' The computer chose this itself, not from the book.' : ''}</p>`); if (!me) { const p = G.note.split('</p>').filter(Boolean).map(x => x + '</p>'); G.note = p.reverse().join(''); }
  saveGame(); turn();
}
function choose(L) { if (G.vary !== 'rare') { const on = L.filter(x => good(x.c).length); if (on.length) L = on; } const w = L.map(x => { const n = Math.max(x.n, x.f & TAUGHT ? 20 : 2), b = G.vary === 'main' ? n : G.vary === 'mix' ? Math.sqrt(n) : 1; return G.zone && !G.left && G.zone.canon.has(S.nodes[S.mv.length] + x.u) && !G.zone.down.has(S.nodes[S.mv.length]) ? b * 1e6 : b; }); let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < L.length; i++) if ((r -= w[i]) <= 0) return L[i]; return L[L.length - 1]; }
async function reply(my) {
  const i = S.mv.length, n = S.nodes[i], fen = S.fens[i]; let L = good(n); if (L.length) { if (G.one && !G.left) { const Z = L.filter(x => G.zone.set.has(x.c)); if (Z.length) L = Z; } await wait(600); if (my !== run) return; return commit(choose(L).u, 'b'); }
  const t0 = performance.now(); let u = '', st = 'f'; const home = []; if (keys && i < 40) { C.load(fen); for (const m of C.legal()) { C.make(m); const k = keys.get(key()); if (k !== undefined && good(k).length) home.push(C.uci(m)); C.unmake(); } }
  if (home.length) { const a = await sf(fen, { nodes: 150000 }), b = a && await sf(fen, { nodes: 100000, only: home }); if (a && b && a.s - b.s < 60) u = b.m; }
  if (!u) { const r = await sf(fen, { elo: ELO[G.str] }); if (r) u = r.m; } if (!u) { C.load(fen); u = C.uci(C.think(G.str + 1, { nodes: 60000 * G.str }).move); C.load(S.fens[S.at]); } await wait(Math.max(0, 500 - (performance.now() - t0))); if (my !== run) return; commit(u, st); if (inBook() && home.includes(u)) $('sub').textContent = 'Back in book';
}
function endGame() { run++; onMove = null; if (!S.mv.length) { store.set('game', null); return route('play'); } const n = nameAt(S.mv.length), e = { k: 'g', side: G.side, o: G.one ? G.op : '', l: G.line, mv: S.mv.map(x => x.u), st: S.mv.map(x => x.st).join(''), nm: n ? n.name : 'Game', res: S.over || 'Stopped early', what: G.what }; store.set('game', null); add(e); review(e, () => route('play'), true); }
function review(e, back, now) {
  fresh(); S.mode = 'review'; S.over = true; S.back = back; e.mv.forEach((u, i) => append(u, e.st[i])); orient(e.side === 1); S.at = -5; const st = e.st, off = [...st].findIndex((c, i) => c !== 'b' && i % 2 === e.side && c !== 'f'), n = off < 0 ? st.search('f') < 0 ? st.length : st.search('f') : off, mineN = [...st].filter((c, i) => i % 2 === e.side && c === 'b').length, warned = [...st].filter((c, j) => j % 2 === e.side && (c === 'x' || c === 'l')).length;
  const at = i => {
    show(i, i !== S.at + 1); const m = i ? S.mv[i - 1] : null; let h = '';
    if (!i || (now && i === S.mv.length)) h = `<div class="nums"><div><b>${mineN}</b>book ${mineN === 1 ? 'move' : 'moves'} by you</div><div><b>${warned}</b>${warned === 1 ? 'warning' : 'warnings'} you played through</div><div><b>${Math.ceil(e.mv.length / 2)}</b>moves in all</div></div>`;
    else if (m.st === 'x' || m.st === 'l') h = `<p class="why">${m.st === 'x' ? 'Not a book move.' : `Left the ${esc(e.what || 'opening')} here.`}</p>` + (choices(m.n, S.fens[i - 1], { ply: i - 1, sound: true, head: 'The book had' }) || alts(m.n, S.fens[i - 1], { ply: i - 1, sound: true })); else if (m.st === 'f') h = '<p class="dim">Played outside the book.</p>'; else h = whyHTML(reason(m.n, m.u, S.fens[i - 1])) + choices(m.n, S.fens[i - 1], { skip: m.u, ply: i - 1, sound: true });
    altDo = u => explore([...S.mv.slice(0, i - 1).map(x => x.u), u], () => { review(e, back); }); if (m && m.n < 0) altDo = null;
    say(i ? num(i - 1, m.san) : 'Your game', !i || i === S.mv.length ? off < 0 ? `${e.res}. You never left the book by choice.` : `${e.res}. You left ${st[off] === 'l' ? 'the opening' : 'the book'} with ${num(off, S.mv[off].san)}.` : { b: 'Book move', x: 'Not a book move', l: 'Left the opening', f: 'After the book' }[m.st], m && (m.st === 'x' || m.st === 'l') ? 'off' : '');
    ctl([{ t: '‹', l: 'Back one move', c: 'step', off: !i, f: () => at(i - 1) }, { t: '›', l: 'Next move', c: 'step', off: i >= S.mv.length, f: () => at(i + 1) }, off >= 0 && i !== off + 1 ? { t: 'Where I left', f: () => at(off + 1) } : null, { t: 'New game', c: 'go', f: () => startGame() }]);
    let g = ''; S.mv.forEach((x, j) => { if (!(j % 2)) g += `<span class="dim">${(j >> 1) + 1}</span>`; g += `<button data-at="${j + 1}" class="${x.st === 'x' || x.st === 'l' ? 'x' : x.st === 'f' ? 'f' : ''}${j + 1 === i ? ' at' : ''}">${esc(x.san)}</button>`; }); if (S.mv.length % 2) g += '<span></span>'; panel(h + `<h3>All moves</h3><p class="dim small">Red moves left the book. Gray moves came after it.</p><div id="moves">${g}</div>`);
  }; S.jump = at; go('board', 'play'); at(now ? S.mv.length : 0);
}

/* ---------- the tally of opens ---------- */
/* An empty message to api/open.js, which adds one and keeps nothing about the sender. Not sent if the player switched it off,
   or if this browser blocks storage and so couldn't remember that they had. */
const canKeep = (() => { try { return localStorage.length >= 0; } catch (e) { return false; } })();
function sayCount(now) {
  const off = store.get('nocount'); $('count').hidden = !canKeep; $('count').textContent = off ? 'Count my opens again' : 'Don\u2019t count my opens';
  $('countsay').textContent = !canKeep ? 'This browser is blocking storage, so your opens aren\u2019t counted.' : off ? 'Your opens aren\u2019t counted on this device, for as long as this browser keeps the app\u2019s saved data.' : now ? 'Your opens are counted again, starting next time.' : '';
}
$('count').onclick = () => { store.set('nocount', !store.get('nocount')); sayCount(true); }; sayCount();
if (canKeep && !store.get('nocount')) fetch('api/open', { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true }).catch(() => {});

/* ---------- start ---------- */
const asking = y => { $('wipe2').hidden = $('wipe3').hidden = !y; $('wipe').hidden = y; }; $('wipe').onclick = () => asking(true); $('wipe3').onclick = () => asking(false);
$('wipe2').onclick = async () => { asking(false); prefs.reset = Date.now(); delete prefs.last; log = []; sent = {}; digest(); store.set('game', null); keep(); drawHome(); scrollTo(0, 0); if (cloud) try { for (const d of (await cloud.col.get()).docs) if (d.id !== 'prefs') await cloud.doc(d.id).delete(); } catch (e) {} };
async function boot() {
  $('next').innerHTML = '<div><h2>Opening the book</h2><p id="ld">Loading\u2026</p></div>';
  const load = async (f, part) => { const r = await fetch(f); if (!r.ok) throw new Error(f); const rd = r.body && r.body.getReader(); if (!rd) return r.json(); let n = 0; const ch = []; for (;;) { const { done, value } = await rd.read(); if (done) break; ch.push(value); n += value.length; if (part) $('ld').textContent = `Loading the book, ${Math.round(n / 1024)} KB so far`; } return JSON.parse(await new Blob(ch).text()); };
  try { const [b, l] = await Promise.all([load('book.json', true), load('lessons.json')]); raw = b; O = l.ops; NOTE = l.notes; FORK = l.forks; META = l.meta; } catch (e) { $('next').innerHTML = '<div><h2>The book didn\u2019t load</h2><p>Check your connection, then try again.</p><button class="btn" onclick="location.reload()">Try again</button></div>'; return; }
  const N = x => x.toLocaleString('en-US'); $('abook').textContent = `A move counts if it's taught in a lesson, has an opening name, or masters play it often enough: at least ${META.min} times and in 1% of games from that position, or at least 300 times. The count covers ${N(META.games)} real games between players rated 2400 or higher, from about ${META.years}. The book holds ${N(META.positions)} positions, up to move 15. Named moves that masters rarely play and Stockfish rates at least 0.6 pawns worse than the best move don't count, and the warning tells you their name. That 0.6 cutoff is a judgment call. A good move can be missing, so "not book" doesn't always mean bad. The percentages come from those master games, so gambits that are common in club play can look rare.`;
  $('anotes').textContent = `Claude, an AI, wrote the ${N(META.notes)} move explanations, the plans and the history notes. Stockfish checked the moves for blunders, but no chess coach has reviewed the wording. Every other book move gets a short automatic note, marked as automatic, that says what the move does and which opening it usually leads to.`;
  log = log.filter(e => e.t > (prefs.reset || 0)); digest(); orient(false); C.load(START); const h = location.hash.slice(1); if (h.startsWith('o-') && op(h.slice(2))) { drawHome(); openOp(h.slice(2)); } else route(['explore', 'test', 'play'].includes(h) ? h : 'learn'); saySave(); saySF(); link(); setTimeout(() => { sfStart(); indexKeys(); }, 300);
}
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h.startsWith('o-')) openOp(h.slice(2)); else if (['learn', 'explore', 'test', 'play'].includes(h)) route(h); });
window.claude && window.claude.hot && window.claude.hot.snapshot && window.claude.hot.snapshot(() => ({ log, prefs }));
boot();
const alone = navigator.standalone || matchMedia('(display-mode: standalone)').matches, apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('tip').hidden = alone || !apple;
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

