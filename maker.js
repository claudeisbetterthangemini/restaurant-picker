/* Endless chess puzzles: the puzzle maker.
   Plays fast, imperfect games against itself. Whenever one side slips and the other gets exactly one winning move,
   that position becomes a puzzle. Needs engine.js first, then openings.js, model.js and tactics.js. */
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
/* forMate: other ways to win are allowed as long as they are not checkmates too. */
function onlyMove(depth, budget, forMate) {
  const a = C.think(depth, { nodes: budget }); if (!a.move) return null;
  if (a.score < WIN) { root.STAT && root.STAT('rej low'); return null; }
  const mate = a.score > MATEISH, last = mate && MATE - a.score === 1;
  if (last) return a;
  const skip = promo(a.move) === 5 ? C.legal().filter(m => from(m) === from(a.move) && to(m) === to(a.move)) : [a.move];
  if (forMate && !mate) return null;
  const bound = forMate ? MATEISH : Math.round(Math.min(90, scoreFor(wc(a.score) - GAP)));
  const b = C.think(depth, { nodes: budget, skip, alpha: bound - 1, beta: bound });
  if (b.move && b.score >= bound) { root.STAT && root.STAT('rej second'); return null; }
  a.thin = b.depth < Math.min(depth, 6) && b.move ? 1 : 0;
  return a;
}

/* Follows the forced line from here. Returns the solver's and defender's moves in turn, ending on a solver move. */
function follow(depth, budget, maxMoves, forMate) {
  const line = []; let made = 0, first = null, mated = false;
  for (let k = 0; k < maxMoves; k++) {
    const s = onlyMove(depth, budget, forMate); if (!s || s.thin) break;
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
  if (!game || game.over) {
    const mix = opt.mix || [0.3, 0.35]; game = newGame(); const x = rnd(), side = 1 + Math.floor(rnd() * 2);
    if (style === 0) game.hunt = x < (opt.hunt === undefined ? 0.8 : opt.hunt) ? side : 0; else if (x < mix[0]) game.hunt = side; else if (x < mix[0] + mix[1]) { game.fen = ending(); game.ply = 90; game.wait = Math.floor(rnd() * 5); }
    if (game.hunt && rnd() < (style ? 0.3 : 0.75)) { game.fen = sparse(game.hunt - 1); game.ply = 110; }
  }
  C.load(game.fen);
  if (game.hunt) return hunt(style);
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
function sparse(strong, thick) {      /* thick: a simple middlegame instead, with queens or both rooks on and most pawns left */
  const b = new Array(64).fill(''), free = () => { let s; do s = Math.floor(rnd() * 64); while (b[s]); return s; };
  const same = ['qr', 'qrb', 'qrn', 'qrr', 'rrb', 'rrbn', 'qbn', 'qrbn'][Math.floor(rnd() * 8)];
  for (const c of [0, 1]) { /* b[rank * 8 + file], rank 0 is White's back rank */
    const r = c ? 7 : 0, r2 = c ? 6 : 1, r3 = c ? 5 : 2, L = c ? x => x : x => x.toUpperCase(), long = rnd() < 0.25;
    const k = long ? 1 + Math.floor(rnd() * 2) : 6 + Math.floor(rnd() * 2); b[r * 8 + k] = L('k');
    for (let f = Math.max(0, k - 1); f <= Math.min(7, k + 1); f++) { const s = rnd() < 0.9 ? r2 * 8 + f : r3 * 8 + f; if (rnd() < 0.93 && !b[s]) b[s] = L('p'); }
    for (let i = 0; i < (thick ? 5 : 2); i++) { const s = (c ? 6 - Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 3)) * 8 + Math.floor(rnd() * 8); if (!b[s]) b[s] = L('p'); }
    const kit = c === strong ? ['r', 'rr', 'q', 'qr', 'rn', 'rb', 'qn', 'qb'] : ['r', 'rb', 'rn', 'bn', 'q', 'rr', 'qn', 'qb', 'qr', 'rbn'];
    if (thick) for (const x of same) { let s = free(); for (let i = 0; i < 4 && (c ? s < 32 : s > 31); i++) s = free(); b[s] = L(x); }      /* mostly on their own half */
    else for (const x of kit[Math.floor(rnd() * kit.length)]) b[free()] = L(x);
  }
  let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let i = 0; i < 8; i++) { const x = b[r * 8 + i]; if (!x) e++; else { f += (e || '') + x; e = 0; } } f += (e || '') + (r ? '/' : ''); }
  f += (strong ? ' w' : ' b') + ' - - 0 ' + (24 + Math.floor(rnd() * 20)); C.load(f);
  return C.attacked(C.kings[strong], strong ^ 1) || C.attacked(C.kings[strong ^ 1], strong) ? sparse(strong, thick) : C.fen();
}
/* A made-up endgame with level material: kings in the middle, a few pawns, the same or matching pieces. */
function ending(only) {
  const b = new Array(64).fill(''), pick = a => a[Math.floor(rnd() * a.length)], at = (r, f) => r * 8 + f;
  const kits = pick(only || [['', ''], ['', ''], ['r', 'r'], ['r', 'r'], ['r', 'r'], ['rr', 'rr'], ['b', 'n'], ['n', 'b'], ['b', 'b'], ['n', 'n'], ['q', 'q'], ['rb', 'rn'], ['rn', 'rb'], ['rb', 'rb'], ['rn', 'rn']]);
  const n = 2 + Math.floor(rnd() * 4), files = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => rnd() - 0.5);
  for (const c of [0, 1]) for (let i = 0; i < n; i++) { /* most files are shared, some hold a passed pawn */
    const f = files[(rnd() < 0.7 ? i : i + 3) % 8], up = 1 + Math.floor(rnd() * rnd() * 5), q = at(c ? 7 - up : up, f); if (!b[q] && ![...Array(6).keys()].some(k => b[at(k + 1, f)] === (c ? 'p' : 'P'))) b[q] = c ? 'p' : 'P';
  }
  const free = (lo, hi) => { let q; do q = at(lo + Math.floor(rnd() * (hi - lo + 1)), Math.floor(rnd() * 8)); while (b[q]); return q; };
  b[free(0, 4)] = 'K'; b[free(3, 7)] = 'k'; for (const x of kits[0]) b[free(0, 6)] = x.toUpperCase(); for (const x of kits[1]) b[free(1, 7)] = x;
  let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let i = 0; i < 8; i++) { const x = b[at(r, i)]; if (!x) e++; else { f += (e || '') + x; e = 0; } } f += (e || '') + (r ? '/' : ''); }
  C.load(f + (rnd() < 0.5 ? ' w' : ' b') + ' - - 0 40');
  const k = C.kings, close = Math.max(Math.abs((k[0] >> 4) - (k[1] >> 4)), Math.abs((k[0] & 7) - (k[1] & 7))) < 2;
  return close || C.inCheck() || C.attacked(C.kings[C.side ^ 1], C.side) || Math.abs(C.material(0)) > 1 ? ending(only) : C.fen();
}
/* Checkmate attacks: one side plays well, the other carelessly, until the careful side can force mate.
   Higher styles look for longer mates against better defence, and skip mates in one. */
function hunt(style) {
  for (let i = 0; i < (style ? 2 : 4); i++) {
    const L = C.legal(); if (!L.length || C.half >= 30 || game.ply > 160 || C.repeated()) { game.over = true; return null; }
    if (C.side === game.hunt - 1 && game.last) {
      const t = C.think([4, 5, 6, 7][style], { nodes: [12000, 25000, 60000, 110000][style] });
      if (t.score > MATEISH) {
        if (MATE - t.score > 1 || !style) {
          C.load(C.fen()); const strict = follow(7, 150000, 5), r = strict && strict.mated ? strict : follow(9, 300000, 5, true);
          if (r && r.mated) { game.over = true; const p = pack(r, game.last, []); if (r !== strict) p.goal = 'mate'; return p; }
        }
        if (!style || MATE - t.score > 5) { game.over = true; return null; }
      }
      game.last = t.move && t.score < MATEISH && rnd() < 0.5 ? t.move : natural(2, 25);
    } else game.last = natural(1, [140, 90, 60, 45][style]);
    C.make(game.last); game.ply++;
  }
  game.fen = C.fen(); return null;
}
/* If the side to move passed, would the other side have a single winning shot that is not obvious at this style? */
function threat(style) {
  if (C.inCheck()) return false; C.pass(); let ok = false, seen = 0;
  if (!C.inCheck()) {
    const more = C.phase <= 6 ? 3 : 0, t = C.think(style + 3 + more, { nodes: [2000, 8000, 25000, 70000][style], each: (d, m, s) => { if (!seen && s >= WIN) seen = d; } });
    if (t.score >= WIN && seen >= style - 1) ok = !!onlyMove(style + 3 + more, 40000);
  }
  C.unpass(); return ok;
}
/* The opponent has just played `slip`. Is there exactly one winning answer? */
function test(slip, style, opt) {
  const few = C.phase <= 6, t = C.think((style < 2 ? 5 : 6) + (few ? 3 : 0), { nodes: 80000, alpha: WIN - 1, beta: WIN }); if (t.score < WIN) return null;
  root.STAT && root.STAT('candidate');
  if (!onlyMove(5, 60000) || !onlyMove(7, 150000)) return null;      /* quick looks before the slow, careful one */
  const r = follow(few ? 13 : opt.depth || 9, opt.nodes || 400000, 6); if (!r) return null;
  if (!r.mated && C.material(C.side) > 0) return null;
  if (r.line.length === 1 && !r.mated && cap(slip) && to(slip) === to(r.line[0])) return null;      /* just taking back is no puzzle */
  const after = r.mated ? [] : payoff(r.line); if (!after) return null;      /* it must win something you can see */
  root.STAT && root.STAT('line ' + r.line.length + (r.mated ? ' mate' : ''));
  return pack(r, slip, after);
}
/* Bundles a finished puzzle: position, solution, difficulty and tactic names. */
function pack(r, slip, after) {
  /* the human-rated puzzles the model learned from carry on to the capture, so rate one-movers the same way */
  let rl = r.line; if (rl.length === 1 && !r.mated) rl = after.length >= 2 ? rl.concat(after.slice(0, 2)) : carryOn(rl);
  const f = features(rl, to(slip), rl !== r.line);
  return { key: C.hash, fen: C.fen(), last: C.uci(slip), line: line2uci(r.line), after: after.length ? line2uci(r.line.concat(after)).split(' ').slice(r.line.length).join(' ') : '', rating: rate(f), themes: root.Tactics.name(r.line.concat(after), r.line.length, slip && cap(slip) ? to(slip) : -1), f };
}
function carryOn(line) {
  const l = line.slice(); let made = 0; for (const m of l) { C.make(m); made++; }
  for (let i = 0; i < 2 && C.legal().length; i++) { const r = C.think(6, { nodes: 50000 }); l.push(r.move); C.make(r.move); made++; }
  while (made--) C.unmake(); return l.length % 2 ? l : line;
}
/* Plays the line out until the win shows on the board: at least two points of material that hold, or mate.
   Returns the extra moves, or null if nothing concrete comes of it. */
function payoff(line, quick) {
  const us = C.side, start = C.material(us), extra = []; let made = 0, ok = false;
  for (const m of line) { C.make(m); made++; }
  for (let i = 0; i < (C.phase <= 6 ? 13 : 7); i++) {
    const L = C.legal(); if (!L.length) { ok = C.inCheck() && C.side !== us; break; }
    const r = C.think(quick ? 5 : 7, { nodes: quick ? 15000 : 100000 });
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

/* ---------- deep search: Stockfish hunts for ideas this engine is too shallow to see ----------
   ask(fen, moves, lines, nodes) answers with [{ m: move, s: score }], best first, plus the expected line in .pv.
   Resolves to one puzzle, or null when this position had none. */
const chance = v => 2 / (1 + Math.exp(-0.00368208 * v)) - 1;
let play = null;
/* Sharpens the current position: the player gets a few free attacking moves, then gives up material until it is level again.
   That is where sacrifices, deflections, double checks and lures live. The opponent is to move. Returns a position or null. */
async function sharpen(ask) {
  const them = C.side, us = them ^ 1, moves = 2 + Math.floor(rnd() * 3); let made = 0;
  if (C.inCheck()) return null; C.pass(); made++;
  for (let i = 0; i < moves; i++) {
    const k = C.kings[them], opts = [];
    for (const m of C.legal()) {
      if (cap(m) || promo(m) || (C.bd[from(m)] & 7) === 6 || quietSee(m) < 0) continue; C.make(m);
      if (!C.inCheck()) { let v = rnd() * 2; const q = to(m), t = C.bd[q] & 7;
        if (t > 1) { for (const o of C.K_OFF) if (!((k + o) & 0x88) && reach(q, k + o)) v += 1.2; for (let s = 0; s < 120; s++) if (!(s & 0x88) && C.bd[s] && C.bd[s] >> 3 === them && (C.bd[s] & 7) > 1 && reach(q, s, true)) v += 0.8; if (Math.max(Math.abs((k >> 4) - (q >> 4)), Math.abs((k & 7) - (q & 7))) < 4) v += 0.8; }
        opts.push([m, v]); }
      C.unmake();
    }
    if (!opts.length) break; opts.sort((a, b) => b[1] - a[1]); C.make(opts[Math.floor(rnd() * Math.min(4, opts.length))][0]); made++;
    if (i < moves - 1) { if (C.inCheck()) break; C.pass(); made++; }
  }
  if (C.side !== them) return null; let f = C.fen().split(' '); f[3] = '-'; f[4] = '0';
  for (let i = 0; i < 3; i++) {
    const a = await ask(f.join(' '), [], 1, 2500); if (!a || !a.length) return null; if (a[0].s >= -90 && a[0].s < 450) return f.join(' '); if (a[0].s >= 450) return null;
    C.load(f.join(' ')); const over = -a[0].s, want = over > 700 ? [4, 5] : over > 420 ? [4, 3, 2] : over > 230 ? [2, 3] : [1], pool = []; for (let s = 0; s < 120; s++) if (!(s & 0x88) && C.bd[s] && C.bd[s] >> 3 === us && want.includes(C.bd[s] & 7)) pool.push(s);
    if (!pool.length) return null; f[0] = without(f[0], pool[Math.floor(rnd() * pool.length)]); f[2] = rights(f[0], f[2]);
    C.load(f.join(' ')); if (C.attacked(C.kings[us], them) || C.attacked(C.kings[them], us) && C.side !== them) return null;
  }
  return null;
}
/* Does the piece on a reach b? through: count it even past one piece in between. */
function reach(a, b, through) {
  const p = C.bd[a] & 7, d = b - a; if (p === 2) return C.N_OFF.includes(d); if (p === 1 || p === 6) return false;
  for (const o of C.SLIDE[p]) { let q = a + o, n = 0; while (!(q & 0x88)) { if (q === b) return true; if (C.bd[q] && (!through || ++n > 1)) break; q += o; } } return false;
}
function without(board, s) { const R = board.split('/'), i = 7 - (s >> 4), row = [...R[i].replace(/\d/g, n => '.'.repeat(+n))]; row[s & 7] = '.'; R[i] = row.join('').replace(/\.+/g, x => x.length); return R.join('/'); }
function rights(board, c) { const R = board.split('/').map(x => x.replace(/\d/g, n => '.'.repeat(+n))); let o = ''; if (R[7][4] === 'K') o += (c.includes('K') && R[7][7] === 'R' ? 'K' : '') + (c.includes('Q') && R[7][0] === 'R' ? 'Q' : ''); if (R[0][4] === 'k') o += (c.includes('k') && R[0][7] === 'r' ? 'k' : '') + (c.includes('q') && R[0][0] === 'r' ? 'q' : ''); return o || '-'; }

async function deep(ask, opt) {
  if (!play || play.ply > 150 || rnd() < 0.04) { const end = rnd() < (opt.endings === undefined ? 0.35 : opt.endings); play = end ? { fen: ending(), ply: 90 } : newGame(); }
  C.load(play.fen); const go = 2 + Math.floor(rnd() * 5);
  for (let i = 0; i < go; i++) { if (!C.legal().length || C.half >= 40 || C.repeated()) { play = null; return null; } C.make(natural(1, 28)); play.ply++; }
  if (C.legal().length < 3) { play = null; return null; } play.fen = C.fen(); let base = play.fen;
  if (C.phase > 8 && rnd() < (opt.sharp === undefined ? 0.5 : opt.sharp)) { base = await sharpen(ask); if (!base) return null; C.load(base); if (C.legal().length < 3) return null; }
  /* what does the player threaten? Name it first, and mostly spend time on tactics that are wanted. */
  if (!C.inCheck()) {
    const f = base.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-'; const flip = f.join(' '), t = await ask(flip, [], 2, 5000); if (!t || !t.length) return null;
    const real = t[0].s >= 230 && !(t[1] && t[1].s > 150); let keep = 0.12;
    if (real) { C.load(flip); const ln = uci2line(t.pv.slice(0, 7).join(' ')), R = ln.length ? root.Tactics.rows(root.Tactics.name(ln.slice(0, 7), Math.min(3, ln.length), -1)) : []; keep = R.some(x => (opt.want || []).includes(x)) ? 1 : R.includes(root.Tactics.OTHER) ? 0.1 : 0.45; }
    if (rnd() > keep) return null;
  }
  const here = await ask(base, [], 1, 5000); if (!here || !here.length) return null;
  if (Math.abs(here[0].s) > 500) { play = null; return null; } if (here[0].s < -110) return null;
  C.load(base); const look = opt.look || 2, s = C.scoreMoves(look), top = s[0][1], L = s.filter(x => x[1] >= top - 70 && C.uci(x[0]) !== here[0].m).map(x => x[0]);
  for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; }
  for (const slip of L.slice(0, opt.tries || 7)) {
    C.load(base); C.make(slip); const start = C.fen(); if (C.legal().length < 2) continue;
    const q = await ask(start, [], 2, 3500); if (!q || q.length < 2 || q[0].s < 170 || q[1].s > 160) continue;      /* a glance, then a proper look */
    const a = await ask(start, [], 2, 15000); if (!a || a.length < 2 || a[0].s < 200 || a[1].s > 110) continue;
    const p = await line(ask, start, slip); if (p) { play = null; return p; }
  }
  return null;
}
/* Squares the solution stands on, moves over or lands next to nothing on: these stay as they are while the rest changes. */
function busySquares(moves) {
  const busy = new Set(); for (const u of moves) { const a = C.sqFrom(u.slice(0, 2)), b = C.sqFrom(u.slice(2, 4)); busy.add(a); busy.add(b); for (const o of C.K_OFF) { let q = a + o; const way = []; while (!(q & 0x88)) { if (q === b) { way.forEach(x => busy.add(x)); break; } way.push(q); q += o; } } } return busy;
}
/* Builds one puzzle for a wanted tactic with this engine alone (the page's Stockfish still has the last word).
   Starts from few pieces for beginners and from a played-out opening for others, then adds or removes pieces until the
   difficulty is close to what was asked. */
function build(goal, aim) {
  const T = root.Tactics, mates = ['Checkmate', 'Back-rank mate', 'Smothered mate'], few = goal === 'Endgame' || rnd() < 0.12; let raw, floor = few ? 5 + Math.floor(rnd() * 7) : 12 + Math.floor(rnd() * 9);
  if (few) raw = rnd() < 0.6 ? sparse(rnd() < 0.5 ? 0 : 1) : ending();
  else if (aim < 1300 && rnd() < (aim < 1000 ? 0.75 : 0.3)) { raw = sparse(rnd() < 0.5 ? 0 : 1, true); if (men() < floor) floor = men() - 1; }
  else {
    if (!made || made.uses > 8 || made.ply > 70) { made = newGame(); made.uses = 0; made.old = 8 + Math.floor(rnd() * 34); }
    C.load(made.fen); do { if (!C.legal().length || C.phase < 12) { made = null; return null; } C.make(natural(1, 40)); made.ply++; } while (made.ply < made.old || rnd() < 0.7);
    raw = made.fen = C.fen(); made.uses++; if (men() < floor + 1) { made = null; return null; }
  }
  const fits = p => p && T.rows(p.themes).includes(goal) && (mates.includes(goal) || !/^Mate in/.test(p.themes[0]) || rnd() < 0.15);
  for (let i = 0, end = Date.now() + 1500; i < 12 && Date.now() < end; i++) {
    C.load(raw); if (C.inCheck()) return null; const c = root.Compose.compose([goal]); if (!c) continue;
    let p = prove(c.fen, c.last, 5, 40000); if (!fits(p)) continue; root.STAT && root.STAT('raw ' + p.rating); if (p.rating > aim + 600 || (aim > 2000 && p.line.length < 14)) continue;      /* too far off to be worth tuning */
    C.load(p.fen); if (!few && (men() < floor - 3 || C.phase <= 10)) continue; p = tune(p, goal, aim, floor); if (Math.abs(p.rating - aim) > 260) { root.STAT && root.STAT('off level'); continue; }
    const q = prove(p.fen, p.slip, 8, 250000); if (!fits(q) || Math.abs(q.rating - aim) > 280) { root.STAT && root.STAT('failed proof'); continue; }
    q.set = 1; if (!q.slip) q.last = ''; return q;
  }
  return null;
}
let made = null; const men = () => { let n = 0; for (let s = 0; s < 120; s++) if (!(s & 0x88) && C.bd[s]) n++; return n; };
/* Solution, gain and difficulty of a position, or null if it is no puzzle. */
function prove(fen, slip, depth, nodes) {
  C.load(fen); if (C.legal().length < 2 || C.material(C.side) > 1) return null; const r = follow(depth, nodes, 4); if (!r) return null;
  if (r.line.length === 1 && !r.mated && cap(slip) && to(slip) === to(r.line[0])) return null;
  const after = r.mated ? [] : payoff(r.line, depth < 7); if (!after) return null; const p = pack(r, slip, after); if (!slip) p.last = ''; p.slip = slip; return p;
}
function tune(p, goal, aim, floor) {
  C.load(p.fen); const thick = C.phase > 10;      /* a middlegame puzzle stays one: endgames have their own share */
  let best = p, cur = p; const mv = p.line.split(' '), all = p.line + (p.after ? ' ' + p.after : ''), solo = mv.length === 1 && !/^Mate in/.test(p.themes[0]), busy = busySquares(mv.concat(p.after ? p.after.split(' ').slice(0, 3) : [])), high = aim > 1700, off = x => Math.abs(x.rating - aim), end = Date.now() + (high ? 6000 : 2500); let idle = 0;
  for (let i = 0; i < (high ? 320 : 90) && idle < (high ? 110 : 40) && off(best) > 70 && Date.now() < end; i++) {
    idle++; const change = x => x && (cur.rating > aim ? root.Compose.ease(x, busy, floor) : root.Compose.vary(x, busy)); let f = change(cur.fen); if (rnd() < 0.25) f = change(f); if (!f) continue;
    C.load(f); if (thick && C.phase <= 10) continue; const a = C.think(4, { nodes: 8000 }); if (!a.move || C.uci(a.move) !== mv[0] || a.score < WIN) continue;
    /* a quick guess with the old solution first: most changes don't help, and a full proof is slow. Now and then a small step back is fine. */
    const ln = uci2line(all); if (ln.length < mv.length) continue; const own = ln.slice(0, mv.length), rl = solo ? (ln.length >= 3 ? ln.slice(0, 3) : carryOn(own)) : own, g = { rating: rate(features(rl, -1, solo)) }; if (off(g) > off(cur) + rnd() * 14 - 4) continue;
    const n = prove(f, 0, 5, 30000); if (!n || n.line.split(' ')[0] !== mv[0] || !root.Tactics.rows(n.themes).includes(goal) || off(n) > off(cur) + 14) continue;
    cur = n; if (off(n) < off(best) - 4) { best = n; idle = 0; }
  }
  if (best !== p) { C.load(best.fen); best.slip = root.Compose.last()(uci2line(best.line + (best.after ? ' ' + best.after : ''))); }
  return best;
}
/* Pawn endings where the opponent loses only because they must move: blocked pawns, kings close by. */
function blocked() {
  for (;;) {
    const b = new Array(64).fill(''), n = 1 + Math.floor(rnd() * 3), F = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => rnd() - 0.5), f0 = Math.floor(rnd() * 5); let mid = 0;
    for (let i = 0; i < n; i++) { const f = rnd() < 0.7 ? Math.min(7, f0 + i) : F[i], r = 2 + Math.floor(rnd() * 3); if (b[r * 8 + f] || b[r * 8 + 8 + f]) continue; b[r * 8 + f] = 'P'; b[r * 8 + 8 + f] = 'p'; if (!i) mid = r * 8 + f; }
    if (rnd() < 0.4) { const f = F[7], r = 1 + Math.floor(rnd() * 4); if (!b[r * 8 + f]) b[r * 8 + f] = 'P'; } if (rnd() < 0.4) { const f = F[6], r = 3 + Math.floor(rnd() * 4); if (!b[r * 8 + f]) b[r * 8 + f] = 'p'; }
    const near = d => { for (let i = 0; i < 30; i++) { const r = (mid >> 3) + Math.floor(rnd() * (2 * d + 1)) - d, f = (mid & 7) + Math.floor(rnd() * (2 * d + 1)) - d; if (r >= 0 && r < 8 && f >= 0 && f < 8 && !b[r * 8 + f]) return r * 8 + f; } return -1; };
    const k = near(3); if (k < 0) continue; b[k] = 'K'; const q = near(3); if (q < 0) continue; b[q] = 'k'; if (Math.max(Math.abs((k >> 3) - (q >> 3)), Math.abs((k & 7) - (q & 7))) < 2) continue;
    let f = ''; for (let r = 7; r >= 0; r--) { let e = 0; for (let i = 0; i < 8; i++) { const x = b[r * 8 + i]; if (!x) e++; else { f += (e || '') + x; e = 0; } } f += (e || '') + (r ? '/' : ''); }
    C.load(f + (rnd() < 0.5 ? ' w' : ' b') + ' - - 0 45'); if (C.inCheck() || C.attacked(C.kings[C.side ^ 1], C.side) || C.material(C.side) > 1) continue; return C.fen();
  }
}
async function squeeze(ask) {
  for (let i = 0; i < 60; i++) {
    C.load(blocked()); const a = C.think(11, { nodes: 25000 }); if (a.score < 150 || a.score > MATEISH || cap(a.move) || promo(a.move) || C.legal().length < 4) continue;
    if (!root.Tactics.name([a.move], 1, -1).includes('Zugzwang')) continue; const fen = C.fen(), q = await ask(fen, [], 2, 12000); if (!q || q.length < 2 || q[0].s < 200 || q[1].s > 130) continue;
    const p = await line(ask, fen, 0); if (p && p.themes.includes('Zugzwang')) { p.set = 1; return p; }
  }
  return null;
}
async function line(ask, start, slip) {
  const mv = []; let mated = false, tail = [];
  for (let k = 0; k < 7; k++) {
    const a = await ask(start, mv, 2, 70000); if (!a || !a.length) break; const best = a[0], second = a[1];
    const last = best.s === 19999, sole = !second || last || (second.s < 130 && chance(best.s) - chance(second.s) > 0.45); if (best.s < 200 || !sole) break;
    mv.push(best.m); tail = a.pv.slice(1); if (last) { mated = true; break; }
    const b = await ask(start, mv, 1, 30000); if (!b || !b.length) break; mv.push(b[0].m);
  }
  if (mv.length % 2 === 0) mv.pop(); if (!mv.length) return null;
  C.load(start); const ln = uci2line(mv.join(' ')); if (ln.length !== mv.length) return null;
  if (!mated && (C.material(C.side) > 1 || (ln.length === 1 && cap(slip) && to(slip) === to(ln[0])))) return null;
  let after = []; if (!mated) { after = paid(ln, tail); if (!after) return null; }
  C.load(start); const p = pack({ line: ln, mated }, slip, after); p.last = slip ? C.uci(slip) : ''; return p;
}
/* Follows the expected line until the gain shows on the board. */
function paid(ln, tail) {
  const us = C.side, start = C.material(us), all = ln.concat(), extra = []; let made = 0, ok = -1; for (const m of ln) { C.make(m); made++; }
  const good = () => C.material(us) - start >= 2; if (good() && !(C.legal().some(m => cap(m) && C.see(m) > 0))) ok = 0;
  for (const u of tail) { if (ok >= 0) break; const m = C.fromUci(u); if (!m) break; C.make(m); made++; extra.push(m); if (!C.legal().length && C.inCheck()) { ok = extra.length; break; } if (extra.length % 2 === 0 && good() && !(C.legal().some(m => cap(m) && C.see(m) > 0))) ok = extra.length; }
  while (made--) C.unmake(); return ok < 0 ? null : extra.slice(0, ok);
}

root.Maker = { step, deep, build, squeeze, features, rate, NAMES, wc, uci2line, line2uci, judge, follow, reset() { game = null; } };
})(typeof self !== 'undefined' ? self : globalThis);
