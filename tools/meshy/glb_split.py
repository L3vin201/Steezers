# Schreibt das Modell neu: eine Fläche (Primitive) pro Farbzone mit eigenem Material.
# Jedes Dreieck gehört genau zu einer Zone (keine gemischten Dreiecke → keine Zacken an den Grenzen).
# An den Grenzen werden Punkte verdoppelt; Normalen bleiben gleich (Schattierung läuft weich weiter).
import json, struct, copy, numpy as np

def tri_labels(I, slot, prio):
  """Zone je Dreieck: Mehrheit der drei Punkte, bei drei verschiedenen nach prio (früher = wichtiger)."""
  L = slot[I]
  out = np.empty(len(I), int)
  rank = {z: k for k, z in enumerate(prio)}
  for t, (a, b, c) in enumerate(L):
    if a == b or a == c: out[t] = a
    elif b == c: out[t] = b
    else: out[t] = min((a, b, c), key=lambda z: rank.get(z, 99))
  return out

def clean_islands(I, P, tl, passes=3):
  """Einzelne Dreiecke, deren Nachbarn (über Kanten) alle eine andere gleiche Zone haben, übernehmen diese."""
  key = {}; rep = np.zeros(len(P), int)
  for i, v in enumerate(map(tuple, np.round(P, 5))): rep[i] = key.setdefault(v, i)
  T = rep[I]; edges = {}
  for t, (a, b, c) in enumerate(T):
    for u, v in ((a, b), (b, c), (c, a)):
      edges.setdefault((min(u, v), max(u, v)), []).append(t)
  nb = [[] for _ in range(len(I))]
  for ts in edges.values():
    for t in ts:
      nb[t] += [s for s in ts if s != t]
  for _ in range(passes):
    ch = 0; new = tl.copy()
    for t in range(len(I)):
      ls = [tl[s] for s in nb[t]]
      if len(ls) >= 2 and all(l == ls[0] for l in ls) and ls[0] != tl[t]:
        new[t] = ls[0]; ch += 1
    tl = new
    if not ch: break
  return tl

def write_split(path, j, acc, tl, zones, attrs=None, I=None):
  """zones: Liste (zone, name, materialdict). tl: Zone je Dreieck."""
  j = copy.deepcopy(j)
  prim = j['meshes'][0]['primitives'][0]
  if attrs is None: attrs = {k: np.ascontiguousarray(acc(v)) for k, v in prim['attributes'].items()}
  attrs = {k: np.ascontiguousarray(v) for k, v in attrs.items()}
  if I is None: I = acc(prim['indices']).reshape(-1, 3)
  I = np.asarray(I, np.int64)
  ibm = np.ascontiguousarray(acc(j['skins'][0]['inverseBindMatrices']))
  bin_ = bytearray(); views = []; accs = []
  def put(arr, ctype, typ, target=None, minmax=False):
    while len(bin_) % 4: bin_.append(0)
    off = len(bin_); bin_.extend(arr.tobytes())
    bv = {'buffer': 0, 'byteOffset': off, 'byteLength': arr.nbytes}
    if target: bv['target'] = target
    views.append(bv)
    a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr), 'type': typ}
    if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1
  CT = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint8): 5121, np.dtype(np.uint32): 5125}
  TY = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}
  j['skins'][0]['inverseBindMatrices'] = put(ibm, 5126, 'MAT4')
  prims = []; mats = []
  for zone, name, mat in zones:
    T = I[tl == zone]
    if not len(T): continue
    used, inv = np.unique(T.ravel(), return_inverse=True)
    pa = {}
    for k, arr in attrs.items():
      sub = np.ascontiguousarray(arr[used])
      pa[k] = put(sub, CT[sub.dtype], TY[sub.shape[1]], 34962, minmax=(k == 'POSITION'))
    z = np.full((len(used), 1), zone, np.float32)
    pa['_SLOTID'] = put(z, 5126, 'SCALAR', 34962)
    idx = inv.astype(np.uint32 if len(used) > 65535 else np.uint16)
    ii = put(idx.reshape(-1, 1), CT[idx.dtype], 'SCALAR', 34963)
    mats.append(dict(mat, name=name))
    prims.append({'attributes': pa, 'indices': ii, 'material': len(mats) - 1})
  j['meshes'][0]['primitives'] = prims
  j['materials'] = mats
  j['accessors'] = accs; j['bufferViews'] = views
  while len(bin_) % 4: bin_.append(0)
  j['buffers'] = [{'byteLength': len(bin_)}]
  js = json.dumps(j, separators=(',', ':')).encode()
  while len(js) % 4: js += b' '
  out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_)
  open(path, 'wb').write(out)
