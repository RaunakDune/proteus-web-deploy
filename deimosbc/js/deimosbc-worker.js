/* Runs the DEIMOSBC simulation off the main thread. The page also loads this file
   directly when a Web Worker cannot start. */
if (typeof importScripts === "function") importScripts("../../js/network.js?v=2026-12-31", "ledger.js?v=2026-12-31", "deimosbc-engine.js?v=2026-12-31");

const state = { net: null };                       // current streets
function handleMessage({ type, net, blocked, opts }) {
  if (type === "net") { state.net = net; return {}; }
  const result = Deimos.simulate(state.net, new Set(blocked), opts);
  return { result, transfer: [...result.frames, ...result.statusFrames].map((f) => f.buffer) };
}
if (typeof importScripts === "function") self.onmessage = ({ data }) => {
  try { const { result, transfer } = handleMessage(data); self.postMessage({ id: data.id, result }, transfer || []); }
  catch (err) { self.postMessage({ id: data.id, error: String(err && err.message || err) }); }
};
