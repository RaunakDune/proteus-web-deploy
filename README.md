# crowdsensinglab.org

Website of the Crowdsensing Lab (Raunak Sarbajna, University of Houston). It has two pages:

- **Proteus** at `/`: a system for combining paths collected using crowdsensing
  ([GeoInformatica 30:7, 2026](https://link.springer.com/article/10.1007/s10707-026-00567-1)).
- **DEIMOSBC** at `/deimosbc/`: a blockchain-based system for crowdsensing after natural disasters
  ([BRAINS 2021](https://ieeexplore.ieee.org/document/9569794)).

The site is static and is served by GitHub Pages at https://crowdsensinglab.org.

| File | Purpose |
|---|---|
| `index.html`, `deimosbc/index.html` | The two pages: all text, tables and research directions |
| `css/site.css` | Styles for both pages. `tools/inline-css.py` copies them into each page |
| `js/network.js` | Street networks: synthetic grid, UH campus, OpenStreetMap, and damage patterns |
| `js/site.js` | Page code for both demos: map, area picker, sliders, copy buttons, worker requests |
| `js/app.js` | Proteus demo |
| `js/proteus-engine.js` | Browser port of Proteus: volunteer simulation, verification (Algorithm 2), intersections (Algorithms 3 and 4), map combination (Algorithms 5 and 6) |
| `js/proteus-worker.js` | Runs the Proteus engine in a Web Worker so that the page stays responsive |
| `js/uh-campus.json` | UH campus footpaths from [ProteusData](https://github.com/UH-DAIS/ProteusData), downloaded only when a visitor picks that area |
| `deimosbc/js/app.js` | DEIMOSBC demo |
| `deimosbc/js/deimosbc-engine.js` | Browser port of DEIMOSBC: volunteers, Trace Management System, smart contract, consensus |
| `deimosbc/js/deimosbc-worker.js` | Runs the DEIMOSBC engine in a Web Worker |
| `deimosbc/js/ledger.js` | SHA-256, block hashes and the chain check |
| `fonts/` | Archivo, Source Serif 4 and IBM Plex Mono (SIL Open Font License, see `fonts/LICENSE.txt`) |
| `og/` | Preview images for links shared on social media |
| `CNAME` | Custom domain for GitHub Pages |

The Python implementations are in
[RaunakDune/proteus-implementation](https://github.com/RaunakDune/proteus-implementation) and
[RaunakDune/deimosbc-implementation](https://github.com/RaunakDune/deimosbc-implementation).

## Local preview

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

## Updating

**Styles.** Edit `css/site.css`, then run `python3 tools/inline-css.py`. The styles are inlined
because this saves a round trip before the first paint.

**Scripts and data.** GitHub Pages lets browsers cache files for 10 minutes. After you change a
script or `js/uh-campus.json`, change the `?v=` tag everywhere, so that visitors do not get a mix
of old and new files:

```bash
grep -rl 'v=2026-12-31' --include='*.html' --include='*.js' . | xargs sed -i 's/v=2026-12-31/v=NEW-DATE/g'
```

**Results.** The DEIMOSBC tables come from `docs/RESEARCH_NOTES.md` in deimosbc-implementation.
If you run those experiments again, update both.

**Outside services.** Both pages set a Content Security Policy in a `<meta>` tag. It allows
scripts, fonts and workers from this site only, OpenStreetMap map tiles, and network requests to
OpenFreeMap and the two Overpass servers. If a demo needs another outside service, add its host to
that tag on the page, or the browser will block it.
