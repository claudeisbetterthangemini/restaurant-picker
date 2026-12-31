/* Endless chess puzzles: the background thread. Makes puzzles around the level it is told to aim for, leaning toward
   the tactics the player needs, names tactics in old puzzles, and judges surprise moves.
   The page can hand over the source files as text when it cannot be loaded by address. */
if (!self.Maker) importScripts('engine.js', 'openings.js', 'model.js', 'tactics.js', 'compose.js', 'maker.js');

let aim = 1200, on = false, turn = 0, want = [], running = false, part = 1, low = false, bare = false, full = [];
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

/* Builds one of the wanted tactics. Learns as it goes which ones it finds quickly at this level and tries those first;
   once a couple are ready the page stops asking for them, and the slower ones get their turn. */
let found = {}, foundAt = 0;
function build(rare) {
  if (Math.abs(aim - foundAt) > 150) { found = {}; foundAt = aim; }
  const w = rare.map(t => { const f = found[t] || [0, 0]; return (f[0] + 0.5) / (f[1] + 3000); }), top = Math.max(...w), W = w.map(x => Math.max(x, top * 0.15)); let r = Math.random() * W.reduce((a, b) => a + b, 0), i = 0; while (i < W.length - 1 && (r -= W[i]) > 0) i++;
  const t0 = Date.now(); let p = Maker.build(rare[i], aim); if (p && full.includes(rare[i]) && Math.abs(p.rating - aim) > 150) p = null;      /* full: enough roughly right ones, only close ones help now */
  const f = found[rare[i]] = found[rare[i]] || [0, 0]; f[1] += Date.now() - t0; if (p) { f[0]++; delete p.slip; } return p;
}
let now = 1;
async function tick() {
  if (!on || running) return; running = true; let p = null;
  try {
    const all = Object.keys(Compose.SETUPS), rare = want.filter(t => all.includes(t) && !(t === 'Back-rank mate' && aim < 1200)),      /* self-play already gives beginners plenty of those */
      r = Math.random(), deep = fish && fish.ready && Math.random() < part;
    /* Self-play finds easy and middling puzzles; near the top it finds almost none, so there both threads mostly build.
       The deep search is worth its time from about 1200 up. bare: hardly a puzzle in stock, so quick ones come first,
       or a new player could wait more than a minute. */
    const share = bare ? 0 : !deep ? (aim > 1700 ? (low ? 0.7 : 0.9) : 0.6) : aim < 1200 ? 0.65 : aim > 2050 ? 0.7 : 0.35;
    if (!bare && want.includes('Zugzwang') && fish && fish.ready && r > 0.93) { p = await Maker.squeeze(ask); if (p && Math.abs(p.rating - aim) > 320) p = null; }
    else if (r < share && (rare.length || aim > 1700)) p = build(rare.length ? rare : all);
    else if (deep && aim >= 1200) p = await Maker.deep(ask, { want: low || bare ? [] : want, look: aim > 1700 ? 2 : 1, endings: wants(ENDS) ? 0.35 : 0.15, sharp: low ? 0.5 : 0.6 });      /* low: nearly empty, so anything good near the level */
    else { if (turn++ % 40 === 0) now = style(); p = Maker.step({ style: now, nodes: 250000, mix: mix(), hunt: wants(MATES) ? 0.8 : 0.3 }); if (p) { now = style(); Maker.reset(); } }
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
  if (d.aim) aim = d.aim; if (d.want) { want = d.want; low = !!d.low; bare = !!d.bare; full = d.full || []; }
  if (d.on !== undefined) { const was = on; on = d.on; if (on && !was) next(); }
  if (d.rename) for (let i = 0; i < d.rename.length; i += 25) postMessage({ named: rename(d.rename.slice(i, i + 25)) });
  if (d.judge) { let r; try { r = Maker.judge(d.judge.fen, d.judge.move); } catch (x) { r = { good: false }; } postMessage({ verdict: { id: d.judge.id, good: r.good } }); }
};
