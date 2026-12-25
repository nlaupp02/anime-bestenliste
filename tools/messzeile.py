# Messzeile (V597, seit V605 unten links) aus einem Bild lesen: 13 × 4 Kästchen, je 2 Punkte, in der Ecke unten links (spaltenweise). Aufruf: messzeile.py bild.png [Maßstab px je Punkt] [oben]
import sys, cv2, numpy as np
def decode(img, s=3.0, oben=False):
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    y0 = 0 if oben else g.shape[0] - int(round(8 * s))  # seit V605 unten links (oben zeichnet das iPhone unscharf)
    vals = [float(g[y0 + int(round(((i % 4) * 2 + 1) * s)) - 1:y0 + int(round(((i % 4) * 2 + 1) * s)) + 1, int(round((i // 4 * 2 + 1) * s)) - 1:int(round((i // 4 * 2 + 1) * s)) + 1].mean()) for i in range(51)]
    lo, hi = min(vals), max(vals)
    if hi - lo < 30: return None
    thr = (lo + hi) / 2; bits = [1 if v > thr else 0 for v in vals]
    v = [int("".join(map(str, bits[3 + k * 8:11 + k * 8])), 2) for k in range(6)]
    return {"art": bits[0] * 2 + bits[1], "marke": bits[2], "werte": v, "hell": round(hi), "dunkel": round(lo), "bits": "".join(map(str, bits))}
def text(d):
    a, b, c, r, e, f = d["werte"]
    if d["art"] == 0: return f"AUF: Pause endet {a*2} ms nach dem Tipp · Größe {'–' if b == 0 else '%+.1f ms' % (b/2-64)} · Pausen {c & 15}{' · erstes Mal' if c & 16 else ''}{' · späte Pause' if c & 32 else ''}{' · Start über die Größe' if c & 64 else ''} · {r*2} Zeilen · Pause {e*2} ms · Bildabstand {f/8:.1f} ms"
    return f"ZU ({['', 'Tipp daneben', '✓', 'App'][d['art']]}): Umrechnung ab {a/4:.2f} ms · Größe nach {b/2:.1f} ms · nächstes Bild nach {c/8:.1f} ms · {r*2} Zeilen · Umrechnung dauert {e/4:.2f} ms · Bildabstand {f/8:.1f} ms"
if __name__ == "__main__":
    im = cv2.imread(sys.argv[1]); s = float(sys.argv[2]) if len(sys.argv) > 2 else im.shape[1] / 393
    d = decode(im, s, len(sys.argv) > 3 and sys.argv[3] == "oben"); print(d); print(text(d) if d else "keine Messzeile")
