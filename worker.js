/* Endless chess puzzles: the background thread. Makes puzzles around the level it is told to aim for, leaning toward
   the tactics the player needs, names tactics in old puzzles, and judges surprise moves.
   The page can hand over the source files as text when it cannot be loaded by address. */
if (!self.Maker) importScripts('engine.js', 'openings.js', 'model.js', 'tactics.js', 'compose.js', 'maker.js');

let aim = 1200, on = false, turn = 0, want = [], running = false, part = 1, low = false;
const chan = new MessageChannel(); chan.port1.onmessage = tick;
const next = () => chan.port2.postMessage(0);
const MATES = ['Checkmate', 'Back-rank mate', 'Smothered mate'], ENDS = ['Endgame', 'Zugzwang', 'Advanced pawn'];
const wants = list => want.some(t => list.includes(t));

/* Easier tiers for lower targets, deeper ones for higher; always some mix, because the difficulty is only known afterwards. */
function style() {
  const r = Math.random();
  if (aim < 900) return r < 0.9 ? 0 : 1;
  if (aim < 1250) return r < 0.3 ? 0 : 1;
  if (aim < 1600) return r < 0.6 ? 1 : 2;
  if (aim < 1850) return r < 0.2 ? 1 : 2;
  return r < 0.7 ? 2 : 3;
}
const mix = () => [wants(MATES) ? 0.5 : 0.25, wants(ENDS) ? 0.35 : 0.2];

/* ---------- a Stockfish of this thread's own, for the deep search ---------- */
let fish = null, job = null;
function hire(base) {
  try {
    fish = new Worker(new URL('stockfish.js', base).href + '#' + encodeURIComponent(new URL('stockfish.wasm', base).href));
    fish.onerror = () => { fish = null; if (job) { const j = job; job = null; j.done(null); } };
    fish.onmessage = e => {
      const l = String(e.data); if (l === 'readyok') { fish.ready = true; return; } if (!job) return;
      const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
      if (m && !/(upper|lower)bound/.test(l)) { const pv = m[4].trim().split(' '); job.out[m[1] - 1] = { m: pv[0], s: m[2] === 'mate' ? (m[3] > 0 ? 20000 - m[3] : -20000 - m[3]) : +m[3], pv }; }
      if (l.startsWith('bestmove')) { const j = job; job = null; const a = j.out.filter(Boolean).sort((x, y) => y.s - x.s); a.pv = a[0] ? a[0].pv : []; j.done(a); }
    };
    fish.postMessage('uci'); fish.postMessage('setoption name Hash value 16'); fish.postMessage('isready');
  } catch (e) { fish = null; }
}
const ask = (fen, moves, n, nodes) => new Promise(done => { if (!fish) return done(null); job = { done, out: [] }; fish.postMessage('setoption name MultiPV value ' + n); fish.postMessage('position fen ' + fen + (moves.length ? ' moves ' + moves.join(' ') : '')); fish.postMessage('go nodes ' + nodes); });

let now = 1;
async function tick() {
  if (!on || running) return; running = true; let p = null;
  try {
    /* below about 1200 the plain search already finds plenty; the deep one is for harder puzzles */
    if (fish && fish.ready && Math.random() < part * (aim < 1200 ? 0.35 : 1)) {
      const rare = want.filter(t => Compose.SETUPS[t]), r = Math.random();
      if (low) p = await Maker.deep(ask, { want: [], look: aim > 1700 ? 2 : 1, endings: 0.25, sharp: 0.5 });      /* nearly empty: anything good near the level */
      else if (want.includes('Zugzwang') && r < 0.08) { p = await Maker.squeeze(ask); if (p && Math.abs(p.rating - aim) > 320) p = null; } else if (rare.length && r < 0.55) p = await Maker.compose(ask, [rare[Math.floor(Math.random() * rare.length)]], aim);      /* one at a time, or the easiest crowds out the rest */
      else p = await Maker.deep(ask, { want, look: aim > 1700 ? 2 : 1, endings: wants(ENDS) ? 0.35 : 0.15, sharp: 0.6 });
    }
    else { if (turn++ % 40 === 0) now = style(); p = Maker.step({ style: now, nodes: 250000, mix: mix() }); if (p) { now = style(); Maker.reset(); } }
  } catch (e) { Maker.reset(); console.error('puzzle maker: ' + (e.stack || e)); }
  running = false; if (p) { delete p.f; postMessage({ puzzle: p }); }
  if (on) next();
}
/* Names the tactics in puzzles made before the names improved. */
function rename(list) {
  const out = []; for (const e of list) { let h = null; try { Chess.load(e.f); const own = e.s.split(' ').length, l = Maker.uci2line(e.s + (e.a ? ' ' + e.a : '')); if (l.length >= own) h = Tactics.name(l, own, -1); } catch (x) {} out.push([e.t, h]); }
  return out;
}
onmessage = e => {
  const d = e.data;
  if (d.deep) { part = d.part || 1; hire(d.deep); }
  if (d.aim) aim = d.aim; if (d.want) { want = d.want; low = !!d.low; }
  if (d.on !== undefined) { const was = on; on = d.on; if (on && !was) next(); }
  if (d.rename) for (let i = 0; i < d.rename.length; i += 25) postMessage({ named: rename(d.rename.slice(i, i + 25)) });
  if (d.judge) { let r; try { r = Maker.judge(d.judge.fen, d.judge.move); } catch (x) { r = { good: false }; } postMessage({ verdict: { id: d.judge.id, good: r.good } }); }
};
