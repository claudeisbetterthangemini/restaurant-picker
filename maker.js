/* Endless chess puzzles: the puzzle maker.
   Plays fast, imperfect games against itself. Whenever one side slips and the other gets exactly one winning move,
   that position becomes a puzzle. Needs engine.js first, then openings.js and model.js. */
(function (root) {
'use strict';
const C = root.Chess, think0 = C.think, { VAL, PTS, MATE, MATEISH } = C;

/* Winning chances from -1 to 1 for a score in hundredths of a pawn. */
const wc = s => s > MATEISH ? 1 : s < -MATEISH ? -1 : 2 / (1 + Math.exp(-0.006 * s)) - 1;
const scoreFor = w => w >= 1 ? 9999 : w <= -1 ? -9999 : -Math.log(2 / (w + 1) - 1) / 0.006;
const WIN = 160;   /* a score that counts as winning */
const GAP = 0.5;   /* the right move must beat every other move by this much winning chance */
const from = m => m & 127, to = m => m >> 7 & 127, cap = m => m >> 14 & 7, promo = m => m >> 18 & 7;

/* The only winning move here, or null. */
function onlyMove(depth, budget) {
  const a = C.think(depth, { nodes: budget }); if (!a.move) return null;
  if (a.score < WIN) { root.STAT && root.STAT('rej low'); return null; }
  const mate = a.score > MATEISH, last = mate && MATE - a.score === 1;
  if (last) return a;
  const skip = promo(a.move) === 5 ? C.legal().filter(m => from(m) === from(a.move) && to(m) === to(a.move)) : [a.move];
  const bound = Math.round(Math.min(90, scoreFor(wc(a.score) - GAP)));
  const b = C.think(depth, { nodes: budget, skip, alpha: bound - 1, beta: bound });
  if (b.move && b.score >= bound) { root.STAT && root.STAT('rej second'); return null; }
  a.thin = b.depth < Math.min(depth, 6) && b.move ? 1 : 0;
  return a;
}

/* Follows the forced line from here. Returns the solver's and defender's moves in turn, ending on a solver move. */
function follow(depth, budget, maxMoves) {
  const line = []; let made = 0, first = null, mated = false;
  for (let k = 0; k < maxMoves; k++) {
    const s = onlyMove(depth, budget); if (!s || s.thin) break;
    if (!first) first = s;
    line.push(s.move); C.make(s.move); made++;
    if (!C.legal().length) { mated = C.inCheck(); break; }
    const r = C.think(depth - 1, { nodes: budget }); line.push(r.move); C.make(r.move); made++;
    if (!C.legal().length) break;
  }
  while (made--) C.unmake();
  if (line.length % 2 === 0) line.pop();
  return first && line.length ? { line, first, mated } : null;
}

/* ---------- what a puzzle looks like, in numbers: the inputs to the difficulty model ---------- */
const NAMES = [];
/* soft: only the first move is asked of the player, so treat the follow-up as an obvious one. */
function features(line, prevTo, soft) {
  const f = [], put = (n, v) => { if (NAMES.length < 400 && !NAMES.includes(n)) NAMES.push(n); f.push(v); };
  const us = C.side, n = (line.length + 1) >> 1, L = C.legal(), m0 = line[0], a = from(m0), b = to(m0), piece = C.bd[a] & 7;
  let checks = 0, caps = 0, goodCaps = 0, mates1 = 0, bestCap = 0;
  for (const m of L) { if (cap(m)) { caps++; const s = C.see(m); if (s > 0) goodCaps++; if (s > bestCap) bestCap = s; } C.make(m); if (C.inCheck()) checks++; C.unmake(); }
  put('len', n); put('legal', L.length); put('checks', checks); put('caps', caps); put('goodCaps', goodCaps); put('bestCap', bestCap);
  put('phase', C.phase); put('mat', C.material(us)); put('inCheck', C.inCheck() ? 1 : 0);
  const see0 = cap(m0) || promo(m0) ? C.see(m0) : quietSee(m0);
  put('piece', piece); put('cap0', VAL[cap(m0)]); put('see0', see0); put('promo0', promo(m0)); put('recap', b === prevTo ? 1 : 0); put('greedy', bestCap - see0);
  const back = us ? (b >> 4) - (a >> 4) : (a >> 4) - (b >> 4); put('back', back); put('dist', Math.max(Math.abs((a >> 4) - (b >> 4)), Math.abs((a & 7) - (b & 7))));
  /* threats against the solver: pieces that hang if nothing is done */
  let hang = 0, their = 0; for (let s = 0; s < 120; s++) { if (s & 0x88) continue; const p = C.bd[s]; if (!p || (p & 7) === 6) continue; const c = p >> 3, x = C.leastAttacker(s, c ^ 1, []); if (x < 0) continue; const v = VAL[p & 7], w = (C.bd[x] & 7) === 6 ? 2000 : VAL[C.bd[x] & 7], g = C.attacked(s, c) ? v - w : v; if (g > 0) { if (c === us) hang += g; else their += g; } }
  put('hang', hang); put('their', their);
  /* how soon an engine sees the first move, and how tempting the others look at a glance */
  let seen = 9, last = 9, s1 = 0; const at = [];
  C.think(6, { nodes: 60000, each: (d, m, s) => { at[d] = [m === m0, s]; } });
  for (let d = 1; d < at.length; d++) { if (at[d][0]) { if (seen === 9) seen = d; if (last === 9) last = d; } else last = 9; }
  s1 = at[1] ? at[1][1] : 0; put('seen', seen); put('steady', last); put('shallow', clampS(s1)); put('jump', clampS((at[at.length - 1] || [0, 0])[1]) - clampS(s1));
  /* a side that is already far ahead has other good moves; they are accepted too, so they don't count as traps */
  const ahead = C.material(us) > 1, other = s => ahead ? Math.min(150, clampS(s)) : clampS(s);
  const sm = C.scoreMoves(1), i0 = sm.findIndex(x => x[0] === m0), alt = sm[i0 === 0 ? 1 : 0]; put('rank1', i0); put('gap1', alt ? clampS(sm[i0][1]) - other(alt[1]) : 1500);
  let close = 0; for (const x of sm) if (x[1] >= sm[i0][1] - 60) close++; put('close1', close);
  /* the whole line */
  let q = 0, ch = 0, capN = 0, sac = 0, worst = 1500, rankSum = 0, replies = 0, maxReplies = 0, made = 0, quietEnd = 0, startMat = C.material(us), low = 0, lateGap = 1500, sameSq = 0, bm = 0, kr = 0;
  for (let i = 0; i < line.length; i++) {
    const m = line[i];
    if (i % 2 === 0) {
      const c = cap(m) || promo(m); let g = 1500, rk = 0;
      if (i && soft) { g = lateGap = 600; if (to(m) === to(line[i - 1])) sameSq++; }
      else if (i) { const z = C.scoreMoves(1), j = z.findIndex(x => x[0] === m), o = z[j === 0 ? 1 : 0]; rk = j; g = o ? clampS(z[j][1]) - other(o[1]) : 1500; if (g < lateGap) lateGap = g; if (to(m) === to(line[i - 1])) sameSq++; }
      if (g < worst && i) worst = g; rankSum += rk;
      const ba = us ? (to(m) >> 4) - (from(m) >> 4) : (from(m) >> 4) - (to(m) >> 4); if (!i || !soft) { if (ba > 0 && (C.bd[from(m)] & 7) !== 1) bm++; if ((C.bd[from(m)] & 7) === 6) kr++; }
      C.make(m); made++; const k = C.inCheck(); if (k) ch++; if (c) capN++; if (!c && !k && (!i || !soft)) { q++; if (i === line.length - 1) quietEnd = 1; }
      const r = C.legal().length; if (i < line.length - 1) { replies += Math.min(r, 40); if (r > maxReplies) maxReplies = r; }
      if (!r && k) f.mate = 1;
    } else { C.make(m); made++; const d = C.material(us) - startMat; if (d < low) low = d; }
  }
  const gain = C.material(us) - startMat; while (made--) C.unmake();
  put('mate', f.mate ? 1 : 0); put('quiet', q); put('lineChecks', ch); put('lineCaps', capN); put('low', low); put('gain', gain); put('lateGap', lateGap); put('rankSum', rankSum); put('replies', replies); put('maxReplies', maxReplies); put('quietEnd', quietEnd); put('sameSq', sameSq); put('backMoves', bm); put('kingMoves', kr);
  C.make(m0); const chk0 = C.inCheck(), r0 = C.legal().length; C.unmake(); put('check0', chk0 ? 1 : 0); put('replies0', r0); put('quiet0', !cap(m0) && !promo(m0) && !chk0 ? 1 : 0);
  const k0 = C.kings[us ^ 1]; put('toKing', Math.max(Math.abs((k0 >> 4) - (b >> 4)), Math.abs((k0 & 7) - (b & 7))));
  let around = 0; for (const o of C.K_OFF) { const s = k0 + o; if (!(s & 0x88) && (!C.bd[s] || C.bd[s] >> 3 === us) && !C.attacked(s, us)) around++; } put('kingRoom', around);
  delete f.mate; return f;
}
const clampS = s => s > 1500 ? 1500 : s < -1500 ? -1500 : s;
function quietSee(m) { /* does a non-capturing move put the piece where it can be taken for less? */
  C.make(m); const b = to(m), p = C.bd[b] & 7; let loss = 0; if (p !== 6) for (const r of C.legal()) if (to(r) === b && cap(r)) { const s = C.see(r); if (s > loss) loss = s; } C.unmake(); return -loss;
}

/* Difficulty from the fitted model: a sum of small decision trees. */
function rate(f) {
  const M = root.MODEL; if (!M) return 1200; let s = M.base;
  for (const t of M.trees) { let i = 0; while (t[i] >= 0) i = f[t[i]] <= t[i + 1] ? t[i + 2] : t[i + 3]; s += t[i + 1]; }
  return Math.max(M.min, Math.min(M.max, Math.round(s)));
}

/* ---------- naming the tactic ---------- */
function themes(line, own) {
  own = own || line.length;
  const out = [], us = C.side, them = us ^ 1, startMat = C.material(us); let made = 0, low = 0;
  const add = t => { if (!out.includes(t)) out.push(t); };
  const solver = line.filter((_, i) => i % 2 === 0 && i < own); let mate = false;
  for (let i = 0; i < line.length; i++) {
    const m = line[i];
    if (i % 2) { C.make(m); made++; low = Math.min(low, C.material(us) - startMat); continue; }
    if (i >= own) { C.make(m); made++; continue; }
    const pc = C.bd[from(m)] & 7, victimFree = cap(m) > 1 && !C.attacked(to(m), them);
    C.make(m); made++; const k = C.kings[them], chk = C.inCheck(), none = !C.legal().length;
    const direct = chk && hits(to(m), k);
    if (promo(m)) add(promo(m) === 5 ? 'Promotion' : 'Underpromotion');
    if (chk && !direct) add('Discovered check'); else if (chk && doubleCheck(k, us, to(m))) add('Double check');
    if (chk && none) {
      mate = true; const kr = k >> 4, home = them ? 7 : 0;
      if (kr === home && (pc === 4 || pc === 5) && (to(m) >> 4) === home && blockedAhead(k, them)) add('Back-rank mate');
      if (pc === 2 && C.K_OFF.every(o => (k + o) & 0x88 || (C.bd[k + o] && C.bd[k + o] >> 3 === them))) add('Smothered mate');
    }
    /* fork: the piece now hits two targets, and the line cashes one in */
    if (i + 2 < line.length && from(line[i + 2]) === to(m) && cap(line[i + 2]) && to(line[i + 2]) !== to(line[i + 1])) {
      const T = targets(to(m), us); if (T.length > 1) add('Fork');
      const s = to(line[i + 2]), w = from(line[i + 1]);
      if (pc >= 3 && pc <= 5 && w !== s && between(to(m), s, w)) add('Skewer');
    }
    if (i === 0 && victimFree && own === 1 && !mate) add('Hanging piece');
  }
  while (made--) C.unmake();
  if (low <= -2) add('Sacrifice');
  C.make(solver[0]); const q = !cap(solver[0]) && !promo(solver[0]) && !C.inCheck(); C.unmake(); if (q && !out.length) add('Quiet move');
  if (!out.length && !mate) add(cap(solver[0]) ? 'Winning capture' : 'Winning check');
  if (mate) out.unshift('Mate in ' + solver.length);
  if (C.phase <= 8) add('Endgame');
  return out;
}
function hits(s, t) { const p = C.bd[s] & 7, c = C.bd[s] >> 3, d = t - s; if (p === 1) return c ? d === -15 || d === -17 : d === 15 || d === 17; if (p === 2) return C.N_OFF.includes(d); if (p === 6) return C.K_OFF.includes(d); for (const o of C.SLIDE[p]) { let q = s + o; while (!(q & 0x88)) { if (q === t) return true; if (C.bd[q]) break; q += o; } } return false; }
function doubleCheck(k, us, moved) { for (let s = 0; s < 120; s++) if (!(s & 0x88) && s !== moved && C.bd[s] && C.bd[s] >> 3 === us && hits(s, k)) return true; return false; }
function blockedAhead(k, them) { const d = them ? -16 : 16; for (let f = -1; f <= 1; f++) { const s = k + d + f; if (!(s & 0x88) && !(C.bd[s] && C.bd[s] >> 3 === them)) return false; } return true; }
function targets(s, us) { const v = VAL[C.bd[s] & 7], r = []; for (let t = 0; t < 120; t++) { if (t & 0x88) continue; const p = C.bd[t]; if (!p || p >> 3 === us || !hits(s, t)) continue; const pt = p & 7; if (pt === 6 || VAL[pt] > v || (pt !== 1 && !C.attacked(t, us ^ 1))) r.push(t); } return r; }
function between(a, b, x) { for (const o of C.K_OFF) { let q = a + o, hit = false; while (!(q & 0x88)) { if (q === x) hit = true; if (q === b) return hit; q += o; } } return false; }

/* ---------- self-play ---------- */
const rnd = () => Math.random();
let game = null;
function newGame() {
  const O = root.OPENINGS, o = O[Math.floor(rnd() * O.length)].split(' '), n = 2 + Math.floor(rnd() * (o.length - 1));
  C.load('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  for (let i = 0; i < n; i++) { const t = o[i].replace(/[+#]/, ''), m = C.legal().find(m => C.san(m).replace(/[+#]/, '') === t); if (!m) break; C.make(m); }
  return { fen: C.fen(), ply: n, over: false, slips: [], wait: 4 + Math.floor(rnd() * 14) };
}
/* Chooses a natural move: usually sensible, sometimes loose, never the same game twice. */
function natural(depth, T) {
  const s = C.scoreMoves(depth), top = s[0][1]; let sum = 0;
  const w = s.map(x => { const e = Math.exp((x[1] - top) / T); sum += e; return e; });
  let r = rnd() * sum, i = 0; while (i < w.length - 1 && (r -= w[i]) > 0) i++; return s[i][0];
}
/* Does one small piece of work and returns a puzzle if it found one.
   opt.style 0 to 3: how far ahead a slip still looks fine. 0 is a plain blunder; deeper means harder puzzles. */
function step(opt) {
  const style = opt.style === undefined ? 1 : opt.style;
  if (!game || game.over) { game = newGame(); game.hunt = style === 0 && rnd() < 0.8 ? 1 + Math.floor(rnd() * 2) : 0; if (game.hunt && rnd() < 0.75) { game.fen = sparse(game.hunt - 1); game.ply = 110; } }
  C.load(game.fen);
  if (game.hunt) return hunt();
  if (game.slips.length) {
    const slip = game.slips.pop(); C.make(slip); C.load(C.fen());
    const p = C.legal().length > 1 ? test(slip, style, opt) : null;
    if (p) { game.slips = []; return p; }
    return null;
  }
  /* play on, watching for a hidden threat: what could the solver do if the opponent did nothing useful? */
  for (let i = 0; i < 3; i++) {
    const L = C.legal(); if (!L.length || C.half >= 40 || game.ply > 150 || C.repeated()) { game.over = true; return null; }
    if (game.wait-- <= 0 && (rnd() < 0.06 || threat(style))) {
      game.fen = C.fen(); game.wait = 4;
      const now = C.think(5, { nodes: 60000 }).score;
      if (Math.abs(now) > (style ? 700 : 5000)) { game.over = true; return null; }
      if (now >= -50 || style === 0) {
        const s = C.scoreMoves(style || 1), top = s[0][1], near = [99999, 100, 60, 60][style], slips = s.filter(x => x[1] >= top - near).map(x => x[0]);
        for (let i = slips.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [slips[i], slips[j]] = [slips[j], slips[i]]; }
        game.slips = slips; return null;
      }
    }
    C.make(natural(1, style ? 30 : 60)); game.ply++;
  }
  game.fen = C.fen(); return null;
}
/* A made-up endgame to start an easy checkmate hunt from: castled kings, some pawns, a few pieces each. */
function sparse(strong) {
  const b = new Array(64).fill(''), free = () => { let s; do s = Math.floor(rnd() * 64); while (b[s]); return s; };
  for (const c of [0, 1]) { /* b[rank * 8 + file], rank 0 is White's back rank */
    const r = c ? 7 : 0, r2 = c ? 6 : 1, r3 = c ? 5 : 2, L = c ? x => x : x => x.toUpperCase(), long = rnd() < 0.25;
    const k = long ? 1 + Math.floor(rnd() * 2) : 6 + Math.floor(rnd() * 2); b[r * 8 + k] = L('k');
    for (let f = Math.max(0, k - 1); f <= Math.min(7, k + 1); f++) { const s = rnd() < 0.9 ? r2 * 8 + f : r3 * 8 + f; if (rnd() < 0.93 && !b[s]) b[s] = L('p'); }
    for (let i = 0; i < 2; i++) { const s = (c ? 6 - Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 3)) * 8 + Math.floor(rnd() * 8); if (!b[s]) b[s] = L('p'); }
    const kit = c === strong ? ['r', 'rr', 'q', 'qr', 'rn', 'rb', 'qn', 'qb'] : ['r', 'rb', 'rn', 'bn', 'q', 'rr', 'qn', 'qb', 'qr', 'rbn'];
    for (const x of kit[Math.floor(rnd() * kit.length)]) b[free()] = L(x);
  }
  let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let i = 0; i < 8; i++) { const x = b[r * 8 + i]; if (!x) e++; else { f += (e || '') + x; e = 0; } } f += (e || '') + (r ? '/' : ''); }
  f += (strong ? ' w' : ' b') + ' - - 0 ' + (24 + Math.floor(rnd() * 20)); C.load(f);
  return C.attacked(C.kings[strong], strong ^ 1) || C.attacked(C.kings[strong ^ 1], strong) ? sparse(strong) : C.fen();
}
/* Easy tier: one side plays well, the other carelessly, until the careful side can force checkmate. */
function hunt() {
  for (let i = 0; i < 4; i++) {
    const L = C.legal(); if (!L.length || C.half >= 30 || game.ply > 160 || C.repeated()) { game.over = true; return null; }
    const strong = C.side === game.hunt - 1;
    if (strong && game.last) {
      const t = C.think(4, { nodes: 12000 });
      if (t.score > MATEISH) {
        const r = follow(7, 150000, 3); if (r && r.mated) { game.over = true; C.load(C.fen()); return pack(r, game.last, []); }
      }
      game.last = t.move && rnd() < 0.5 ? t.move : natural(2, 25);
    } else game.last = natural(1, 140);
    C.make(game.last); game.ply++;
  }
  game.fen = C.fen(); return null;
}
/* If the side to move passed, would the other side have a single winning shot that is not obvious at this style? */
function threat(style) {
  if (C.inCheck()) return false; C.pass(); let ok = false, seen = 0;
  if (!C.inCheck()) {
    const t = C.think(style + 3, { nodes: [2000, 8000, 25000, 70000][style], each: (d, m, s) => { if (!seen && s >= WIN) seen = d; } });
    if (t.score >= WIN && seen >= style - 1) ok = !!onlyMove(style + 3, 40000);
  }
  C.unpass(); return ok;
}
/* The opponent has just played `slip`. Is there exactly one winning answer? */
function test(slip, style, opt) {
  const t = C.think(style < 2 ? 5 : 6, { nodes: 80000, alpha: WIN - 1, beta: WIN }); if (t.score < WIN) return null;
  root.STAT && root.STAT('candidate');
  if (!onlyMove(5, 60000) || !onlyMove(7, 150000)) return null;      /* quick looks before the slow, careful one */
  const r = follow(opt.depth || 9, opt.nodes || 400000, 6); if (!r) return null;
  if (!r.mated && (C.material(C.side) > 0 || (style === 0 && rnd() < 0.6))) return null;   /* the easy tier is mostly checkmates */
  const after = r.mated ? [] : payoff(r.line); if (!after) return null;      /* it must win something you can see */
  root.STAT && root.STAT('line ' + r.line.length + (r.mated ? ' mate' : ''));
  return pack(r, slip, after);
}
/* Bundles a finished puzzle: position, solution, difficulty and tactic names. */
function pack(r, slip, after) {
  /* the human-rated puzzles the model learned from carry on to the capture, so rate one-movers the same way */
  let rl = r.line; if (rl.length === 1 && !r.mated) rl = after.length >= 2 ? rl.concat(after.slice(0, 2)) : carryOn(rl);
  const f = features(rl, to(slip), rl !== r.line);
  return { key: C.hash, fen: C.fen(), last: C.uci(slip), line: line2uci(r.line), after: after.length ? line2uci(r.line.concat(after)).split(' ').slice(r.line.length).join(' ') : '', rating: rate(f), themes: themes(r.line.concat(after), r.line.length), f };
}
function carryOn(line) {
  const l = line.slice(); let made = 0; for (const m of l) { C.make(m); made++; }
  for (let i = 0; i < 2 && C.legal().length; i++) { const r = C.think(6, { nodes: 50000 }); l.push(r.move); C.make(r.move); made++; }
  while (made--) C.unmake(); return l.length % 2 ? l : line;
}
/* Plays the line out until the win shows on the board: at least two points of material that hold, or mate.
   Returns the extra moves, or null if nothing concrete comes of it. */
function payoff(line) {
  const us = C.side, start = C.material(us), extra = []; let made = 0, ok = false;
  for (const m of line) { C.make(m); made++; }
  for (let i = 0; i < 7; i++) {
    const L = C.legal(); if (!L.length) { ok = C.inCheck() && C.side !== us; break; }
    const r = C.think(7, { nodes: 100000 });
    if (C.side !== us && C.material(us) - start >= 2 && r.score < -WIN + 40) { const c = cap(r.move) && C.see(r.move) > 0; if (!c) { ok = true; break; } }
    extra.push(r.move); C.make(r.move); made++;
  }
  while (made--) C.unmake();
  if (ok && extra.length % 2) extra.pop();
  return ok ? extra : null;
}
const line2uci = line => { const r = []; for (const m of line) { r.push(C.uci(m)); C.make(m); } for (let i = 0; i < line.length; i++) C.unmake(); return r.join(' '); };
const uci2line = u => { const r = []; let n = 0; for (const x of u.split(' ')) { const m = C.fromUci(x); if (!m) break; r.push(m); C.make(m); n++; } while (n--) C.unmake(); return r; };

/* Judges a move that is not the expected one: does it also win? */
function judge(fenNow, uciMove) {
  C.load(fenNow); const m = C.fromUci(uciMove), best = C.think(8, { nodes: 400000 }); C.make(m); const none = !C.legal().length;
  const s = none ? (C.inCheck() ? MATE : 0) : -C.think(7, { nodes: 400000 }).score; C.unmake();
  return { good: wc(s) > 0.55 && wc(s) > wc(best.score) - 0.35, score: s, best: best.score };
}

root.Maker = { step, features, themes, rate, NAMES, wc, uci2line, line2uci, judge, follow, reset() { game = null; } };
})(typeof self !== 'undefined' ? self : globalThis);
