/* Runs the Proteus simulation and pipeline off the main thread. The page also loads
   this file directly when a Web Worker cannot start. */
if (typeof importScripts === "function") importScripts("network.js?v=2026-12-31", "proteus-engine.js?v=2026-12-31");

const state = { net: null, sim: null };           // current streets and latest traces
function handleMessage({ type, net, destroyed, opts, params }) {
  if (type === "net") { state.net = net; state.sim = null; return {}; }
  if (type === "simulate") { state.sim = Proteus.simulate(state.net, new Set(destroyed), opts); return { result: state.sim }; }
  const r = Proteus.run(state.net, new Set(destroyed), state.sim, params);
  return { result: { metrics: r.metrics, ok: r.ver.ok, junctions: r.inter.junctions, subs: r.comb.subs, kept: r.comb.kept }, transfer: [r.ver.ok.buffer] };
}
if (typeof importScripts === "function") self.onmessage = ({ data }) => {
  try { const { result, transfer } = handleMessage(data); self.postMessage({ id: data.id, result }, transfer || []); }
  catch (err) { self.postMessage({ id: data.id, error: String(err && err.message || err) }); }
};
