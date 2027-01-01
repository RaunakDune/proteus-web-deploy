/* Crowdsensing Lab: page code shared by the Proteus and DEIMOSBC demos.
   Needs js/network.js. */
const Site = (() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString("en-US");
  const pct = (x) => Math.round(x * 100) + "%";
  const val = (id) => parseFloat($(id).value);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Write text only when it changes: during a replay most of it does not.
  const put = (id, text) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };

  /* ---------------------------------------------------------------- status */
  // The status line changes on every animation frame, so it is not a live region.
  // Results and errors are announced once through a separate polite region.
  function status(text, announce = false) { put("status", text); if (announce) put("announce", text); }

  /* --------------------------------------------------------------- sliders */
  // format: { inputId: (value) => text shown beside the slider and read by screen readers }
  function sliders(format) {
    for (const id in format) {
      const input = $(id), show = () => { const t = String(format[id](input.value)); $(id + "-o").textContent = t; input.setAttribute("aria-valuetext", t); };
      input.addEventListener("input", show); show();
    }
  }

  /* ---------------------------------------------------------- copy buttons */
  document.querySelectorAll("[data-copy]").forEach((button) => {
    const note = button.parentElement.querySelector("[role=status]"); let timer = 0;
    button.addEventListener("click", async () => {
      clearTimeout(timer); note.textContent = "";
      let text = "Copied";
      try { await navigator.clipboard.writeText($(button.dataset.copy).innerText.trim()); }
      catch { getSelection().selectAllChildren($(button.dataset.copy)); text = "Copying was blocked. The text is selected."; }
      note.textContent = text;
      timer = setTimeout(() => { note.textContent = ""; }, 4000);
    });
  });

  /* -------------------------------------------------------- worker requests */
  // Simulations can take seconds, so they run in a Web Worker. If a worker cannot
  // start, the same scripts are loaded into the page and run there.
  function engine(workerUrl, scripts) {
    let worker = null, nextId = 1, lastNet = null, loading = null;
    const waiting = new Map();
    const load = () => loading ||= scripts.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
      const s = document.createElement("script"); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error("a script did not load")); document.head.append(s);
    })), Promise.resolve());
    const inline = async (msg) => { await load(); await new Promise((r) => setTimeout(r, 0)); return handleMessage(msg).result; };
    function fallBack() {
      if (!worker) return;
      worker.terminate(); worker = null;
      const stranded = [...waiting.values()]; waiting.clear();
      const ready = lastNet && !stranded.some((w) => w.msg === lastNet) ? inline(lastNet) : Promise.resolve();
      for (const w of stranded) ready.then(() => inline(w.msg)).then(w.resolve, w.reject);
    }
    try {
      worker = new Worker(workerUrl);
      worker.addEventListener("message", ({ data }) => {
        const w = waiting.get(data.id); if (!w) return;
        waiting.delete(data.id);
        if (data.error) w.reject(new Error(data.error)); else w.resolve(data.result);
      });
      worker.addEventListener("error", (e) => { e.preventDefault(); fallBack(); });
    } catch { worker = null; }
    return (msg) => {
      if (msg.type === "net") lastNet = msg;
      if (!worker) return inline(msg);
      return new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject, msg }); worker.postMessage({ ...msg, id }); });
    };
  }

  /* ------------------------------------------------------------------- map */
  // A pannable, zoomable canvas map. `paint(map)` draws the page's own layers;
  // `onStreet(chain)` is called when a street is clicked.
  function map({ paint, onStreet }) {
    const canvas = $("map"), wrap = $("mapwrap"), ctx = canvas.getContext("2d", { alpha: false });
    const css = getComputedStyle(document.documentElement), images = new Map();
    const m = { ctx, canvas, W: 0, H: 0, dpr: 1, s: 1, ox: 0, oy: 0, net: null, chains: null, tiles: false, visible: true };
    let cx = 0, cy = 0, hover = -1, queued = false, stale = false, drag = null;
    m.color = (name) => css.getPropertyValue("--" + name).trim();
    const C = Object.fromEntries(["mapbg", "ink"].map((k) => [k, m.color(k)]));
    m.x = (x) => x * m.s + m.ox; m.y = (y) => m.oy - y * m.s;               // metres to pixels
    const wx = (px) => (px - m.ox) / m.s, wy = (py) => (m.oy - py) / m.s;    // and back
    const place = () => { m.ox = m.W / 2 - cx * m.s; m.oy = m.H / 2 + cy * m.s; };

    // Draws are merged into one per frame, and skipped while the map is scrolled out of view.
    m.draw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (m.visible) render(); else stale = true; }); };
    function render() {
      if (!m.W) return;
      stale = false; ctx.fillStyle = C.mapbg; ctx.fillRect(0, 0, m.W, m.H);
      if (!m.net) return;
      drawTiles(); ctx.lineCap = "round"; m.zoom = Math.min(2, Math.max(0.6, m.s * 0.6));
      paint(m, () => { if (hover >= 0) { ctx.globalAlpha = 0.35; m.streets(m.chains.list[hover], C.ink, 9); ctx.globalAlpha = 1; } });
    }
    new IntersectionObserver(([e]) => { m.visible = e.isIntersecting; if (m.visible && stale) m.draw(); }, { rootMargin: "100px" }).observe(wrap);
    function measure(w, h) {
      m.W = w; m.H = h; m.dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(w * m.dpr); canvas.height = Math.round(h * m.dpr); ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
      place(); render();
    }
    new ResizeObserver(([e]) => { const { width, height } = e.contentRect; if (width !== m.W || height !== m.H) measure(width, height); }).observe(wrap);
    measure(wrap.clientWidth, wrap.clientHeight);

    m.fit = () => {
      const [x0, y0, x1, y1] = m.net.bbox;
      m.s = Math.min(m.W / ((x1 - x0) * 1.08 + 1), m.H / ((y1 - y0) * 1.08 + 1)); cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; place(); m.draw();
    };
    m.setNetwork = (net, tiles) => { m.net = net; m.chains = Roads.chains(net); m.tiles = tiles; hover = -1; m.fit(); };
    m.line = (ax, ay, bx, by) => { ctx.moveTo(m.x(ax), m.y(ay)); ctx.lineTo(m.x(bx), m.y(by)); };
    m.stroke = (color, width, trace, dash) => { ctx.strokeStyle = color; ctx.lineWidth = width; if (dash) ctx.setLineDash(dash); ctx.beginPath(); trace(); ctx.stroke(); if (dash) ctx.setLineDash([]); };
    m.streets = (ids, color, width, dash) => { const { nodes, edges } = m.net;
      m.stroke(color, width, () => { for (const i of ids) { const a = nodes[edges[i].a], b = nodes[edges[i].b]; m.line(a[0], a[1], b[0], b[1]); } }, dash); };

    function drawTiles() {
      if (!m.tiles) return;
      const pr = m.net.proj, cosLat = Math.cos(pr.lat0 * Math.PI / 180);
      const z = Math.max(3, Math.min(19, Math.round(Math.log2(156543.03 * cosLat * m.s)))), n = 2 ** z;
      const lon2t = (lo) => (lo + 180) / 360 * n, lat2t = (la) => (1 - Math.log(Math.tan(la * Math.PI / 180) + 1 / Math.cos(la * Math.PI / 180)) / Math.PI) / 2 * n;
      const t2lon = (x) => x / n * 360 - 180, t2lat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
      const [lw, ln] = pr.toLL(wx(0), wy(0)), [le, ls] = pr.toLL(wx(m.W), wy(m.H));
      ctx.globalAlpha = 0.55;
      for (let tx = Math.floor(lon2t(lw)); tx <= Math.floor(lon2t(le)); tx++) for (let ty = Math.floor(lat2t(ln)); ty <= Math.floor(lat2t(ls)); ty++) {
        const key = `${z}/${tx}/${ty}`; let img = images.get(key);
        if (!img) { img = new Image(); img.onload = m.draw; img.src = `https://tile.openstreetmap.org/${key}.png`; images.set(key, img); }
        if (!img.complete || !img.naturalWidth) continue;
        const [ax, ay] = pr.toXY(t2lon(tx), t2lat(ty)), [bx, by] = pr.toXY(t2lon(tx + 1), t2lat(ty + 1));
        ctx.drawImage(img, m.x(ax), m.y(ay), m.x(bx) - m.x(ax), m.y(by) - m.y(ay));
      }
      ctx.globalAlpha = 1;
    }

    /* pan, zoom, hover and click */
    function nearestChain(px, py) {
      if (!m.net) return -1;
      const x = wx(px), y = wy(py), { nodes, edges } = m.net; let best = -1, bd = 10 / m.s;
      for (let i = 0; i < edges.length; i++) { const a = nodes[edges[i].a], b = nodes[edges[i].b], d = Roads.segDist(x, y, [a[0], a[1], b[0], b[1]]); if (d < bd) { bd = d; best = i; } }
      return best < 0 ? -1 : m.chains.chainOf[best];
    }
    const setHover = (c) => { if (c === hover) return; hover = c; canvas.classList.toggle("hover", c >= 0); m.draw(); };
    const zoomAt = (f, px, py) => { const x = wx(px), y = wy(py); m.s *= f; cx = x - (px - m.W / 2) / m.s; cy = y + (py - m.H / 2) / m.s; place(); m.draw(); };
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); drag = { x: e.offsetX, y: e.offsetY, cx, cy, moved: false }; canvas.classList.add("dragging"); });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) { setHover(nearestChain(e.offsetX, e.offsetY)); return; }
      const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) { cx = drag.cx - dx / m.s; cy = drag.cy + dy / m.s; place(); m.draw(); }
    });
    const release = () => { const d = drag; drag = null; canvas.classList.remove("dragging"); return d; };
    canvas.addEventListener("pointerup", (e) => { const d = release(); if (!d || d.moved) return; const c = nearestChain(e.offsetX, e.offsetY); if (c >= 0) onStreet(c); });
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("pointerleave", () => setHover(-1));
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    $("zin").addEventListener("click", () => zoomAt(1.4, m.W / 2, m.H / 2));
    $("zout").addEventListener("click", () => zoomAt(1 / 1.4, m.W / 2, m.H / 2));
    $("zfit").addEventListener("click", m.fit);
    document.querySelectorAll("#layers input").forEach((i) => i.addEventListener("change", m.draw));
    return m;
  }
  const layer = (name) => $("L-" + name).checked;
  // "Show ..." buttons in the method section: pick layers, then scroll up to the map.
  function showButtons(choose) {
    document.querySelectorAll("[data-show]").forEach((b) => b.addEventListener("click", () => {
      choose(b.dataset.show, (name, on) => { $("L-" + name).checked = on; });
      $("demo").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }));
  }

  /* ----------------------------------------------------------------- areas */
  // The three area buttons. `onNetwork(net, tiles)` receives each loaded street network.
  function areas({ campusUrl, onNetwork }) {
    let current = "", campus = null;
    const use = (net, hint, attrib, tiles) => { $("area-hint").textContent = hint; $("attrib").textContent = attrib; onNetwork(net, tiles); };
    async function select(a) {
      current = a;
      for (const k of ["grid", "uh", "osm"]) $("area-" + k).setAttribute("aria-pressed", String(k === a));
      $("osm-box").hidden = a !== "osm";
      if (a === "grid") use(Roads.syntheticGrid(), "A street grid rotated like downtown Houston. Blocks are 110 m long.", "Synthetic network", false);
      if (a === "osm") $("area-hint").textContent = "Enter a centre point and load its streets or footpaths from OpenStreetMap.";
      if (a === "uh") {
        if (!campus) {                                      // downloaded only when someone picks it
          status("Loading the UH campus network…");
          try { const r = await fetch(campusUrl); if (!r.ok) throw new Error(r.status); campus = await r.json(); }
          catch { status("The UH campus network did not load. Check your connection and try again.", true); return; }
          if (current !== "uh") return;
        }
        use(Roads.fromCompact(campus), "Footpaths of the University of Houston campus: the largest connected part of the map in ProteusData.", "UH campus: ProteusData | map tiles © OpenStreetMap contributors", true);
      }
    }
    for (const k of ["grid", "uh", "osm"]) $("area-" + k).addEventListener("click", () => select(k));

    async function loadOSM() {
      const c = $("osm-center").value.split(",").map((s) => parseFloat(s));
      if (c.length !== 2 || c.some(isNaN)) { status("Enter the centre as “latitude, longitude”, for example 29.7604, -95.3698.", true); return; }
      const [lat, lon] = c, half = val("osm-size"), mode = $("osm-mode").value, pr = Roads.makeProj(lat, lon);
      const [w, s] = pr.toLL(-half, -half), [e, n] = pr.toLL(half, half);
      status("Downloading streets from OpenStreetMap…"); $("osm-load").disabled = true;
      try {
        let net;
        try { net = await fromVectorTiles(s, w, n, e, mode); }
        catch { net = Roads.fromOverpass(await overpass(Roads.overpassQuery(s, w, n, e, mode))); }
        if (net.edges.length < 10) throw new Error("too few streets in this area");
        if (current !== "osm") return;                      // another area was picked meanwhile
        use(net, `${fmt(Math.round(net.length / 100) / 10)} km of streets around ${lat.toFixed(4)}, ${lon.toFixed(4)}. A large area needs more volunteers and more time.`,
          "Streets: OpenFreeMap / OpenMapTiles | data and map tiles © OpenStreetMap contributors", true);
      } catch (err) { if (current === "osm") status("The streets did not load: " + err.message + ". Wait a minute and try again, or pick a smaller area.", true); }
      finally { $("osm-load").disabled = false; }
    }
    $("osm-load").addEventListener("click", loadOSM);
    $("controls").addEventListener("submit", (e) => { e.preventDefault(); if (current === "osm") loadOSM(); });
    return { select };
  }
  // Streets come from OpenStreetMap vector tiles served by OpenFreeMap. If that fails,
  // fall back to the public Overpass API, which is often busy and can take a minute.
  let tileTemplate = null;
  async function fromVectorTiles(s, w, n, e, mode) {
    if (!tileTemplate) { const r = await fetch("https://tiles.openfreemap.org/planet"); if (!r.ok) throw new Error("tile index returned " + r.status); tileTemplate = (await r.json()).tiles[0]; }
    const tiles = await Promise.all(Roads.tilesFor(s, w, n, e, 14).map(async ([z, x, y]) => {
      const r = await fetch(tileTemplate.replace("{z}", z).replace("{x}", x).replace("{y}", y));
      if (!r.ok) throw new Error("tile returned " + r.status);
      return { z, x, y, buf: await r.arrayBuffer() };
    }));
    return Roads.fromVectorTiles(tiles, s, w, n, e, mode);
  }
  async function overpass(query) {
    let last = "no server answered";
    for (const url of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) {
      try {
        status(`Trying the Overpass server ${new URL(url).hostname}. This can take a minute when it is busy…`);
        const r = await fetch(url, { method: "POST", signal: AbortSignal.timeout(120000), body: new URLSearchParams({ data: query }) });
        if (r.ok) return await r.json();
        last = r.status === 429 ? "the OpenStreetMap servers are busy" : "server returned " + r.status;
      } catch (e) { last = e.name === "TimeoutError" ? "the request timed out" : "the server could not be reached"; }
    }
    throw new Error(last);
  }

  // A network without its projection functions, which cannot be sent to a worker.
  const plain = ({ nodes, edges, adj, bbox, length }) => ({ nodes, edges, adj, bbox, length });

  return { $, put, fmt, pct, val, reduceMotion, status, sliders, engine, plain, map, layer, showButtons, areas };
})();
