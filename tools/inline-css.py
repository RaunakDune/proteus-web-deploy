#!/usr/bin/env python3
"""Copy css/site.css into the <style> element of both pages.

Inline styles save a round trip before the first paint, and one source file keeps
the pages the same. Run this after editing css/site.css. With --check it changes
nothing and fails if a page is out of date.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGES = {"index.html": "fonts/", "deimosbc/index.html": "../fonts/"}
STYLE = re.compile(r'(<style data-source="css/site.css">\n).*?(</style>)', re.S)

css = (ROOT / "css/site.css").read_text()
stale = []
for page, fonts in PAGES.items():
    path = ROOT / page
    old = path.read_text()
    new, found = STYLE.subn(lambda m: m[1] + css.replace("../fonts/", fonts) + m[2], old)
    if found != 1:
        sys.exit(f"{page}: expected one <style data-source=\"css/site.css\"> element, found {found}")
    if new != old:
        stale.append(page)
        if "--check" not in sys.argv:
            path.write_text(new)
print("out of date: " + ", ".join(stale) if stale and "--check" in sys.argv else f"updated: {', '.join(stale) or 'nothing'}")
sys.exit(bool(stale) and "--check" in sys.argv)
