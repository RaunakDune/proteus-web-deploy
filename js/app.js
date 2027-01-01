/* Proteus demo. Needs network.js and site.js; the simulation and the Proteus
   pipeline run in proteus-worker.js. */
(() => {
"use strict";
const { $, put, fmt, pct, val, status, layer, reduceMotion } = Site;
const V = "?v=2026-12-31";
const compute = Site.engine("js/proteus-worker.js" + V, ["js/proteus-engine.js" + V, "js/proteus-worker.js" + V]);
const S = { destroyed: new Set(), sim: null, res: null, step: Infinity, seed: 7, walking: false };
let walk = 0, pass = 0;                              // the newest request wins

Site.sliders({ damage: (v) => v + "%", agents: (v) => v, steps: (v) => v, sigma: (v) => v + " m", theta: (v) => v + " m", k: (v) => v, omega: (v) => v + "°", l: (v) => v + " m" });

/* ------------------------------------------------------------------- runs */
function newDamage() { S.seed = (S.seed * 48271 + 11) % 2147483647; S.destroyed = Roads.randomDestroy(map.net, val("damage"), S.seed, map.chains); }
async function sendVolunteers(animate = true) {
  if (!map.net) return;
  const mine = ++walk; S.walking = true; S.res = null;
  status("Volunteers are walking…");
  try {
    const sim = await compute({ type: "simulate", destroyed: [...S.destroyed], opts: { agents: val("agents"), steps: val("steps"), sigma: val("sigma"), seed: S.seed } });
    if (mine !== walk) return;
    S.sim = sim;
    if (animate && !reduceMotion) await replay(sim.steps, mine);
    if (mine !== walk) return;
    S.walking = false; await runProteus();
  } catch (err) { if (mine === walk) { S.walking = false; status("The simulation stopped: " + err.message, true); } }
}
// Show the walk itself for two seconds before the results.
const replay = (total, mine) => new Promise((resolve) => {
  const t0 = performance.now();
  const tick = (now) => {
    const f = Math.min(1, (now - t0) / 2200);
    if (mine !== walk || f === 1) { S.step = Infinity; resolve(); return; }
    S.step = Math.max(1, Math.floor(f * total)); map.draw(); status(`Volunteers are walking… step ${S.step} of ${total}`);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
async function runProteus() {
  const mine = ++pass; status("Verifying and combining…"); map.draw();
  const res = await compute({ type: "run", destroyed: [...S.destroyed], params: { theta: val("theta"), k: val("k"), omega: val("omega"), l: val("l"), junctionRadius: 15 } });
  if (mine !== pass || S.walking) return;            // a newer run has started
  S.res = res; const m = res.metrics;
  put("m-cov", pct(m.coverage)); put("m-ver", pct(m.points ? m.verifiedPoints / m.points : 0));
  put("m-rec", pct(m.recall)); put("m-pre", m.kept ? pct(m.precision) : "n/a");
  put("m-del", S.destroyed.size ? pct(m.destroyedRemoved) : "n/a"); put("m-jn", fmt(m.junctions));
  status(`${fmt(m.points)} GPS fixes from ${S.sim.agents.length} volunteers`, true);
  map.draw();
}
$("run").addEventListener("click", () => sendVolunteers());
$("reshuffle").addEventListener("click", () => { newDamage(); sendVolunteers(); });
$("damage").addEventListener("change", () => { newDamage(); sendVolunteers(); });
for (const id of ["agents", "steps", "sigma"]) $(id).addEventListener("change", () => sendVolunteers());
let timer = 0;
for (const id of ["theta", "k", "omega", "l"]) $(id).addEventListener("input", () => {
  clearTimeout(timer);                               // the end of a walk reads the sliders anyway
  timer = setTimeout(() => { if (S.sim && !S.walking) runProteus().catch((err) => status("Proteus stopped: " + err.message, true)); }, 250);
});

/* -------------------------------------------------------------------- map */
const map = Site.map({ paint, onStreet(chain) {
  const ids = map.chains.list[chain], destroy = !S.destroyed.has(ids[0]);
  for (const e of ids) destroy ? S.destroyed.add(e) : S.destroyed.delete(e);
  sendVolunteers();
} });
const C = Object.fromEntries(["road", "trace", "verified", "final", "blocked", "junction", "people"].map((k) => [k, map.color(k)]));
Site.showButtons((what, set) => {
  const order = ["traces", "verified", "junctions", "final"];
  for (const n of order) set(n, n === what || (n === "traces" && what === "verified"));
  set("map", true); set("damage", true); map.draw();
});

// Hundreds of thousands of GPS fixes: write them into a pixel buffer and draw
// it with one call, instead of one canvas call per point.
const dots = document.createElement("canvas"), dotCtx = dots.getContext("2d");
let image = null;
function points(m, sim, keep, color, alpha, size) {
  const W = m.canvas.width, H = m.canvas.height;
  if (!image || image.width !== W || image.height !== H) { dots.width = W; dots.height = H; image = dotCtx.createImageData(W, H); }
  const px = new Uint32Array(image.data.buffer); px.fill(0);
  const hex = parseInt(color.slice(1), 16), packed = (255 << 24 | (hex & 255) << 16 | (hex >> 8 & 255) << 8 | hex >> 16) >>> 0;   // little-endian RGBA
  const w = Math.max(1, Math.round(size * m.dpr)), half = w >> 1, k = m.s * m.dpr, ox = m.ox * m.dpr, oy = m.oy * m.dpr, { X, Y, n } = sim;
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue;
    const x0 = Math.round(X[i] * k + ox) - half, y0 = Math.round(oy - Y[i] * k) - half;
    if (x0 >= W || y0 >= H || x0 + w <= 0 || y0 + w <= 0) continue;
    for (let y = Math.max(0, y0); y < Math.min(H, y0 + w); y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) px[y * W + x] = packed;
  }
  dotCtx.putImageData(image, 0, 0);
  m.ctx.save(); m.ctx.setTransform(1, 0, 0, 1, 0, 0); m.ctx.globalAlpha = alpha; m.ctx.drawImage(dots, 0, 0); m.ctx.restore();
}

function paint(m, highlight) {
  const { ctx, zoom } = m, { sim, res } = S, damage = layer("damage"), nodes = m.net.nodes;
  if (layer("map")) m.streets([...m.net.edges.keys()].filter((i) => !(damage && S.destroyed.has(i))), C.road, Math.max(1.5, 3.2 * zoom));
  if (damage) m.streets(S.destroyed, C.blocked, Math.max(1.5, 2.6 * zoom), [5, 4]);
  highlight();
  if (sim && (layer("traces") || layer("verified"))) {
    const size = Math.max(1, Math.min(2, m.s * 0.7)), ok = res && layer("verified") ? res.ok : null;
    if (layer("traces")) points(m, sim, (i) => sim.S[i] <= S.step && !(ok && ok[i]), C.trace, 0.35, size);
    if (ok) points(m, sim, (i) => ok[i] === 1, C.verified, layer("final") ? 0.16 : 0.45, size);
  }
  if (res && layer("final")) m.stroke(C.final, Math.max(2.5, 4 * zoom), () => res.subs.forEach((g, i) => { if (res.kept[i]) m.line(g[0], g[1], g[2], g[3]); }));
  if (res && layer("junctions")) { ctx.strokeStyle = C.junction; ctx.lineWidth = 2; for (const [x, y] of res.junctions) { ctx.beginPath(); ctx.arc(m.x(x), m.y(y), 5, 0, 2 * Math.PI); ctx.stroke(); } }
  if (sim && S.step !== Infinity) {
    ctx.fillStyle = C.people;
    for (const path of sim.agents) { const p = nodes[path[Math.min(path.length - 1, S.step)]]; ctx.beginPath(); ctx.arc(m.x(p[0]), m.y(p[1]), 3.5, 0, 2 * Math.PI); ctx.fill(); }
  }
}

/* ------------------------------------------------------------------ start */
Site.areas({ campusUrl: "js/uh-campus.json" + V, onNetwork(net, tiles) {
  S.sim = S.res = null; compute({ type: "net", net: Site.plain(net) });
  map.setNetwork(net, tiles); newDamage(); sendVolunteers(false);
} }).select("grid");
})();
