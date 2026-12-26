/* Endless chess puzzles: the background thread. Makes puzzles around the level it is told to aim for,
   and judges surprise moves. The page can hand over the four source files as text when it cannot be loaded by address. */
if (!self.Maker) importScripts('engine.js', 'openings.js', 'model.js', 'maker.js');

let aim = 1200, on = false, turn = 0;
const chan = new MessageChannel(); chan.port1.onmessage = tick;
const next = () => chan.port2.postMessage(0);

/* Easier tiers for lower targets, deeper ones for higher; always some mix, because the difficulty is only known afterwards. */
function style() {
  const r = Math.random();
  if (aim < 900) return r < 0.95 ? 0 : 1;
  if (aim < 1250) return r < 0.35 ? 0 : 1;
  if (aim < 1600) return r < 0.6 ? 1 : 2;
  if (aim < 1850) return r < 0.2 ? 1 : 2;
  return r < 0.7 ? 2 : 3;
}
let now = 1;
function tick() {
  if (!on) return;
  if (turn++ % 40 === 0) now = style();
  let p = null; try { p = Maker.step({ style: now, nodes: 250000 }); } catch (e) { Maker.reset(); }
  if (p) { delete p.f; postMessage({ puzzle: p }); now = style(); Maker.reset(); }
  next();
}
onmessage = e => {
  const d = e.data;
  if (d.aim) aim = d.aim;
  if (d.on !== undefined) { const was = on; on = d.on; if (on && !was) next(); }
  if (d.judge) { let r; try { r = Maker.judge(d.judge.fen, d.judge.move); } catch (x) { r = { good: false }; } postMessage({ verdict: { id: d.judge.id, good: r.good } }); }
};
