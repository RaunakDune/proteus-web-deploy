/* DEIMOSBC demo. Needs ../js/network.js, ../js/site.js and ledger.js; the
   simulation runs in deimosbc-worker.js. */
(() => {
"use strict";
const { $, put, fmt, pct, val, status, layer, reduceMotion } = Site;
const V = "?v=2026-12-31";
const compute = Site.engine("js/deimosbc-worker.js" + V, ["js/deimosbc-engine.js" + V, "js/deimosbc-worker.js" + V]);
const S = { blocked: new Set(), floods: [], res: null, opts: null, frame: 0, playing: 0, seed: 7, policy: "discard_both", tampered: -1, summary: "" };
let latest = 0;                                      // the newest run wins
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

Site.sliders({ damage: (v) => v + "%", agents: (v) => v, minutes: (v) => v + " min", sigma: (v) => v + " m", fabricate: (v) => v + "%", spam: (v) => v + "%",
  faulty: (v) => v + "%", procs: (v) => v, range: (v) => v + " m", support: (v) => v, theta: (v) => v + " m", freeze: (v) => (+v >= 100 ? "never" : v + "%") });

/* ------------------------------------------------------------------- runs */
function newDamage() { S.seed = (S.seed * 48271 + 11) % 2147483647; const d = Roads.floodDamage(map.net, val("damage"), S.seed); S.blocked = d.blocked; S.floods = d.floods; }
function options() {
  const [x0, y0, x1, y1] = map.net.bbox, agents = val("agents");
  return { agents, minutes: val("minutes"), sigma: val("sigma"), fabricate: val("fabricate"), spam: val("spam"), faulty: val("faulty"),
    processors: val("procs"), range: val("range"), tamper: $("tamper").checked, seed: S.seed,
    protocol: { policy: S.policy, minSupport: val("support"), mergeRadius: val("theta"), freezeRate: val("freeze") >= 100 ? 2 : val("freeze") / 100,
      cell: Math.max(80, Math.min(300, Math.sqrt((x1 - x0) * (y1 - y0) / (3 * agents)))) } };     // about three task cells per volunteer
}
async function run(animate = true) {
  if (!map.net) return;
  const mine = ++latest, opts = options(); stop(); S.res = null; map.draw();
  status("Volunteers are collecting traces…");
  let r;
  try { r = await compute({ type: "simulate", blocked: [...S.blocked], opts }); }
  catch (err) { if (mine === latest) status("The simulation stopped: " + err.message, true); return; }
  if (mine !== latest) return;
  const m = r.metrics;
  S.res = r; S.opts = opts; S.tampered = -1; note("");
  r.withTxs = r.blocks.filter((b) => b.txs.length);
  $("time").max = r.frames.length;
  S.summary = `${opts.agents} volunteers | ${fmt(m.accepted + m.rejected + m.disputed)} traces | ${fmt(m.blocks)} blocks | ${r.releases.length} map versions` +
    (m.frozen ? ` | chain frozen at ${clock(m.freezeAt.t)}` : "") + (m.rejectedProposals ? ` | ${fmt(m.rejectedProposals)} tampered blocks refused` : "");
  const odd = ["fabricate", "spam", "faulty"].map((k) => m.byRole[k]).filter(Boolean), total = (k) => odd.reduce((s, x) => s + x[k], 0);
  put("m-acc", fmt(m.accepted));
  put("m-acc-s", `traces accepted on chain, ${fmt(m.rejected)} rejected, ${fmt(m.disputed)} discarded in conflicts`);
  put("m-bad", odd.length ? `${total("disabled")} of ${total("n")}` : "n/a");
  put("m-delay", m.medianDelay == null ? "n/a" : clock(m.medianDelay));
  if (animate && !reduceMotion) play(0); else setFrame(r.frames.length);
}
$("run").addEventListener("click", () => run());
$("reshuffle").addEventListener("click", () => { newDamage(); run(); });
$("damage").addEventListener("change", () => { newDamage(); run(); });
for (const id of ["agents", "minutes", "sigma", "fabricate", "spam", "faulty", "procs", "range", "tamper"]) $(id).addEventListener("change", () => run());
for (const id of ["support", "theta", "freeze"]) $(id).addEventListener("change", () => run(false));
for (const [id, policy] of [["pol-both", "discard_both"], ["pol-evid", "evidence"]]) $(id).addEventListener("click", () => {
  S.policy = policy; $("pol-both").setAttribute("aria-pressed", String(policy === "discard_both")); $("pol-evid").setAttribute("aria-pressed", String(policy === "evidence"));
  run(false);
});

/* ----------------------------------------------------------------- replay */
const releaseAt = (t) => S.res.releases.findLastIndex((x) => x.t <= t);
let ledgerDrawn = 0;
function setFrame(f) {
  const r = S.res; if (!r) return;
  S.frame = Math.max(0, Math.min(r.frames.length, f));
  const t = S.frame * r.FR, k = releaseAt(t), v = r.timeline[k], now = performance.now(), end = clock(r.frames.length * r.FR);
  $("time").value = S.frame; $("time").setAttribute("aria-valuetext", `${clock(t)} of ${end}`); put("time-o", `${clock(t)} of ${end}`);
  put("m-rec", v ? pct(v.recall) : "n/a"); put("m-pre", v ? pct(v.precision) : "n/a"); put("m-con", v ? pct(v.contamination) : "n/a");
  if (!S.playing || now - ledgerDrawn > 250) { ledger(t); ledgerDrawn = now; }        // the list need not follow every frame
  if (S.frame >= r.frames.length) status(S.summary, true);
  else status(`${clock(t)} after landfall | ${k >= 0 ? `map version ${k + 1} released` : "no map released yet"}`);
  map.draw();
}
function play(from) {
  const r = S.res; if (!r) return;
  stop(); const F = r.frames.length; let at = from >= F ? 0 : from, last = performance.now();
  put("play", "Pause");
  const tick = (now) => {
    if (map.visible) at += (now - last) / 9000 * F;                                     // hold while the map is out of view
    last = now;
    if (at >= F) { stop(); setFrame(F); return; }
    setFrame(Math.round(at)); S.playing = requestAnimationFrame(tick);
  };
  S.playing = requestAnimationFrame(tick);
}
function stop() { cancelAnimationFrame(S.playing); S.playing = 0; put("play", "Replay"); }
$("play").addEventListener("click", () => { if (S.playing) { stop(); setFrame(S.frame); } else play(S.frame); });
$("time").addEventListener("input", () => { const f = +$("time").value; stop(); setFrame(f); });

/* ----------------------------------------------------------------- ledger */
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function note(text, kind = "") { put("chainmsg", text); $("chainmsg").className = "chainmsg " + kind; }
function ledger(t) {
  const r = S.res, head = r.blocks[r.blocks.findLastIndex((b) => b.t <= t)], shown = r.withTxs.slice(0, r.withTxs.findLastIndex((b) => b.t <= t) + 1).slice(-60).reverse();
  put("ledger-title", `Ledger: ${fmt(head.h)} blocks, latest hash ${head.hash.slice(0, 12)}…`);
  $("blocks").innerHTML = shown.length ? shown.map((b) => `<details class="blk${b.h === S.tampered ? " tampered" : ""}"><summary><span>#${b.h}</span><span>${clock(b.t)}</span><span>${b.proposer}</span><span>${esc(b.txs[0])}${b.txs.length > 1 ? ` and ${b.txs.length - 1} more` : ""}</span><span>${b.hash.slice(0, 10)}</span></summary>
      <ul>${b.txs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="meta">previous ${b.prev.slice(0, 16)}… | transactions ${b.txRoot.slice(0, 16)}… | state ${b.app.slice(0, 16)}… | signed by ${b.attest.join(", ")}</p></details>`).join("")
    : "<p>No transactions yet. The processors add a block every 5 seconds.</p>";
}
$("verify").addEventListener("click", () => {
  if (!S.res) return; const v = Ledger.verify(S.res.blocks);
  if (v.ok) note(`All ${fmt(S.res.blocks.length - 1)} blocks match their hashes and link back to the first block.`, "ok");
  else note(`Block #${v.at} fails: ${v.why}. The processors would reject this chain.`, "err");
});
$("tamper-btn").addEventListener("click", () => {
  if (!S.res) return;
  const t = S.frame * S.res.FR, bad = /rejected|disputed/, seen = S.res.withTxs.filter((b) => b.t <= t);
  if (!seen.length) { note("There are no transactions to tamper with yet."); return; }
  const refused = seen.filter((b) => b.txs.some((x) => bad.test(x))), pool = refused.length ? refused : seen;
  const b = pool[Math.floor(Math.random() * pool.length)], i = Math.max(0, b.txs.findIndex((x) => bad.test(x))), before = b.txs[i];
  let after = before.replace(/(rejected|disputed)( \(.*\))?/, "accepted +120m").replace(/ assigned$/, " assigned to someone else");
  if (after === before) after = before + " (edited)";
  b.txs[i] = after; S.tampered = b.h; stop();
  note(`Block #${b.h} now says “${after}” instead of “${before}”. Press Verify chain.`);
  ledger(t);
});

/* -------------------------------------------------------------------- map */
const map = Site.map({ paint, onStreet(chain) {
  const ids = map.chains.list[chain], block = !S.blocked.has(ids[0]);
  for (const e of ids) block ? S.blocked.add(e) : S.blocked.delete(e);
  run();
} });
const C = Object.fromEntries(["road", "blocked", "final", "people", "muted", "chain", "hazard", "proc", "bad"].map((k) => [k, map.color(k)]));
Site.showButtons((what, set) => {
  set("streets", true); set("blocked", true);
  set("procs", what === "procs" || what === "people"); set("people", what === "people" || what === "procs"); set("bad", what === "people");
  set("hazards", what !== "procs"); set("chain", what === "chain"); set("released", what === "released");
  if (S.res && (what === "released" || what === "chain")) { stop(); setFrame(S.res.frames.length); } else map.draw();
});

function paint(m, highlight) {
  const { ctx, zoom } = m, r = S.res, t = r ? S.frame * r.FR : 0, blocked = layer("blocked");
  const ring = (x, y, radius) => { ctx.beginPath(); ctx.arc(x, y, radius, 0, 2 * Math.PI); };
  if (blocked) for (const f of S.floods) { ctx.fillStyle = "rgba(44,102,214,0.07)"; ring(m.x(f.x), m.y(f.y), f.r * m.s); ctx.fill(); }
  if (layer("streets")) m.streets([...m.net.edges.keys()].filter((i) => !(blocked && S.blocked.has(i))), C.road, Math.max(1.5, 3.2 * zoom));
  if (blocked) m.streets(S.blocked, C.blocked, Math.max(1.5, 2.6 * zoom), [5, 4]);
  highlight();
  if (!r) return;
  const k = releaseAt(t);
  if (k >= 0 && layer("released")) {
    const { segs } = r.releases[k], { falseSeg } = r.timeline[k], w = Math.max(2.5, 4 * zoom);
    m.stroke(C.final, w, () => segs.forEach((g, i) => { if (!falseSeg[i]) m.line(g[0], g[1], g[2], g[3]); }));
    m.stroke(C.bad, w + 1, () => segs.forEach((g, i) => { if (falseSeg[i]) m.line(g[0], g[1], g[2], g[3]); }));
  }
  if (layer("chain")) m.stroke(C.chain, Math.max(1, 1.6 * zoom), () => { for (const h of r.hist) if (h.born <= t && h.died > t) m.line(h.a[0], h.a[1], h.b[0], h.b[1]); });
  if (layer("hazards")) m.stroke(C.hazard, 2, () => { for (const h of r.hazards) if (h.born <= t && h.died > t) { const x = m.x(h.x), y = m.y(h.y);
    ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); } });
  if (layer("procs")) for (const p of r.procs) {
    const x = m.x(p.pos[0]), y = m.y(p.pos[1]);
    ctx.strokeStyle = C.proc; ctx.lineWidth = 1; ctx.globalAlpha = 0.45; ctx.setLineDash([2, 4]); ring(x, y, S.opts.range * m.s); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = p.tamper ? C.bad : C.proc; ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 7, y + 5); ctx.lineTo(x - 7, y + 5); ctx.closePath(); ctx.fill();
  }
  if (layer("people") && r.frames.length) {
    const f = Math.min(r.frames.length - 1, Math.max(0, S.frame - 1)), pos = r.frames[f], st = r.statusFrames[f];   // 0 active, 1 suspended, 2 disabled, 3 stopped
    for (let i = 0; i < r.roles.length; i++) {
      const x = m.x(pos[2 * i]), y = m.y(pos[2 * i + 1]);
      ring(x, y, 3.5);
      if (st[i] === 0) { ctx.fillStyle = C.people; ctx.fill(); }
      else { ctx.strokeStyle = st[i] === 1 ? C.hazard : C.muted; ctx.lineWidth = 1.5; if (st[i] === 2) { ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); } ctx.stroke(); }
      if (layer("bad") && r.roles[i] !== "honest") { ctx.strokeStyle = C.bad; ctx.lineWidth = 2; ring(x, y, 7); ctx.stroke(); }
    }
  }
}

/* ------------------------------------------------------------------ start */
Site.areas({ campusUrl: "../js/uh-campus.json" + V, onNetwork(net, tiles) {
  stop(); S.res = null; compute({ type: "net", net: Site.plain(net) });
  map.setNetwork(net, tiles); newDamage(); run(false);
} }).select("grid");
})();
