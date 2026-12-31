/* Endless chess puzzles: names the tactics in a puzzle.
   Walks the solution, keeps a picture of the board at every step, and looks for each idea by its plain chess definition.
   Needs engine.js first. */
(function (root) {
'use strict';
const C = root.Chess;
const V = [0, 1, 3, 3, 5, 9, 99];                       /* what a piece is worth as a target */
const from = m => m & 127, to = m => m >> 7 & 127, cap = m => m >> 14 & 7, promo = m => m >> 18 & 7;
const off = s => (s & 0x88) !== 0, DIRS = [-17, -16, -15, -1, 1, 15, 16, 17], diag = d => d === 17 || d === -17 || d === 15 || d === -15;
const slides = (t, d) => t === 5 || (diag(d) ? t === 3 : t === 4);

/* ---------- questions about a picture of the board (b) ---------- */
function stepBetween(a, t) { for (const d of DIRS) for (let q = a + d, n = 1; !off(q) && n < 8; q += d, n++) if (q === t) return d; return 0; }
function onPath(a, t, x) { const d = stepBetween(a, t); if (!d) return false; for (let q = a + d; q !== t; q += d) if (q === x) return true; return false; }
function sees(b, s, t) {                                 /* does the piece on s attack t? */
  const p = b[s], k = p & 7, d = t - s; if (!p || s === t) return false;
  if (k === 1) return p >> 3 ? d === -15 || d === -17 : d === 15 || d === 17;
  if (k === 2) return C.N_OFF.includes(d); if (k === 6) return C.K_OFF.includes(d);
  const u = stepBetween(s, t); if (!u || !slides(k, u)) return false; for (let q = s + u; q !== t; q += u) if (b[q]) return false; return true;
}
const SQ = []; for (let s = 0; s < 120; s++) if (!off(s)) SQ.push(s);
const hitters = (b, t, c) => SQ.filter(s => b[s] && b[s] >> 3 === c && sees(b, s, t));
const kingOf = (b, c) => SQ.find(s => b[s] === (c << 3 | 6));
/* loose: can be taken for free or for less */
function loose(b, s) { const p = b[s], c = p >> 3, A = hitters(b, s, c ^ 1); if (!A.length) return false; const D = hitters(b, s, c); if (!D.length) return true; return Math.min(...A.map(a => V[b[a] & 7])) < V[p & 7]; }
/* the line on which a piece is pinned to its king, or 0 */
function pinLine(b, s) {
  const c = b[s] >> 3, k = kingOf(b, c); if (s === k) return 0; const d = stepBetween(k, s); if (!d) return 0;
  for (let q = k + d; q !== s; q += d) if (b[q]) return 0;
  for (let q = s + d; !off(q); q += d) if (b[q]) return b[q] >> 3 !== c && slides(b[q] & 7, d) ? d : 0;
  return 0;
}
const alongPin = (s, t, d) => { const u = stepBetween(s, t); return u === d || u === -d; };

/* line: every move from the puzzle's start, the player's and the replies in turn. own: how many of them are the puzzle itself.
   retake: the opponent's last move was a capture on this square (or -1). */
function name(line, own, retake) {
  own = own || line.length; const us = C.side, them = us ^ 1, B = [], K = [], L = [], out = []; let made = 0;
  const add = t => { if (!out.includes(t)) out.push(t); }, start = C.material(us), phase = C.phase; let low = 0;
  const shot = () => { B.push(C.bd.slice()); K.push(C.inCheck()); L.push(C.legal()); };
  shot(); for (const m of line) { C.make(m); made++; shot(); if (made % 2 && made > 1 && made <= Math.max(own, 5)) low = Math.min(low, C.material(us) - start); }
  while (made--) C.unmake();
  const N = line.length, solved = Math.ceil(own / 2), last = own - 1, mate = own === N && K[N] && !L[N].length;

  for (let i = 0; i < N; i += 2) {
    const m = line[i], a = from(m), t = to(m), b0 = B[i], b1 = B[i + 1], pc = b0[a] & 7, k = kingOf(b1, them), chk = K[i + 1], got = cap(m), mine = i < own;
    if (mine) {
      if (promo(m)) add(promo(m) === 5 ? 'Promotion' : 'Underpromotion');
      if (m >> 21 === 1) add('En passant');
      if (chk) { const direct = sees(b1, t, k), n = hitters(b1, k, us).length; if (n > 1) add('Double check'); else if (!direct) add('Discovered check'); }
      if (i === last && mate) {
        const home = them ? 7 : 0, fwd = them ? -16 : 16;
        if (k >> 4 === home && (pc === 4 || pc === 5) && t >> 4 === home && [-1, 0, 1].every(f => { const s = k + fwd + f; return off(s) || (b1[s] && b1[s] >> 3 === them); })) add('Back-rank mate');
        if (pc === 2 && C.K_OFF.every(o => off(k + o) || (b1[k + o] && b1[k + o] >> 3 === them))) add('Smothered mate');
      }
      /* pin: an enemy piece that seems to guard something cannot move, or a pinned piece is attacked by less */
      for (const s of SQ) {
        const p = b1[s]; if (!p || p >> 3 !== them || (p & 7) === 6) continue; const d = pinLine(b1, s); if (!d) continue;
        if (SQ.some(x => b1[x] && b1[x] >> 3 === us && sees(b1, s, x) && !alongPin(s, x, d) && (V[b1[x] & 7] > V[p & 7] || !hitters(b1, x, us).length) && (x === t || !(pinLine(b0, s) && sees(b0, s, x))))) add('Pin');
        else { /* this very move pins something worth more than the pinning piece */
          let q = s + d; while (!b1[q]) q += d; if (q === t && !pinLine(b0, s) && V[p & 7] > V[b1[q] & 7] && (hitters(b1, q, us).length || !sees(b1, s, q))) add('Pin');
        }
      }
    }
    if (i < 2 || !(i < own || i === own + 1 || i === own)) continue;
    /* from here on: a move that cashes in on the one before. a0 -> t0 was the player's last move, r0 -> r1 the reply. */
    const pm = line[i - 2], rm = line[i - 1], a0 = from(pm), t0 = to(pm), r0 = from(rm), r1 = to(rm), bp = B[i - 2], bm = B[i - 1], forced = r1 === t0 || K[i - 1] || L[i - 1].length < 4;
    const win = got && (V[got] > V[pc] || !hitters(b1, t, them).length), slider = pc >= 3 && pc <= 5, matesHere = i === N - 1 && K[N] && !L[N].length;
    /* fork: one piece hit two targets and now takes one */
    if (got && a === t0 && t !== r1 && (bm[t0] & 7) !== 6) {
      const T = SQ.filter(s => bm[s] && bm[s] >> 3 === them && sees(bm, t0, s) && ((bm[s] & 7) === 6 || V[bm[s] & 7] > V[bm[t0] & 7] || ((bm[s] & 7) > 1 && !hitters(bm, s, them).length)));
      if (T.length > 1 && T.includes(t)) add('Fork');
    }
    /* skewer: the piece in front stepped aside and the one behind falls */
    if (win && slider && a === t0 && r1 !== t && onPath(a, t, r0) && V[bm[r0] & 7] > V[got]) add('Skewer');
    /* discovered attack: the last move got out of this piece's way */
    if (got && slider && a !== t0 && r1 !== t && onPath(a, t, a0) && pm >> 21 !== 2) add('Discovered attack');
    /* removing the defender: the last move took what was guarding this square */
    if (((got && V[got] <= V[pc] && !hitters(b0, t, them).length) || matesHere) && cap(pm) && !K[i - 2] && t !== r1 && t !== t0 && a !== t0 && sees(bp, t0, t)) add('Removing the defender');
    /* deflection: the reply was forced to leave its post */
    if (((bm[r0] & 7) !== 6 || !matesHere) && (promo(m) || matesHere || (got && V[got] <= V[pc])) && (r1 === t0 || K[i - 1]) && !(V[cap(pm)] >= V[bp[a0] & 7]) && t !== r1 && t !== t0 && sees(bm, r0, t) && !sees(b0, r1, t)) add('Deflection');
    /* attraction: a big piece was lured onto t0 and is hit there */
    if (r1 === t0 && (b0[r1] & 7) >= 4 && !(cap(pm) && V[cap(pm)] >= V[bp[a0] & 7])) {
      const lured = b0[r1] & 7; if (lured === 6 ? chk && hitters(b1, r1, us).includes(t) : sees(b1, t, r1) && i + 2 < N && to(line[i + 2]) === r1 || t === r1) if (lured === 6 || t !== r1) add('Attraction');
    }
    /* trapped piece: it was attacked and had nowhere safe to go */
    if (got > 1 && i - 2 < own) {
      const s = r1 === t ? r0 : t, p = bm[s];
      if (p && p >> 3 === them && (p & 7) > 1 && (p & 7) < 6 && !K[i - 1] && loose(bm, s) && L[i - 1].filter(x => from(x) === s).every(x => { if (V[cap(x)] >= V[p & 7]) return false; const y = bm.slice(); y[to(x)] = p; y[s] = 0; return loose(y, to(x)); }) && !pinLine(bm, s)) add('Trapped piece');
    }
    /* interference: a piece now stands between a defender and what it guarded */
    if (win && t !== r1 && t !== t0) for (const s of hitters(bp, t, them)) if ((bp[s] & 7) >= 3 && (bp[s] & 7) <= 5 && s !== t0 && s !== r0 && (onPath(s, t, t0) || onPath(s, t, r1))) add('Interference');
    /* x-ray: recapturing through the piece that just took */
    if (got && slider && r1 === t && t0 === t && onPath(a, t, r0)) add('X-ray');
    /* in-between move: the expected recapture waited while something stronger came first */
    if (i === 2 && retake === t && t !== t0 && got && r1 !== t && L[0].includes(m)) add('In-between move');
  }
  if (phase <= 7 && !mate) { let n = 0; for (let i = 0; i < own; i++) { if (i % 2 === 0 && !K[i + 1] && !cap(line[i]) && !promo(line[i]) && L[i + 1].length && L[i + 1].length < 18 && stuck(line[i])) { add('Zugzwang'); break; } C.make(line[i]); n++; } while (n--) C.unmake(); }
  /* a piece with no safe square after the player's move, which then falls */
  if (!mate && own < N && !K[own]) for (const s of SQ) {
    const b = B[own], p = b[s]; if (!p || p >> 3 !== them || (p & 7) < 2 || (p & 7) === 6 || out.includes('Trapped piece') || pinLine(b, s)) continue;
    let at = s, falls = false; for (let i = own; i < N && !falls; i++) { if (i % 2 === 0 && to(line[i]) === at) falls = true; else if (i % 2 && from(line[i]) === at) at = to(line[i]); }
    if (!falls || (own > 1 && to(line[own - 1]) === s)) continue; const go = L[own].filter(x => from(x) === s);
    if ((loose(b, s) || (p & 7) < 5) && go.every(x => { if (V[cap(x)] >= V[p & 7]) return false; const y = b.slice(); y[to(x)] = p; y[s] = 0; return loose(y, to(x)); }) && !SQ.some(x => b[x] && b[x] >> 3 === us && V[b[x] & 7] > V[p & 7] && (b[x] & 7) < 6 && loose(b, x))) {
      const before = B[own - 1], had = SQ.some(x => { if (before[x] && before[x] >> 3 === them) return false; if (!sees(before, s, x)) return false; const y = before.slice(); y[x] = p; y[s] = 0; return !loose(y, x); }); if (had || loose(b, s)) add('Trapped piece');
    }
  }
  /* a pawn the player pushed goes on to promote */
  if (!mate && !out.some(x => /romotion/.test(x))) for (let i = 0; i < own; i += 2) if ((B[i][from(line[i])] & 7) === 1) { let at = to(line[i]); for (let j = i + 2; j < N; j += 2) if (from(line[j]) === at) { at = to(line[j]); if (promo(line[j])) add('Advanced pawn'); } }
  if (low <= -2) add('Sacrifice');
  const m0 = line[0]; if (!mate && cap(m0) > 1 && !K[0] && retake !== to(m0) && !hitters(B[0], to(m0), them).length) add('Hanging piece');
  const far = line.some((m, i) => i % 2 === 0 && i < own && (B[i][from(m)] & 7) === 1 && !promo(m) && (us ? 7 - (to(m) >> 4) : to(m) >> 4) === 6); if (far) add('Advanced pawn');
  if (mate) out.unshift('Mate in ' + solved);
  if (!out.length) {
    if (!cap(m0) && !K[1]) { C.make(m0); C.pass(); const z = C.think(4, { nodes: 20000 }); C.unpass(); C.unmake(); add(z.score > C.MATEISH ? 'Mate threat' : 'Quiet move'); }
    else add(cap(m0) ? 'Winning exchange' : 'Winning check');
  }
  if (phase <= 10) add('Endgame');
  return out;
}
/* zugzwang: the win is there only because the opponent has to move */
function stuck(m) {
  C.make(m); const now = -C.think(10, { nodes: 90000 }).score; C.pass(); const idle = C.think(10, { nodes: 90000 }).score; C.unpass(); C.unmake();
  return now >= 130 && now - idle >= 130 && idle < 110;
}

/* The rows a player is scored on. Several names can share a row; anything without a real tactic lands in OTHER. */
const OTHER = 'No named tactic';
const ROWS = ['Fork', 'Pin', 'Skewer', 'Discovered attack', 'Double check', 'Deflection', 'Attraction', 'Removing the defender', 'Trapped piece', 'Hanging piece', 'Interference', 'X-ray', 'In-between move', 'Sacrifice', 'Advanced pawn', 'Zugzwang', 'Mate threat', 'Checkmate', 'Back-rank mate', 'Smothered mate', 'Endgame'];
const SAME = { 'Discovered check': 'Discovered attack', Promotion: 'Advanced pawn', Underpromotion: 'Advanced pawn' };
function rows(names) { const r = []; for (const n of names || []) { const x = /^Mate in/.test(n) ? 'Checkmate' : SAME[n] || n; if (ROWS.includes(x) && !r.includes(x)) r.push(x); } return r.some(x => x !== 'Endgame') ? r : r.concat(OTHER); }

/* What the player reads after a puzzle: always the names in ROWS, so it matches the list, with any finer detail in brackets. */
const DETAIL = { 'Discovered check': 'with check', Promotion: 'promotes', Underpromotion: 'underpromotes' };
function describe(names) {
  const R = rows(names), more = {}; for (const n of names || []) { if (R.includes(n)) continue; const x = /^Mate in/.test(n) ? 'Checkmate' : SAME[n] || (R.includes(OTHER) ? OTHER : R[0]); (more[x] = more[x] || []).push(DETAIL[n] || n[0].toLowerCase() + n.slice(1)); }
  return R.map(r => r + (more[r] ? ' (' + more[r].join(', ') + ')' : '')).join(', ');
}

/* ---------- how often each tactic should come up ----------
   results: [{ r: rows, k: 1 solved first try, .5 with a hint, 0 missed }], every puzzle ever, all counted the same.
   A tactic's share is proportional to its miss rate. With few tries the rate leans on the player's overall rate,
   as if they had already met four average puzzles of that kind, so one unlucky miss doesn't take over.
   OTHER is not a tactic, so it gets a flat tenth. */
const FLAT = 0.1, LEAN = 4; const MATES = ['Checkmate', 'Back-rank mate', 'Smothered mate'], ENDS = ['Endgame', 'Zugzwang', 'Advanced pawn'];
function shares(results) {
  const all = results.length ? results.reduce((s, e) => s + 1 - e.k, 0) : 0, base = (all + 0.35 * 10) / (results.length + 10), T = {}; let sum = 0;
  for (const t of ROWS) T[t] = { n: 0, miss: 0 }; T[OTHER] = { n: 0, miss: 0 };
  for (const e of results) for (const t of e.r) { T[t].n++; T[t].miss += 1 - e.k; }
  for (const t of ROWS) sum += T[t].rate = (T[t].miss + base * LEAN) / (T[t].n + LEAN);
  for (const t of ROWS) T[t].share = (1 - FLAT) * T[t].rate / sum; T[OTHER].share = FLAT; T[OTHER].rate = base; return T;
}
/* Picks the next puzzle: the tactic furthest behind its share, among tactics that have a puzzle near the target level
   (or within twice that distance when there is none closer).
   led: the tactic each recent puzzle was chosen for. Returns { p, lead } or null. */
function choose(pool, target, band, T, led, avoid) {
  const n = led.length, had = {}; for (const t of led) had[t] = (had[t] || 0) + 1; let best = null;
  const tag = b => pool.filter(p => Math.abs(p.rating - target) <= b).map(p => [p, rows(p.themes)]), near = tag(band), wide = tag(band * 2);
  for (const t of [...ROWS, OTHER]) {
    let fit = near.filter(x => x[1].includes(t)); if (!fit.length) fit = wide.filter(x => x[1].includes(t)); if (!fit.length) continue;
    /* only puzzles well above the player's level: half as often, or beginners would mostly face puzzles they can't solve */
    const hard = fit.every(x => x[0].rating > target + band), behind = T[t].share * (hard ? 0.5 : 1) * (n + 1) - (had[t] || 0) - (hard ? 0.4 : 0) - (t === avoid ? 0.5 : 0) + Math.random() * 0.2;
    if (!best || behind > best.behind) best = { behind, lead: t, fit };
  }
  if (!best) return null; let p = null, d = 1e9;      /* prefer puzzles from played-out games over set-up ones */
  for (const [q, r] of best.fit) { const x = Math.abs(q.rating - target) + (q.set ? 40 : 0) + 25 * (r.length - 1) + (r.includes('Checkmate') && !MATES.includes(best.lead) ? 90 : 0) + (r.includes('Endgame') && !ENDS.includes(best.lead) ? 80 : 0) + Math.random() * 40; if (x < d) { d = x; p = q; } }
  return { p, lead: best.lead };
}
root.Tactics = { name, rows, describe, shares, choose, ROWS, OTHER };
})(typeof self !== 'undefined' ? self : globalThis);
