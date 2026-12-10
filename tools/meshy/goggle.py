# Brille sauber: das Modell hat Glas + Rahmen als eine grobe Fläche (grosse Dreiecke → Zacken).
# Darum die Dreiecke rund um die Brille fein unterteilen und Glas/Rahmen nach einer glatten
# Umrisslinie (von vorne gesehen, x/y in Metern) neu zuteilen: innen Glas, Rand 8 mm Rahmen.
import numpy as np

# Umriss der Brille (von vorne), abgelesen am Modell: Pixel (S=3000, x0=-0.16, y0=1.86)
_PX = [(230,272),(300,262),(480,258),(650,258),(800,262),(845,275),(852,320),(850,380),(843,420),
       (800,452),(740,480),(700,497),(640,482),(590,440),(560,415),(530,408),(500,420),(470,460),
       (430,515),(380,508),(300,485),(255,455),(235,435),(226,380),(226,320)]
OUTLINE = np.array([(-0.16 + c / 3000.0, 1.86 - r / 3000.0) for c, r in _PX])
FRAME = 0.006
NY = 0.5

def _inside(pts, poly):
  x, y = pts[:, 0], pts[:, 1]; ins = np.zeros(len(pts), bool)
  for i in range(len(poly)):
    x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % len(poly)]
    c = ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1)
    ins ^= c
  return ins

def _dist(pts, poly):
  d = np.full(len(pts), np.inf)
  for i in range(len(poly)):
    a = poly[i]; b = poly[(i + 1) % len(poly)]; ab = b - a
    t = np.clip(((pts - a) @ ab) / (ab @ ab), 0, 1)
    d = np.minimum(d, np.linalg.norm(pts - (a + t[:, None] * ab), axis=1))
  return d

def refine(attrs, I, tl, sel, levels=3):
  """Dreiecke sel (bool je Dreieck) levels-mal in 4 teilen. attrs: dict name->array (Punkte).
  Gleitkomma-Attribute werden gemittelt, Knochen/Gewichte vom ersten Endpunkt übernommen."""
  A = {k: [v] for k, v in attrs.items()}; n = len(next(iter(attrs.values())))
  keepI = I[~sel]; keepL = tl[~sel]; work = I[sel]; workL = tl[sel]
  cache = {}
  def mid(a, b):
    nonlocal n
    k = (min(a, b), max(a, b))
    if k in cache: return cache[k]
    for name, lst in A.items():
      va = _get(lst, a); vb = _get(lst, b)
      lst.append(((va.astype(float) + vb.astype(float)) / 2).astype(va.dtype)[None] if name in ('POSITION', 'NORMAL', 'TEXCOORD_0') else va[None])
    cache[k] = n; n += 1; return cache[k]
  for _ in range(levels):
    nw = []; nl = []
    for (a, b, c), L in zip(work, workL):
      ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
      nw += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]; nl += [L] * 4
    work = np.array(nw); workL = np.array(nl)
  out = {}
  for name, lst in A.items():
    arr = np.concatenate([lst[0]] + [x for x in lst[1:]], 0) if len(lst) > 1 else lst[0]
    out[name] = arr
  if 'NORMAL' in out:
    nn = out['NORMAL'].astype(float); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12; out['NORMAL'] = nn.astype(np.float32)
  return out, np.concatenate([keepI, work]), np.concatenate([keepL, workL]), len(keepI)

def _get(lst, i):
  n0 = len(lst[0])
  return lst[0][i] if i < n0 else lst[1 + (i - n0)][0]

def classify(P, I, tl, start):
  """Feine Dreiecke ab start neu zuteilen: 6 Glas, 7 Rahmen; was vorher Brille war und jetzt
  ausserhalb liegt: oben Helm (5), unten Sturmhaube (11)."""
  c = P[I[start:]].mean(1); xy = c[:, :2]
  ins = _inside(xy, OUTLINE); d = _dist(xy, OUTLINE)
  L = tl[start:].copy()
  front = c[:, 2] > 0.03
  # Flächen-Normale je Dreieck: das Glas schaut nach vorne, Lippe/Kante der Brille steht schräg
  T = P[I[start:]]; n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
  steep = np.abs(n[:, 1]) > NY   # Lippe oben/unten (nicht die Rundung an den Seiten)
  L[ins & front & (d >= FRAME) & ~steep] = 6
  L[ins & front & ((d < FRAME) | steep)] = 7
  out = ~ins & np.isin(L, (6, 7))
  L[out & (c[:, 1] >= 1.745)] = 5
  L[out & (c[:, 1] < 1.745)] = 11
  tl = tl.copy(); tl[start:] = L
  return tl
