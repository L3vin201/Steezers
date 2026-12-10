# Schwarze Details der Jacke (Vorlage-Bild des Besitzers): Reissverschluss vorne, Brusttaschen-
# und Handtaschen-Zipper. Als Linien (von vorne, x/y in Metern) ins fein unterteilte Netz gelegt.
import numpy as np
from goggle import refine

# (Punkte der Linie, halbe Breite)
STRIPS = [
  ([(0.0125, 1.70), (0.0135, 1.30), (0.017, 0.84)], 0.0045),   # Reissverschluss Mitte
  ([(0.0636, 1.415), (0.0636, 1.232)], 0.004),                  # Brusttasche
  ([(0.150, 1.186), (0.197, 1.054)], 0.0035),                   # Handtasche rechts (Bild)
  ([(-0.122, 1.186), (-0.169, 1.054)], 0.0035),                 # Handtasche links
]

def _segdist(xy, pts):
  d = np.full(len(xy), np.inf)
  for a, b in zip(pts[:-1], pts[1:]):
    a = np.array(a); b = np.array(b); ab = b - a
    t = np.clip(((xy - a) @ ab) / (ab @ ab), 0, 1)
    d = np.minimum(d, np.linalg.norm(xy - (a + t[:, None] * ab), axis=1))
  return d

def add_trim(attrs, I, tl, jacket=1, trim=2, levels=3):
  P = attrs['POSITION'].astype(float); c = P[I].mean(1)
  n = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
  front = (c[:, 2] > 0.05) & (n[:, 2] > 0.2) & (tl == jacket)
  near = np.zeros(len(I), bool)
  for pts, w in STRIPS: near |= _segdist(c[:, :2], pts) < w + 0.03
  attrs, I, tl, start = refine(attrs, I, tl, near & front, levels)
  P = attrs['POSITION'].astype(float); c = P[I[start:]].mean(1)
  L = tl[start:].copy()
  for pts, w in STRIPS: L[(L == jacket) & (_segdist(c[:, :2], pts) < w)] = trim
  tl = tl.copy(); tl[start:] = L
  return attrs, I, tl
