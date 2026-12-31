/* Endless chess puzzles: the chess engine.
   Plain JavaScript, no libraries. Used by the puzzle maker (worker.js) and by the board (index.html).
   Board is "0x88": square = rank * 16 + file, a1 = 0, h8 = 119.
   Pieces: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king; black adds 8.
   A move is one integer: from | to << 7 | captured << 14 | promotion << 18 | flag << 21
   flag: 1 en passant, 2 castling, 3 pawn double step. */
(function (root) {
'use strict';

const VAL = [0, 100, 320, 330, 500, 950, 0];
const MATE = 30000, MATEISH = 29000;
const N_OFF = [-33, -31, -18, -14, 14, 18, 31, 33], K_OFF = [-17, -16, -15, -1, 1, 15, 16, 17];
const B_OFF = [-17, -15, 15, 17], R_OFF = [-16, -1, 1, 16];
const SLIDE = [null, null, null, B_OFF, R_OFF, K_OFF];

/* Piece-square tables, rank 8 first, from White's side. */
const PST = {
  1: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  2: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  3: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  4: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  5: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  6: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};
const PST_KING_END = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];
const PST_PAWN_END = [0,0,0,0,0,0,0,0, 90,90,90,90,90,90,90,90, 55,55,55,55,55,55,55,55, 30,30,30,30,30,30,30,30, 15,15,15,15,15,15,15,15, 5,5,5,5,5,5,5,5, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0];
const MG = new Int16Array(16 * 128), EG = new Int16Array(16 * 128), PHASE = [0, 0, 1, 1, 2, 4, 0];
for (let t = 1; t <= 6; t++) for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
  const s = r * 16 + f, w = (7 - r) * 8 + f, b = r * 8 + f;
  const e = t === 6 ? PST_KING_END : t === 1 ? PST_PAWN_END : PST[t];
  MG[t * 128 + s] = VAL[t] + PST[t][w]; EG[t * 128 + s] = VAL[t] + (t === 1 ? 10 : 0) + e[w];
  MG[(t + 8) * 128 + s] = -(VAL[t] + PST[t][b]); EG[(t + 8) * 128 + s] = -(VAL[t] + (t === 1 ? 10 : 0) + e[b]);
}

/* Random keys that give every position its own fingerprint. */
let zs = 0x9E3779B9 | 0;
const zr = () => { zs ^= zs << 13; zs ^= zs >>> 17; zs ^= zs << 5; return zs | 0; };
const Z1 = new Int32Array(16 * 128), Z2 = new Int32Array(16 * 128), ZC1 = new Int32Array(16), ZC2 = new Int32Array(16), ZE1 = new Int32Array(128), ZE2 = new Int32Array(128);
for (let i = 0; i < Z1.length; i++) { Z1[i] = zr(); Z2[i] = zr(); }
for (let i = 0; i < 16; i++) { ZC1[i] = zr(); ZC2[i] = zr(); }
for (let i = 0; i < 128; i++) { ZE1[i] = zr(); ZE2[i] = zr(); }
const ZS1 = zr(), ZS2 = zr();

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[4] = 12; CASTLE_MASK[7] = 14; CASTLE_MASK[112] = 7; CASTLE_MASK[116] = 3; CASTLE_MASK[119] = 11;

const FILES = 'abcdefgh', LET = ' PNBRQK';
const sqName = s => FILES[s & 7] + ((s >> 4) + 1);
const sqFrom = n => (n.charCodeAt(1) - 49) * 16 + n.charCodeAt(0) - 97;

/* ---------- one game's state ---------- */
const bd = new Int8Array(128), idx = new Int8Array(128);
const list = [new Int16Array(16), new Int16Array(16)], cnt = [0, 0], king = [0, 0];
let side = 0, castle = 0, ep = -1, half = 0, full = 1, h1 = 0, h2 = 0, mg = 0, eg = 0, ph = 0;
const MAXP = 1024, st = new Int32Array(MAXP * 9); let sp = 0;

function put(p, s) { const c = p >> 3; bd[s] = p; idx[s] = cnt[c]; list[c][cnt[c]++] = s; const k = p * 128 + s; h1 ^= Z1[k]; h2 ^= Z2[k]; mg += MG[k]; eg += EG[k]; ph += PHASE[p & 7]; }
function take(s) { const p = bd[s], c = p >> 3, i = idx[s], last = list[c][--cnt[c]]; list[c][i] = last; idx[last] = i; bd[s] = 0; const k = p * 128 + s; h1 ^= Z1[k]; h2 ^= Z2[k]; mg -= MG[k]; eg -= EG[k]; ph -= PHASE[p & 7]; }
function shift(a, b) { const p = bd[a], c = p >> 3, i = idx[a]; list[c][i] = b; idx[b] = i; bd[a] = 0; bd[b] = p; const k = p * 128; h1 ^= Z1[k + a] ^ Z1[k + b]; h2 ^= Z2[k + a] ^ Z2[k + b]; mg += MG[k + b] - MG[k + a]; eg += EG[k + b] - EG[k + a]; }

function load(fen) {
  bd.fill(0); cnt[0] = cnt[1] = 0; h1 = h2 = mg = eg = ph = 0; sp = 0; castle = 0; ep = -1;
  const p = fen.trim().split(/\s+/); let r = 7, f = 0;
  for (const ch of p[0]) {
    if (ch === '/') { r--; f = 0; } else if (ch >= '1' && ch <= '8') f += +ch;
    else { const t = LET.indexOf(ch.toUpperCase()), q = ch === ch.toUpperCase() ? t : t + 8, s = r * 16 + f++; put(q, s); if (t === 6) king[q >> 3] = s; }
  }
  side = p[1] === 'b' ? 1 : 0; if (side) { h1 ^= ZS1; h2 ^= ZS2; }
  for (const ch of p[2] || '-') castle |= { K: 1, Q: 2, k: 4, q: 8 }[ch] || 0;
  h1 ^= ZC1[castle]; h2 ^= ZC2[castle];
  if (p[3] && p[3] !== '-') { ep = sqFrom(p[3]); h1 ^= ZE1[ep]; h2 ^= ZE2[ep]; }
  half = +(p[4] || 0); full = +(p[5] || 1);
}
function fen() {
  let o = '';
  for (let r = 7; r >= 0; r--) { let e = 0; for (let f = 0; f < 8; f++) { const p = bd[r * 16 + f]; if (!p) e++; else { if (e) { o += e; e = 0; } const l = LET[p & 7]; o += p >> 3 ? l.toLowerCase() : l; } } if (e) o += e; if (r) o += '/'; }
  const c = (castle & 1 ? 'K' : '') + (castle & 2 ? 'Q' : '') + (castle & 4 ? 'k' : '') + (castle & 8 ? 'q' : '');
  return o + ' ' + (side ? 'b' : 'w') + ' ' + (c || '-') + ' ' + (ep < 0 ? '-' : sqName(ep)) + ' ' + half + ' ' + full;
}

function attacked(s, by) {
  const c = by << 3; let q;
  if (by === 0) { q = s - 15; if (!(q & 0x88) && bd[q] === 1) return true; q = s - 17; if (!(q & 0x88) && bd[q] === 1) return true; }
  else { q = s + 15; if (!(q & 0x88) && bd[q] === 9) return true; q = s + 17; if (!(q & 0x88) && bd[q] === 9) return true; }
  for (let i = 0; i < 8; i++) { q = s + N_OFF[i]; if (!(q & 0x88) && bd[q] === c + 2) return true; }
  for (let i = 0; i < 8; i++) {
    const d = K_OFF[i], diag = d === 17 || d === 15 || d === -15 || d === -17; q = s + d;
    if (q & 0x88) continue;
    let p = bd[q]; if (p === c + 6) return true;
    while (!p) { q += d; if (q & 0x88) break; p = bd[q]; }
    if (!(q & 0x88) && p >> 3 === by) { const t = p & 7; if (t === 5 || (diag ? t === 3 : t === 4)) return true; }
  }
  return false;
}
const inCheck = () => attacked(king[side], side ^ 1);

function gen(out, capsOnly) {
  let n = 0; const us = side, L = list[us], C = cnt[us];
  for (let i = 0; i < C; i++) {
    const s = L[i], t = bd[s] & 7;
    if (t === 1) {
      const d = us ? -16 : 16, last = us ? 0 : 7, start = us ? 6 : 1; let q = s + d;
      if (!bd[q]) {
        if (q >> 4 === last) { out[n++] = s | q << 7 | 5 << 18; if (!capsOnly) { out[n++] = s | q << 7 | 2 << 18; out[n++] = s | q << 7 | 4 << 18; out[n++] = s | q << 7 | 3 << 18; } }
        else if (!capsOnly) { out[n++] = s | q << 7; if (s >> 4 === start && !bd[q + d]) out[n++] = s | (q + d) << 7 | 3 << 21; }
      }
      for (let k = -1; k <= 1; k += 2) {
        q = s + d + k; if (q & 0x88) continue; const p = bd[q];
        if (p && p >> 3 !== us) { if (q >> 4 === last) { out[n++] = s | q << 7 | p << 14 | 5 << 18; if (!capsOnly) { out[n++] = s | q << 7 | p << 14 | 2 << 18; out[n++] = s | q << 7 | p << 14 | 4 << 18; out[n++] = s | q << 7 | p << 14 | 3 << 18; } } else out[n++] = s | q << 7 | p << 14; }
        else if (q === ep) out[n++] = s | q << 7 | (us ? 1 : 9) << 14 | 1 << 21;
      }
    } else if (t === 2 || t === 6) {
      const O = t === 2 ? N_OFF : K_OFF;
      for (let j = 0; j < 8; j++) { const q = s + O[j]; if (q & 0x88) continue; const p = bd[q]; if (!p) { if (!capsOnly) out[n++] = s | q << 7; } else if (p >> 3 !== us) out[n++] = s | q << 7 | p << 14; }
      if (t === 6 && !capsOnly) {
        const b = us ? 112 : 0;
        if (s === b + 4 && !attacked(s, us ^ 1)) {
          if (castle & (us ? 4 : 1) && !bd[b + 5] && !bd[b + 6] && !attacked(b + 5, us ^ 1)) out[n++] = s | (b + 6) << 7 | 2 << 21;
          if (castle & (us ? 8 : 2) && !bd[b + 3] && !bd[b + 2] && !bd[b + 1] && !attacked(b + 3, us ^ 1)) out[n++] = s | (b + 2) << 7 | 2 << 21;
        }
      }
    } else {
      const O = SLIDE[t];
      for (let j = 0; j < O.length; j++) { const d = O[j]; let q = s + d; while (!(q & 0x88)) { const p = bd[q]; if (!p) { if (!capsOnly) out[n++] = s | q << 7; } else { if (p >> 3 !== us) out[n++] = s | q << 7 | p << 14; break; } q += d; } }
    }
  }
  return n;
}

/* Plays a move. Returns false (and takes it back) if it leaves the king in check. */
function make(m) {
  const o = sp * 9; st[o] = m; st[o + 1] = castle; st[o + 2] = ep; st[o + 3] = half; st[o + 4] = h1; st[o + 5] = h2; sp++;
  const a = m & 127, b = m >> 7 & 127, cap = m >> 14 & 15, pr = m >> 18 & 7, fl = m >> 21, us = side, p = bd[a];
  if (ep >= 0) { h1 ^= ZE1[ep]; h2 ^= ZE2[ep]; ep = -1; }
  half = cap || (p & 7) === 1 ? 0 : half + 1;
  if (fl === 1) take(us ? b + 16 : b - 16); else if (cap) take(b);
  if (pr) { take(a); put(us << 3 | pr, b); } else shift(a, b);
  if ((p & 7) === 6) king[us] = b;
  if (fl === 2) { if (b > a) shift(b + 1, b - 1); else shift(b - 2, b + 1); }
  else if (fl === 3) { ep = (a + b) >> 1; h1 ^= ZE1[ep]; h2 ^= ZE2[ep]; }
  const nc = castle & CASTLE_MASK[a] & CASTLE_MASK[b];
  if (nc !== castle) { h1 ^= ZC1[castle] ^ ZC1[nc]; h2 ^= ZC2[castle] ^ ZC2[nc]; castle = nc; }
  side ^= 1; h1 ^= ZS1; h2 ^= ZS2; if (!side) full++;
  if (attacked(king[us], us ^ 1)) { unmake(); return false; }
  return true;
}
function unmake() {
  sp--; const o = sp * 9, m = st[o], a = m & 127, b = m >> 7 & 127, cap = m >> 14 & 15, pr = m >> 18 & 7, fl = m >> 21;
  if (!side) full--; side ^= 1; const us = side;
  if (fl === 2) { if (b > a) shift(b - 1, b + 1); else shift(b + 1, b - 2); }
  if (pr) { take(b); put(us << 3 | 1, a); } else shift(b, a);
  if ((bd[a] & 7) === 6) king[us] = a;
  if (fl === 1) put(cap, us ? b + 16 : b - 16); else if (cap) put(cap, b);
  castle = st[o + 1]; ep = st[o + 2]; half = st[o + 3]; h1 = st[o + 4]; h2 = st[o + 5];
}
function nullMove() { const o = sp * 9; st[o] = 0; st[o + 1] = castle; st[o + 2] = ep; st[o + 3] = half; st[o + 4] = h1; st[o + 5] = h2; sp++; if (ep >= 0) { h1 ^= ZE1[ep]; h2 ^= ZE2[ep]; ep = -1; } half++; side ^= 1; h1 ^= ZS1; h2 ^= ZS2; }
function unNull() { sp--; const o = sp * 9; side ^= 1; castle = st[o + 1]; ep = st[o + 2]; half = st[o + 3]; h1 = st[o + 4]; h2 = st[o + 5]; }

const tmp = new Int32Array(256);
function legal() { const n = gen(tmp, false), all = Array.from(tmp.subarray(0, n)), r = []; for (const m of all) if (make(m)) { unmake(); r.push(m); } return r; }
const uci = m => sqName(m & 127) + sqName(m >> 7 & 127) + (m >> 18 & 7 ? ' pnbrqk'[m >> 18 & 7] : '');
const fromUci = u => legal().find(m => uci(m) === u) || 0;

/* Static exchange: what a capture on one square nets once everyone has recaptured. */
const occ = [];
function leastAttacker(s, by, gone) {
  let best = 0, bv = 1e9; const L = list[by], C = cnt[by];
  for (let i = 0; i < C; i++) {
    const a = L[i]; if (gone.includes(a) || a === s) continue; const t = bd[a] & 7, v = t === 6 ? 20000 : VAL[t]; if (v >= bv) continue;
    const d = s - a; let ok = false;
    if (t === 1) ok = by ? d === -15 || d === -17 : d === 15 || d === 17;
    else if (t === 2) ok = N_OFF.includes(d); else if (t === 6) ok = K_OFF.includes(d);
    else for (const o of SLIDE[t]) { if (d % o || d / o <= 0 || d / o > 7) continue; let q = a + o; while (!(q & 0x88) && q !== s && (!bd[q] || gone.includes(q))) q += o; if (q === s) { ok = true; break; } }
    if (ok) { best = a; bv = v; if (t === 1) break; }
  }
  return bv === 1e9 ? -1 : best;
}
function see(m) {
  const a = m & 127, b = m >> 7 & 127, cap = m >> 14 & 7, pr = m >> 18 & 7, gone = [a], g = [VAL[cap] + (pr ? VAL[pr] - 100 : 0)];
  let on = pr ? VAL[pr] : (bd[a] & 7) === 6 ? 20000 : VAL[bd[a] & 7], c = side ^ 1, d = 0;
  for (;;) { const x = leastAttacker(b, c, gone); if (x < 0) break; d++; g[d] = on - g[d - 1]; on = (bd[x] & 7) === 6 ? 20000 : VAL[bd[x] & 7]; gone.push(x); c ^= 1; if (d > 30) break; }
  while (d) { g[d - 1] = -Math.max(-g[d - 1], g[d]); d--; }
  return g[0];
}

function evaluate() {
  const p = ph > 24 ? 24 : ph; let v = (mg * p + eg * (24 - p)) / 24 | 0;
  if (ph <= 6) { /* few pieces left: drive the losing king to the edge */
    const w = v > 300 ? 0 : v < -300 ? 1 : -1;
    if (w >= 0) { const l = king[w ^ 1], k = king[w], lr = l >> 4, lf = l & 7, cd = Math.max(3 - lr, lr - 4) + Math.max(3 - lf, lf - 4), kd = Math.abs(lr - (k >> 4)) + Math.abs(lf - (k & 7)), bonus = cd * 10 + (14 - kd) * 4; v += w ? -bonus : bonus; }
  }
  return side ? -v : v;
}

/* ---------- search ---------- */
const TTN = 1 << 18, TM = TTN - 1, tk1 = new Int32Array(TTN), tk2 = new Int32Array(TTN), tmv = new Int32Array(TTN), tsc = new Int16Array(TTN), tdp = new Int8Array(TTN), tfl = new Int8Array(TTN);
const killers = new Int32Array(128 * 2), hist = new Int32Array(16 * 128);
const mvs = [], scs = []; for (let i = 0; i < 128; i++) { mvs.push(new Int32Array(256)); scs.push(new Int32Array(256)); }
let nodes = 0, limit = Infinity, stopped = false;
function clearTT() { tfl.fill(0); hist.fill(0); killers.fill(0); }

function order(n, ply, ttm) {
  const M = mvs[ply], S = scs[ply];
  for (let i = 0; i < n; i++) { const m = M[i], c = m >> 14 & 7, pr = m >> 18 & 7; S[i] = m === ttm ? 1e9 : c ? 1e7 + VAL[c] * 16 - VAL[bd[m & 127] & 7] + pr * 100 : pr === 5 ? 9e6 : m === killers[ply * 2] ? 8e6 : m === killers[ply * 2 + 1] ? 7e6 : hist[bd[m & 127] * 128 + (m >> 7 & 127)]; }
}
function pick(i, n, ply) { const M = mvs[ply], S = scs[ply]; let b = i; for (let j = i + 1; j < n; j++) if (S[j] > S[b]) b = j; if (b !== i) { let t = M[i]; M[i] = M[b]; M[b] = t; t = S[i]; S[i] = S[b]; S[b] = t; } return M[i]; }

function quiesce(alpha, beta, ply) {
  nodes++; if (ply > 100) return evaluate();
  const chk = inCheck(); let best = -MATE + ply;
  if (!chk) { best = evaluate(); if (best >= beta) return best; if (best > alpha) alpha = best; }
  const base = best, n = gen(mvs[ply], !chk); order(n, ply, 0); let any = false;
  for (let i = 0; i < n; i++) {
    const m = pick(i, n, ply), c = m >> 14 & 7;
    if (!chk) { if (c && base + VAL[c] + 200 + (m >> 18 & 7 ? 850 : 0) < alpha) continue; if (c && VAL[c] < VAL[bd[m & 127] & 7] && see(m) < 0) continue; }
    if (!make(m)) continue; any = true; const v = -quiesce(-beta, -alpha, ply + 1); unmake();
    if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) break; } }
  }
  return chk && !any ? -MATE + ply : best;
}
function repeated() { for (let i = sp - 2, e = Math.max(0, sp - half); i >= e; i -= 2) if (st[i * 9 + 4] === h1 && st[i * 9 + 5] === h2) return true; return false; }

function search(depth, alpha, beta, ply, canNull) {
  if (nodes > limit) { stopped = true; return 0; }
  if (half >= 100 || repeated()) return 0;
  const chk = inCheck(); if (chk) depth++;
  if (depth <= 0 || ply > 90) return quiesce(alpha, beta, ply);
  nodes++;
  if (alpha < -MATE + ply) alpha = -MATE + ply; if (beta > MATE - ply - 1) beta = MATE - ply - 1; if (alpha >= beta) return alpha;
  const e = h1 & TM; let ttm = 0; const pvNode = beta - alpha > 1;
  if (tfl[e] && tk1[e] === h1 && tk2[e] === h2) {
    ttm = tmv[e];
    if (tdp[e] >= depth) { let v = tsc[e]; if (v > MATEISH) v -= ply; else if (v < -MATEISH) v += ply; const f = tfl[e]; if (f === 1 || (f === 2 && v >= beta) || (f === 3 && v <= alpha)) if (!pvNode || f === 1) return v; }
  }
  if (canNull && !chk && !pvNode && depth >= 3 && ph > 4 && evaluate() >= beta) { nullMove(); const v = -search(depth - 3, -beta, -beta + 1, ply + 1, false); unNull(); if (stopped) return 0; if (v >= beta && v < MATEISH) return v; }
  const a0 = alpha, n = gen(mvs[ply], false); order(n, ply, ttm); let best = -Infinity, bm = 0, k = 0;
  for (let i = 0; i < n; i++) {
    const m = pick(i, n, ply), quiet = !(m >> 14 & 15) && !(m >> 18 & 7);
    if (!make(m)) continue; k++; let v;
    if (k === 1) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
    else {
      let r = 0; if (depth >= 3 && k > 6 && quiet && !chk && !inCheck()) r = k > 16 ? 2 : 1;
      v = -search(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
      if (r && v > alpha) v = -search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
      if (v > alpha && v < beta) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
    }
    unmake(); if (stopped) return 0;
    if (v > best) { best = v; bm = m; if (v > alpha) { alpha = v; if (v >= beta) { if (quiet) { if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; } hist[bd[m & 127] * 128 + (m >> 7 & 127)] += depth * depth; } break; } } }
  }
  if (!k) return chk ? -MATE + ply : 0;
  tk1[e] = h1; tk2[e] = h2; tmv[e] = bm; tdp[e] = depth; tsc[e] = best > MATEISH ? best + ply : best < -MATEISH ? best - ply : best; tfl[e] = best >= beta ? 2 : best <= a0 ? 3 : 1;
  return best;
}

/* Thinks about the current position. opt.skip: moves to leave out. Returns the best move and its score for the side to move.
   opt.each(depth, move, score) is called after every finished depth. */
function think(depth, opt) {
  opt = opt || {}; const skip = opt.skip || [], root = legal().filter(m => !skip.includes(m)); nodes = 0; limit = opt.nodes || Infinity; stopped = false;
  if (!root.length) return { move: 0, score: inCheck() ? -MATE : 0, depth: 0, nodes: 0 };
  killers.fill(0); for (let i = 0; i < hist.length; i++) hist[i] >>= 3;
  root.sort((a, b) => ((b >> 14 & 7) * 100 - (bd[b & 127] & 7)) - ((a >> 14 & 7) * 100 - (bd[a & 127] & 7)));
  let res = { move: root[0], score: 0, depth: 0, nodes: 0 }; const A = opt.alpha === undefined ? -Infinity : opt.alpha, B = opt.beta === undefined ? Infinity : opt.beta;
  for (let d = 1; d <= depth; d++) {
    let alpha = A, best = -Infinity, bm = 0;
    for (let i = 0; i < root.length; i++) {
      make(root[i]); let v;
      if (i === 0 || best === -Infinity) v = -search(d - 1, -B, -alpha, 1, true);
      else { v = -search(d - 1, -alpha - 1, -alpha, 1, true); if (v > alpha && v < B && !stopped) v = -search(d - 1, -B, -alpha, 1, true); }
      unmake(); if (stopped) break;
      if (v > best) { best = v; bm = root[i]; if (v > alpha) alpha = v; if (v >= B) break; }
    }
    if (stopped) break;
    root.splice(root.indexOf(bm), 1); root.unshift(bm); res = { move: bm, score: best, depth: d, nodes }; if (opt.each) opt.each(d, bm, best);
    if (best > MATE - d - 1 || best < -MATE + d + 1) break;
  }
  res.nodes = nodes; return res;
}
/* The line the last search expects, starting with its best move and read on from its table: up to n moves. */
function expected(first, n) { const r = []; let m = first; while (m && r.length < n) { make(m); r.push(m); const e = h1 & TM; m = tfl[e] && tk1[e] === h1 && tk2[e] === h2 && tmv[e] ? legal().find(x => x === tmv[e]) : 0; } for (let i = 0; i < r.length; i++) unmake(); return r; }
/* Scores every legal move at a small depth. Best first. */
function scoreMoves(depth) { nodes = 0; limit = Infinity; stopped = false; const r = []; for (const m of legal()) { make(m); const v = -search(depth - 1, -Infinity, Infinity, 1, true); unmake(); r.push([m, v]); } return r.sort((a, b) => b[1] - a[1]); }

function san(m) {
  const a = m & 127, b = m >> 7 & 127, t = bd[a] & 7, cap = m >> 14 & 15, pr = m >> 18 & 7; let s;
  if (m >> 21 === 2) s = b > a ? 'O-O' : 'O-O-O';
  else if (t === 1) s = (cap ? FILES[a & 7] + 'x' : '') + sqName(b) + (pr ? '=' + LET[pr] : '');
  else { const same = legal().filter(x => x !== m && (x >> 7 & 127) === b && (bd[x & 127] & 7) === t); let d = ''; if (same.length) { if (!same.some(x => (x & 7) === (a & 7))) d = FILES[a & 7]; else if (!same.some(x => (x >> 4 & 7) === (a >> 4))) d = String((a >> 4) + 1); else d = sqName(a); } s = LET[t] + d + (cap ? 'x' : '') + sqName(b); }
  make(m); const chk = inCheck(), none = !legal().length; unmake(); return s + (chk ? none ? '#' : '+' : '');
}
/* Material for one side minus the other, in points (pawn 1, knight 3, bishop 3, rook 5, queen 9). */
const PTS = [0, 1, 3, 3, 5, 9, 0];
function material(c) { let v = 0; for (let s = 0; s < 120; s++) if (!(s & 0x88) && bd[s]) v += bd[s] >> 3 === c ? PTS[bd[s] & 7] : -PTS[bd[s] & 7]; return v; }

root.Chess = { suits: (p, s) => p >> 3 ? -MG[p * 128 + s] : MG[p * 128 + s], VAL, PTS, MATE, MATEISH, bd, load, fen, legal, make, unmake, uci, fromUci, san, see, attacked, inCheck, pass: nullMove, unpass: unNull, evaluate, think, expected, scoreMoves, clearTT, material, sqName, sqFrom, leastAttacker, SLIDE, N_OFF, K_OFF,
  get side() { return side; }, get kings() { return king; }, get phase() { return ph; }, get nodes() { return nodes; }, get hash() { return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36); }, get half() { return half; }, get ply() { return sp; }, repeated,
  perft(d) { if (!d) return 1; let n = 0; for (const m of legal()) { make(m); n += this.perft(d - 1); unmake(); } return n; } };
})(typeof self !== 'undefined' ? self : globalThis);
