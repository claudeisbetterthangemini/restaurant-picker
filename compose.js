/* Endless chess puzzles: sets up rare tactics on purpose.
   Takes a natural position, moves a few pieces so the pattern could exist (a rook lined up behind a knight, one defender with
   two jobs), evens out the material, and asks this engine whether the tactic really works. What passes still has to win
   Stockfish's approval like every other puzzle. Needs engine.js and tactics.js first. */
(function (root) {
'use strict';
const C = root.Chess, T = root.Tactics, rnd = () => Math.random(), pick = a => a[Math.floor(rnd() * a.length)], off = s => (s & 0x88) !== 0;
const DIAG = [-17, -15, 15, 17], STR = [-16, -1, 1, 16], ALL = [...DIAG, ...STR], PTS = [0, 1, 3, 3, 5, 9, 0], SQ = []; for (let s = 0; s < 120; s++) if (!off(s)) SQ.push(s);
const dist = (a, b) => Math.max(Math.abs((a >> 4) - (b >> 4)), Math.abs((a & 7) - (b & 7)));
let b, us, them, kept;                                    /* the board being set up; kept: squares that must stay as they are */
const mine = t => us << 3 | t, theirs = t => them << 3 | t, kingAt = c => SQ.find(s => b[s] === (c << 3 | 6));
const free = s => !off(s) && !b[s];
/* puts a piece on s, moving one of the same kind there if the side has a spare */
function put(p, s) { if (off(s) || (b[s] & 7) === 6 || kept.has(s)) return false; const spare = SQ.filter(x => b[x] === p && !kept.has(x)); if (spare.length) b[pick(spare)] = 0; b[s] = p; kept.add(s); return true; }
function ray(s, d, n) { const r = []; for (let q = s + d; !off(q) && r.length < n; q += d) r.push(q); return r; }
const clear = (s, d, n) => { for (let i = 1, q = s + d; i < n; i++, q += d) { if (off(q) || (b[q] & 7) === 6 || kept.has(q)) return false; b[q] = 0; } return true; };
const seesFrom = (t, s) => t === 2 ? C.N_OFF.map(o => s + o).filter(q => !off(q)) : t === 6 ? C.K_OFF.map(o => s + o).filter(q => !off(q)) : t < 3 || !C.SLIDE[t] ? [] : C.SLIDE[t].flatMap(d => { const r = []; for (let q = s + d; !off(q); q += d) { r.push(q); if (b[q]) break; } return r; });
/* somewhere a piece of kind t could attack s from */
const spotFor = (t, s, no) => { const o = seesFrom(t, s).filter(q => !b[q] && !(no || []).includes(q)); if (!o.length) return -1; const q = pick(o), z = pick(o), p = mine(t); return C.suits(p, z) > C.suits(p, q) ? z : q; };
const slider = d => DIAG.includes(d) ? pick([3, 3, 5]) : pick([4, 4, 5]);

const SETUPS = {
  /* a line piece behind a jumper, both aimed at the king */
  'Double check'(big) { const k = big || kingAt(them), d = pick(ALL), r = ray(k, d, 6); if (r.length < 2) return false; const f = Math.floor(rnd() * Math.min(3, r.length - 1)), e = f + 1 + Math.floor(rnd() * (r.length - f - 1)), t = slider(d); if (!clear(k, d, e + 1)) return false; const front = pick(DIAG.includes(d) ? [2, 2, 4] : [2, 2, 3]); return put(mine(front), r[f]) && put(mine(t), r[e]); },
  'Discovered attack'() { const q = SQ.filter(s => b[s] === theirs(5) || b[s] === theirs(4)); if (!q.length) return false; kept.add(q[0]); return SETUPS['Double check'](pick(q)); },
  /* two of their pieces on one line, with a line piece of ours able to reach it */
  Skewer() { const k = rnd() < 0.6 ? kingAt(them) : SQ.find(s => b[s] === theirs(5)); if (!k) return false; kept.add(k); const d = pick(ALL), back = ray(k, d, 5), front = ray(k, -d, 5); if (!back.length || !front.length) return false; const i = Math.floor(rnd() * Math.min(3, back.length)), j = Math.floor(rnd() * front.length); if (!clear(k, d, i + 1) || !clear(k, -d, j + 1)) return false; if (!put(theirs((b[k] & 7) === 5 ? pick([4, 2, 3]) : pick([5, 4, 4])), back[i])) return false; const x = front[j]; if (b[x] && (b[x] & 7) === 6) return false; b[x] = 0; const t = slider(d), s = spotFor(t, x); return s >= 0 && put(mine(t), s); },
  /* one defender, two jobs */
  Deflection() { const D = SQ.filter(s => b[s] && b[s] >> 3 === them && (b[s] & 7) > 1); if (!D.length) return false; const d = pick(D); kept.add(d); const S = seesFrom(b[d] & 7, d).filter(s => (b[s] & 7) !== 6 && !(b[s] && b[s] >> 3 === us && (b[s] & 7) === 5)); if (S.length < 2) return false; const x = pick(S), y = pick(S.filter(s => s !== x)); if (!put(theirs(pick([2, 3, 4])), x)) return false; if (rnd() < 0.6 && !put(theirs(pick([1, 2, 3, 4])), y)) return false; const t = pick([2, 3, 4, 5]), u = pick([4, 5, 3]), p = spotFor(t, x), q = spotFor(u, y, [p]); return p >= 0 && q >= 0 && put(mine(t), p) && put(mine(u), q); },
  'Removing the defender'() { const D = SQ.filter(s => b[s] && b[s] >> 3 === them && [2, 3, 4].includes(b[s] & 7)); if (!D.length) return false; const d = pick(D); kept.add(d); const S = seesFrom(b[d] & 7, d).filter(s => (b[s] & 7) !== 6); if (!S.length) return false; const x = pick(S); if (!put(theirs(pick([2, 3, 4, 5])), x)) return false; const t = pick([2, 3, 4]), u = pick([3, 4, 5]), p = spotFor(t, d), q = spotFor(u, x, [p]); return p >= 0 && q >= 0 && put(mine(t), p) && put(mine(u), q); },
  /* a block on the line between a defender and what it guards */
  Interference() { const d = pick(ALL), e = SQ.filter(s => (b[s] & 7) !== 6); const s = pick(e), r = ray(s, d, 6); if (r.length < 3) return false; const i = 2 + Math.floor(rnd() * (r.length - 2)); if (!clear(s, d, i + 1) || !put(theirs(slider(d)), s) || !put(theirs(pick([2, 3, 4, 5])), r[i])) return false; const m = r[Math.floor(rnd() * i)], t = pick([2, 3, 4]), p = spotFor(t, m), u = pick([3, 4, 5]), q = spotFor(u, r[i], [p]); return p >= 0 && q >= 0 && put(mine(t), p) && put(mine(u), q); },
  /* our line piece, theirs, then the target, and a second attacker */
  'X-ray'() { const d = pick(ALL), t = pick(SQ.filter(s => (b[s] & 7) !== 6)), r = ray(t, d, 7); if (r.length < 2) return false; const i = Math.floor(rnd() * (r.length - 1)), j = i + 1 + Math.floor(rnd() * (r.length - i - 1)); if (!clear(t, d, j + 1) || !put(theirs(slider(d)), r[i]) || !put(mine(slider(d)), r[j])) return false; if (rnd() < 0.8 && !put(theirs(pick([2, 3, 4])), t)) return false; const u = pick([2, 3, 4, 5]), q = spotFor(u, t); return q >= 0 && put(mine(u), q); },
  /* bait next to the king, and a knight ready to fork */
  Attraction() { const k = kingAt(them), n = C.K_OFF.map(o => k + o).filter(s => !off(s) && (b[s] & 7) !== 6); const x = pick(n), F = C.N_OFF.map(o => x + o).filter(free); if (!F.length) return false; const y = pick(F), G = C.N_OFF.map(o => y + o).filter(s => !off(s) && s !== x && (b[s] & 7) !== 6 && dist(s, k) > 0); if (!G.length || !put(theirs(pick([5, 5, 4])), pick(G))) return false; const from = C.N_OFF.map(o => y + o).filter(s => free(s)); if (!from.length || !put(mine(2), pick(from))) return false; const u = pick([4, 3, 5]), q = spotFor(u, x, [y]); return q >= 0 && put(mine(u), q); },
  /* a castled king shut in by its own pawns */
  'Back-rank mate'() { const r = them ? 112 : 0, f = pick([6, 6, 7, 1, 2]), w = them ? -16 : 16, k = kingAt(them); b[k] = 0; const s = r + f; if (kept.has(s) || (b[s] & 7) === 6) return false; b[s] = theirs(6); kept.add(s); for (const o of [-1, 0, 1]) { const q = s + w + o; if (!off(q)) { if ((b[q] & 7) === 6) return false; b[q] = theirs(1); kept.add(q); } } for (const o of [-1, 1]) { const q = s + o; if (!off(q) && (b[q] & 7) !== 6 && rnd() < 0.8) b[q] = 0; }
    const g = pick([0, 1, 2, 3, 4, 5, 6, 7].filter(x => Math.abs(x - f) > 1)); if (!clear(r + g, w, 5)) return false; const q = r + g + w * (3 + Math.floor(rnd() * 3)); return !off(q) && put(mine(4), q) && (rnd() < 0.5 || put(theirs(pick([4, 5])), r + pick([0, 1, 2, 3, 4, 5, 6, 7].filter(x => free(r + x)).concat([g])))) && (rnd() < 0.4 || (() => { const z = pick(SQ.filter(free)); return put(mine(5), z); })()); },
  /* the king in the corner, a knight near, the queen on the long diagonal */
  'Smothered mate'() { const left = rnd() < 0.15, r = them ? 112 : 0, w = them ? -16 : 16, m = x => left ? 7 - x : x, at = (up, f) => r + w * up + m(f), k = kingAt(them); b[k] = 0; const h = at(0, 7), g = at(0, 6), kk = rnd() < 0.5 ? h : g; for (const s of [h, g, at(0, 5), at(1, 6), at(1, 7), at(1, 5)]) if ((b[s] & 7) === 6 || kept.has(s)) return false; for (const s of [h, g]) b[s] = 0; b[kk] = theirs(6); b[at(1, 6)] = theirs(1); b[at(1, 7)] = theirs(1); b[at(1, 5)] = rnd() < 0.3 ? theirs(1) : 0; for (const s of [kk, at(1, 6), at(1, 7), at(1, 5)]) kept.add(s); if (!put(theirs(4), pick([at(0, 5), at(0, 4), at(0, 3)]))) return false; const N = pick([at(3, 6), at(3, 4), at(2, 3), at(1, 5)]); kept.delete(N); if ((b[N] & 7) === 6 || !put(mine(2), N)) return false; const D = [at(2, 4), at(3, 3), at(4, 2), at(5, 1)], i = Math.floor(rnd() * 4); for (let j = 0; j < i; j++) { if (kept.has(D[j]) || (b[D[j]] & 7) === 6) return false; b[D[j]] = 0; } return put(mine(5), D[i]); },
};
SETUPS['In-between move'] = () => SETUPS[pick(['Skewer', 'Deflection', 'Discovered attack', 'Attraction'])]();
SETUPS.Sacrifice = () => SETUPS[pick(['Attraction', 'Back-rank mate', 'Double check', 'Deflection'])]();

function toFen(side) { let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let i = 0; i < 8; i++) { const p = b[r * 16 + i]; if (!p) e++; else { const l = ' PNBRQK'[p & 7]; f += (e || '') + (p >> 3 ? l.toLowerCase() : l); e = 0; } } f += (e || '') + (r ? '/' : ''); } return f + (side ? ' b' : ' w') + ' - - 0 ' + (18 + Math.floor(rnd() * 20)); }
/* Evens the material by taking loose extras off the board. Aims for level, or the player slightly behind. */
function level() {
  const sum = () => SQ.reduce((v, s) => v + (b[s] ? (b[s] >> 3 === us ? 1 : -1) * PTS[b[s] & 7] : 0), 0), goal = pick([0, 0, -1, -2, -3]);
  for (let i = 0; i < 8; i++) { const v = sum() - goal; if (v === 0) break; const c = v > 0 ? us : them, o = SQ.filter(s => b[s] && b[s] >> 3 === c && !kept.has(s) && (b[s] & 7) !== 6 && PTS[b[s] & 7] <= Math.abs(v)); if (!o.length) break; o.sort((x, y) => PTS[b[y] & 7] - PTS[b[x] & 7]); b[o[Math.floor(rnd() * Math.min(2, o.length))]] = 0; }
  const v = sum(); return v <= 1 && v >= -6;
}
function legalBoard() {
  if (SQ.some(s => b[s] && !(b[s] & 7))) return false;
  for (const c of [0, 1]) { const P = SQ.filter(s => b[s] && b[s] >> 3 === c), n = t => P.filter(s => (b[s] & 7) === t).length; if (n(6) !== 1 || n(1) > 8 || P.length > 16 || n(5) > 1 || n(4) > 2 || n(3) > 2 || n(2) > 2) return false; const B = P.filter(s => (b[s] & 7) === 3); if (B.length === 2 && ((B[0] >> 4) + B[0] - (B[1] >> 4) - B[1]) % 2 === 0) return false; const F = P.filter(s => (b[s] & 7) === 1); if (F.some(s => s < 16 || s > 111 || F.filter(q => (q & 7) === (s & 7)).length > 2)) return false; }
  return dist(kingAt(0), kingAt(1)) > 1;
}
/* A believable last move for the opponent: one of their pieces steps back to where it could have come from.
   If the player could take that piece, it is said to have just captured there. */
function lastMove(line) {
  us = C.side; them = us ^ 1;
  const c = [], hot = line.length > 2 ? line[2] >> 7 & 127 : -1;
  for (const s of SQ) { const p = C.bd[s]; if (!p || p >> 3 !== them || (p & 7) === 1) continue; const O = (p & 7) === 2 ? C.N_OFF : (p & 7) === 6 ? C.K_OFF : null, Y = O ? O.map(o => s + o).filter(q => !off(q) && !C.bd[q]) : C.SLIDE[p & 7].flatMap(d => { const r = []; for (let q = s + d; !off(q) && !C.bd[q]; q += d) r.push(q); return r; }); for (const y of Y) c.push([y, s]); }
  if (!c.length) return 0; const f = C.fen(), usK = C.kings[us], h = c.filter(x => x[1] === hot), [y, s] = h.length ? pick(h) : pick(c), p = C.bd[s];
  C.bd[y] = p; C.bd[s] = 0; const bad = C.attacked(usK, them); C.bd[s] = p; C.bd[y] = 0; if (bad) return 0;
  const took = s === hot && !(line[0] >> 14 & 15 && (line[0] >> 7 & 127) === s) ? us << 3 | pick([2, 3, 4]) : 0; return y | s << 7 | took << 14;
}
/* One try. The current position is the raw material. want: rows to go for. Returns { fen, last } or null. */
function compose(want) {
  const W = want.filter(t => SETUPS[t]); if (!W.length) return null; const goal = pick(W);
  us = C.side; them = us ^ 1; b = C.bd.slice(); kept = new Set(); if (!SETUPS[goal]() || !level() || !legalBoard()) return null;
  C.load(toFen(us)); if (C.attacked(C.kings[them], us) || C.inCheck()) return null;
  const quick = C.think(3, { nodes: 4000 }); if (quick.score < 120) return null;
  const a = C.think(5, { nodes: 40000 }); if (a.score < 200) return null; const ln = C.expected(a.move, 7); if (!ln.length) return null;
  const last = lastMove(ln), R = T.rows(T.name(ln, Math.min(3, ln.length), last >> 14 & 15 ? last >> 7 & 127 : -1)); if (!R.some(t => W.includes(t))) return null;
  return { fen: C.fen(), last, goal };
}
/* A small change to a working puzzle that could make it harder: another pair of pieces, another pawn, or a piece elsewhere.
   The squares the solution uses stay as they are. Returns a new position or null. */
function vary(fen, busy) {
  C.load(fen); us = C.side; them = us ^ 1; b = C.bd.slice(); kept = new Set(busy); const open = SQ.filter(s => !b[s] && !kept.has(s)), x = rnd();
  if (!open.length) return null; const add = p => { const o = SQ.filter(s => !b[s] && !kept.has(s) && !((p & 7) === 1 && (s < 32 || s > 95) && !(s >> 4 === (p >> 3 ? 6 : 1)))); if (!o.length) return false; let q = pick(o); for (let i = 0; i < 6; i++) { const z = pick(o); if (C.suits(p, z) > C.suits(p, q)) q = z; } b[q] = p; return true; };
  if (x < 0.4) { const t = pick([2, 3, 4, 5, 2, 3, 4]); if (!add(mine(t)) || !add(theirs(t === 2 || t === 3 ? pick([2, 3]) : t))) return null; }
  else if (x < 0.6) { if (!add(mine(1)) || !add(theirs(1))) return null; }
  else if (x < 0.7) { if (!add(theirs(pick([1, 1, 2, 3])))) return null; }
  else { const m = SQ.filter(s => b[s] && !kept.has(s)); if (!m.length) return null; const s = pick(m), p = b[s]; b[s] = 0; if (!add(p)) return null; }
  if (!legalBoard()) return null; C.load(toFen(us)); if (C.attacked(C.kings[them], us) || C.inCheck() || C.material(us) > 1 || C.material(us) < -7) return null; return C.fen();
}
root.Compose = { compose, vary, last: () => lastMove, SETUPS };
})(typeof self !== 'undefined' ? self : globalThis);
