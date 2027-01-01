/* Street networks for both demos: synthetic grid, UH campus and OpenStreetMap
   loaders, plus damage patterns. Everything is in local metres, and each network
   carries its own projection: { proj, nodes, edges, adj, bbox, length }. */
const Roads = (() => {
  "use strict";
  const R = 6371008.8, D2R = Math.PI / 180;

  function makeProj(lat0, lon0) {
    const kx = D2R * R * Math.cos(lat0 * D2R), ky = D2R * R;
    return { lat0, lon0,
      toXY: (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky],
      toLL: (x, y) => [x / kx + lon0, y / ky + lat0] };
  }

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

  /* ------------------------------------------------------------------ network */
  function buildNetwork(lonlat, edgeList, proj) {
    if (!proj) {
      let la = 0, lo = 0; for (const [x, y] of lonlat) { lo += x; la += y; }
      proj = makeProj(la / lonlat.length, lo / lonlat.length);
    }
    const xy = lonlat.map(([lo, la]) => proj.toXY(lo, la));
    // largest connected component
    const adj0 = xy.map(() => []);
    const seen = new Set(), E0 = [];
    for (const [a, b] of edgeList) {
      if (a === b) continue;
      const k = a < b ? a + ',' + b : b + ',' + a;
      if (seen.has(k)) continue; seen.add(k);
      E0.push([a, b]); adj0[a].push(b); adj0[b].push(a);
    }
    const comp = new Int32Array(xy.length).fill(-1); let best = -1, bestSize = 0, c = 0;
    for (let s = 0; s < xy.length; s++) {
      if (comp[s] >= 0 || adj0[s].length === 0) continue;
      const st = [s]; comp[s] = c; let size = 0;
      while (st.length) { const u = st.pop(); size++; for (const v of adj0[u]) if (comp[v] < 0) { comp[v] = c; st.push(v); } }
      if (size > bestSize) { bestSize = size; best = c; } c++;
    }
    const remap = new Int32Array(xy.length).fill(-1), nodes = [];
    for (let i = 0; i < xy.length; i++) if (comp[i] === best) { remap[i] = nodes.length; nodes.push(xy[i]); }
    const edges = [], adj = nodes.map(() => []);
    for (const [a, b] of E0) {
      if (comp[a] !== best) continue;
      const A = remap[a], B = remap[b];
      const len = Math.hypot(nodes[B][0] - nodes[A][0], nodes[B][1] - nodes[A][1]);
      if (len < 0.01) continue;
      adj[A].push([B, edges.length]); adj[B].push([A, edges.length]);
      edges.push({ a: A, b: B, len });
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of nodes) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { proj, nodes, edges, adj, bbox: [x0, y0, x1, y1],
      length: edges.reduce((s, e) => s + e.len, 0) };
  }

  function syntheticGrid({ rows = 9, cols = 9, spacing = 110, rotation = -36, lat = 29.7557, lon = -95.3647, sub = 1 } = {}) {
    const proj = makeProj(lat, lon), t = rotation * D2R, c = Math.cos(t), s = Math.sin(t);
    const W = (cols - 1) * spacing, H = (rows - 1) * spacing, ll = [], idx = new Map(), E = [];
    const add = (key, x, y) => { x -= W / 2; y -= H / 2; const X = c * x - s * y, Y = s * x + c * y;
      idx.set(key, ll.length); ll.push(proj.toLL(X, Y)); return idx.get(key); };
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) add(r + ',' + q, q * spacing, r * spacing);
    for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) for (const [dr, dq] of [[0, 1], [1, 0]]) {
      const r2 = r + dr, q2 = q + dq; if (r2 >= rows || q2 >= cols) continue;
      let prev = idx.get(r + ',' + q);
      for (let i = 1; i < sub; i++) { const f = i / sub;
        const n = add([r, q, dr, dq, i].join(','), (q + dq * f) * spacing, (r + dr * f) * spacing); E.push([prev, n]); prev = n; }
      E.push([prev, idx.get(r2 + ',' + q2)]);
    }
    return buildNetwork(ll, E, proj);
  }

  function fromCompact(data) { return buildNetwork(data.n, data.e); }

  function fromOverpass(json) {
    const id2i = new Map(), ll = [], E = [];
    for (const el of json.elements) if (el.type === 'node') { id2i.set(el.id, ll.length); ll.push([el.lon, el.lat]); }
    for (const el of json.elements) if (el.type === 'way' && el.nodes)
      for (let i = 1; i < el.nodes.length; i++) {
        const a = id2i.get(el.nodes[i - 1]), b = id2i.get(el.nodes[i]);
        if (a !== undefined && b !== undefined) E.push([a, b]);
      }
    return buildNetwork(ll, E);
  }

  /* ---------------------------------------------- OpenStreetMap vector tiles */
  // Minimal Mapbox Vector Tile (protobuf) decoder: returns the LineString
  // features of one layer as arrays of [x, y] in tile units, with properties.
  function decodeMVT(buf, wantLayer) {
    const b = new Uint8Array(buf);
    function varint(st) { let r = 0, m = 1, c; do { c = b[st.p++]; r += (c & 0x7f) * m; m *= 128; } while (c & 0x80); return r; }
    function skip(st, wt) { if (wt === 0) varint(st); else if (wt === 1) st.p += 8; else if (wt === 2) { const l = varint(st); st.p += l; } else if (wt === 5) st.p += 4; }
    function str(st, end) { return new TextDecoder().decode(b.subarray(st.p, end)); }
    const out = [], st = { p: 0 };
    while (st.p < b.length) {
      const tag = varint(st), f = Math.floor(tag / 8), wt = tag & 7;
      if (f !== 3 || wt !== 2) { skip(st, wt); continue; }
      const lend = varint(st) + st.p; let name = '', extent = 4096; const keys = [], vals = [], feats = [];
      while (st.p < lend) {
        const t = varint(st), lf = Math.floor(t / 8), lw = t & 7;
        if (lf === 1) { const l = varint(st); name = str(st, st.p + l); st.p += l; }
        else if (lf === 3) { const l = varint(st); keys.push(str(st, st.p + l)); st.p += l; }
        else if (lf === 4) { const vend = varint(st) + st.p; let v = null;
          while (st.p < vend) { const vt = varint(st), vf = Math.floor(vt / 8), vw = vt & 7;
            if (vf === 1) { const l = varint(st); v = str(st, st.p + l); st.p += l; } else if (vf === 7) v = !!varint(st);
            else if (vf === 4 || vf === 5) v = varint(st); else skip(st, vw); }
          vals.push(v); }
        else if (lf === 5) extent = varint(st);
        else if (lf === 2) { const l = varint(st); feats.push([st.p, st.p + l]); st.p += l; }
        else skip(st, lw);
      }
      st.p = lend;
      if (name !== wantLayer) continue;
      for (const [fs, fe] of feats) {
        const fst = { p: fs }; let type = 0, tags = [], geom = [];
        while (fst.p < fe) {
          const t = varint(fst), ff = Math.floor(t / 8), fw = t & 7;
          if ((ff === 2 || ff === 4) && fw === 2) { const end = varint(fst) + fst.p; const arr = []; while (fst.p < end) arr.push(varint(fst)); if (ff === 2) tags = arr; else geom = arr; }
          else if (ff === 3) type = varint(fst); else skip(fst, fw);
        }
        if (type !== 2) continue;
        const props = {}; for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
        const lines = []; let x = 0, y = 0, i = 0, cur = null;
        const zz = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);
        while (i < geom.length) {
          const cmd = geom[i] & 7, cnt = Math.floor(geom[i] / 8); i++;
          for (let k = 0; k < cnt && cmd !== 7; k++) { x += zz(geom[i++]); y += zz(geom[i++]);
            if (cmd === 1) { cur = [[x, y]]; lines.push(cur); } else if (cur) cur.push([x, y]); }
        }
        out.push({ props, lines, extent });
      }
    }
    return out;
  }

  const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service']);
  const WALK = new Set(['primary', 'secondary', 'tertiary', 'minor', 'service', 'path', 'track']);
  const lon2tile = (lo, z) => (lo + 180) / 360 * 2 ** z;
  const lat2tile = (la, z) => (1 - Math.log(Math.tan(la * D2R) + 1 / Math.cos(la * D2R)) / Math.PI) / 2 * 2 ** z;
  const tile2lon = (x, z) => x / 2 ** z * 360 - 180;
  const tile2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D2R;
  function tilesFor(s, w, n, e, z) {
    const out = [];
    for (let x = Math.floor(lon2tile(w, z)); x <= Math.floor(lon2tile(e, z)); x++)
      for (let y = Math.floor(lat2tile(n, z)); y <= Math.floor(lat2tile(s, z)); y++) out.push([z, x, y]);
    return out;
  }
  // tiles: [{z, x, y, buf}] -> road network inside the lon/lat box.
  // Vertices are matched on the shared global tile grid, so roads only join
  // where OpenStreetMap joins them (bridges over roads stay unconnected).
  function fromVectorTiles(tiles, s, w, n, e, mode) {
    const keep = mode === 'walk' ? WALK : DRIVE, id = new Map(), ll = [], E = [], seen = new Set();
    const node = (gx, gy, z, ext) => { const k = gx + ',' + gy; let i = id.get(k);
      if (i === undefined) { i = ll.length; id.set(k, i); ll.push([tile2lon(gx / ext, z), tile2lat(gy / ext, z)]); } return i; };
    for (const t of tiles) for (const f of decodeMVT(t.buf, 'transportation')) {
      const cls = f.props.class; if (!keep.has(cls)) continue;
      if (mode !== 'walk' && cls === 'service' && f.props.service && f.props.service !== 'alley') continue;
      const ext = f.extent;
      for (const line of f.lines) for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1], [bx, by] = line[i];
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        if (mx < 0 || my < 0 || mx >= ext || my >= ext) continue;          // owned by the neighbouring tile
        const lo = tile2lon(t.x + mx / ext, t.z), la = tile2lat(t.y + my / ext, t.z);
        if (lo < w || lo > e || la < s || la > n) continue;
        const gax = t.x * ext + ax, gay = t.y * ext + ay, gbx = t.x * ext + bx, gby = t.y * ext + by;
        const a = node(gax, gay, t.z, ext), c = node(gbx, gby, t.z, ext); if (a === c) continue;
        const k = a < c ? a + ',' + c : c + ',' + a; if (seen.has(k)) continue; seen.add(k); E.push([a, c]);
      }
    }
    return buildNetwork(ll, E);
  }

  function overpassQuery(s, w, n, e, mode) {
    const hw = mode === 'walk'
      ? 'footway|path|pedestrian|steps|living_street|residential|service|unclassified|tertiary|secondary|primary|cycleway'
      : 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|primary_link|secondary_link|tertiary_link|service';
    return `[out:json][timeout:25];way["highway"~"^(${hw})$"](${s},${w},${n},${e});(._;>;);out body;`;
  }

  /* ---------------------------------------------------------------- damage */
  function segDist(px, py, g) {
    const dx = g[2] - g[0], dy = g[3] - g[1], L = dx * dx + dy * dy;
    let t = L ? ((px - g[0]) * dx + (py - g[1]) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(g[0] + t * dx - px, g[1] + t * dy - py);
  }

  // Road segments between intersections (chains of degree-2 nodes); damage
  // takes out whole segments, so the demo destroys and toggles chains.
  function chains(net) {
    const deg = net.adj.map((a) => a.length), chainOf = new Int32Array(net.edges.length).fill(-1), list = [];
    for (let e0 = 0; e0 < net.edges.length; e0++) {
      if (chainOf[e0] >= 0) continue;
      const id = list.length, members = [e0]; chainOf[e0] = id;
      for (const start of [net.edges[e0].a, net.edges[e0].b]) {
        let node = start, from = e0;
        while (deg[node] === 2) {
          const nxt = net.adj[node].find(([, e]) => e !== from); if (!nxt || chainOf[nxt[1]] >= 0) break;
          chainOf[nxt[1]] = id; members.push(nxt[1]); from = nxt[1]; node = nxt[0];
        }
      }
      list.push(members);
    }
    return { chainOf, list };
  }

  function randomDestroy(net, pct, seed, ch) {
    ch = ch || chains(net);
    const r = rng(seed), idx = ch.list.map((_, i) => i), target = net.length * pct / 100, out = new Set();
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    let len = 0;
    for (const c of idx) { if (len >= target) break; for (const e of ch.list[c]) { out.add(e); len += net.edges[e].len; } }
    return out;
  }

  // Flood zones grow from random centres until they cover ~80% of the target
  // length; scattered debris blocks the rest.
  function floodDamage(net, pct, seed) {
    const r = rng(seed), [x0, y0, x1, y1] = net.bbox, Wd = x1 - x0, Hd = y1 - y0;
    const target = net.length * pct / 100, blocked = new Set(), floods = [];
    if (pct <= 0) return { blocked, floods };
    const mid = net.edges.map((e) => { const a = net.nodes[e.a], b = net.nodes[e.b]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
    const nz = Math.max(1, Math.round(1 + pct / 12));
    for (let i = 0; i < nz; i++) floods.push({ x: x0 + (0.15 + 0.7 * r()) * Wd, y: y0 + (0.15 + 0.7 * r()) * Hd, k: 0.6 + 0.8 * r(), r: 0 });
    let len = 0;
    for (let rad = 10; len < 0.8 * target && rad < 2 * Math.max(Wd, Hd); rad += 10) {
      for (const z of floods) z.r = rad * z.k;
      for (let i = 0; i < mid.length; i++) {
        if (blocked.has(i)) continue;
        if (floods.some((z) => Math.hypot(mid[i][0] - z.x, mid[i][1] - z.y) <= z.r)) { blocked.add(i); len += net.edges[i].len; }
      }
    }
    const idx = net.edges.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    for (const i of idx) { if (len >= target) break; if (!blocked.has(i)) { blocked.add(i); len += net.edges[i].len; } }
    return { blocked, floods: floods.map(({ x, y, r }) => ({ x, y, r })) };
  }

  return { D2R, rng, gauss, makeProj, buildNetwork, syntheticGrid, fromCompact, fromOverpass, overpassQuery, decodeMVT,
    tilesFor, fromVectorTiles, chains, randomDestroy, floodDamage, segDist };
})();
