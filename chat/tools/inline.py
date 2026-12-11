#!/usr/bin/env python3
# Setzt chat/client/e2e.js und chat/client/net.js in src/index.html ein (zwischen den Marken), damit die App eine einzige Datei bleibt.
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
html = root / "src" / "index.html"
s = html.read_text()
for name in ("e2e", "net"):
    src = (root / "chat" / "client" / (name + ".js")).read_text().rstrip("\n")
    if name == "e2e": src = src.replace('\nif (typeof module !== "undefined") module.exports = E2E;', "").replace("const E2E = (", "var E2E = (", 1)
    a, b = "// <chat-%s>" % name, "// </chat-%s>" % name
    i, j = s.find(a), s.find(b)
    if i < 0 or j < 0: sys.exit("Marke fehlt: " + name)
    s = s[:i] + a + " (aus chat/client/%s.js – dort ändern, dann chat/tools/inline.py)\n" % name + src + "\n" + s[j:]
html.write_text(s)
print("eingesetzt")
