# Mesh-Attribute kompakter speichern (KHR_mesh_quantization, Three.js liest das direkt):
#   python3 tools/meshy/quantize.py in.glb out.glb
# TEXCOORD_0 → uint16 normiert, WEIGHTS_0 → uint8 normiert,
# Indizes → uint16 wenn möglich. Positionen bleiben float (genau).
import sys, os, json, struct
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import load
src, dst = sys.argv[1], sys.argv[2]
j, b, acc = load(src)
views = []      # (bytes, target, stride)
def add_view(data, target=None, stride=None):
  views.append((data, target, stride)); return len(views) - 1
new_acc = []
def add_acc(arr, ctype, typ, normalized=False, target=34962, minmax=False):
  n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[typ]
  data = arr
  stride = None
  if typ == 'VEC3' and arr.dtype.itemsize == 1:
    # 3 Bytes je Element auf 4 auffüllen (Ausrichtung)
    pad = np.zeros((arr.shape[0], 4), arr.dtype); pad[:, :3] = arr; data = pad; stride = 4
  if typ == 'VEC2' and arr.dtype.itemsize == 2: stride = None
  a = {'bufferView': add_view(np.ascontiguousarray(data).tobytes(), target, stride), 'componentType': ctype, 'count': int(arr.shape[0]), 'type': typ}
  if normalized: a['normalized'] = True
  if minmax:
    a['min'] = [float(x) for x in arr.min(0)]; a['max'] = [float(x) for x in arr.max(0)]
  new_acc.append(a); return len(new_acc) - 1
for m in j['meshes']:
  for p in m['primitives']:
    A = p['attributes']
    pos = acc(A['POSITION']).astype(np.float32)
    nrm = acc(A['NORMAL']).astype(np.float32)
    uv = acc(A['TEXCOORD_0']).astype(np.float32)
    jt = acc(A['JOINTS_0'])
    w = acc(A['WEIGHTS_0']).astype(np.float32)
    nn = np.clip(np.round(nrm * 127), -127, 127).astype(np.int8)
    uvq = np.clip(np.round(np.clip(uv, 0, 1) * 65535), 0, 65535).astype(np.uint16)
    # Gewichte: auf Summe 255 runden (Rest auf das grösste Gewicht)
    wq = np.round(w / np.maximum(w.sum(1, keepdims=True), 1e-9) * 255).astype(np.int32)
    wq[np.arange(len(wq)), wq.argmax(1)] += 255 - wq.sum(1)
    wq = np.clip(wq, 0, 255).astype(np.uint8)
    idx = acc(p['indices']).ravel()
    p['attributes'] = {
      'POSITION': add_acc(pos, 5126, 'VEC3', minmax=True),
      # Normalen genau lassen: das Spiel rechnet sie nach dem Weiten der Kleidung neu
      'NORMAL': add_acc(nrm, 5126, 'VEC3'),
      'TEXCOORD_0': add_acc(uvq, 5123, 'VEC2', normalized=True),
      'JOINTS_0': add_acc(jt.astype(np.uint8), 5121, 'VEC4'),
      'WEIGHTS_0': add_acc(wq, 5121, 'VEC4', normalized=True),
    }
    if idx.max() < 65535: p['indices'] = add_acc(idx.astype(np.uint16), 5123, 'SCALAR', target=34963)
    else: p['indices'] = add_acc(idx.astype(np.uint32), 5125, 'SCALAR', target=34963)
for s in j.get('skins', []):
  ib = acc(s['inverseBindMatrices']).astype(np.float32)
  new_acc.append({'bufferView': add_view(ib.tobytes()), 'componentType': 5126, 'count': int(ib.shape[0]), 'type': 'MAT4'})
  s['inverseBindMatrices'] = len(new_acc) - 1
for im in j['images']:
  bv = j['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
  im['bufferView'] = add_view(b[o:o + bv['byteLength']])
j['accessors'] = new_acc
used = set(j.get('extensionsUsed', [])) | {'KHR_mesh_quantization'}
j['extensionsUsed'] = sorted(used)
j['extensionsRequired'] = sorted(set(j.get('extensionsRequired', [])) | {'KHR_mesh_quantization'})
buf = bytearray(); bvs = []
for data, target, stride in views:
  while len(buf) % 4: buf.append(0)
  e = {'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(data)}
  if target: e['target'] = target
  if stride: e['byteStride'] = stride
  bvs.append(e); buf += data
while len(buf) % 4: buf.append(0)
j['bufferViews'] = bvs
j['buffers'] = [{'byteLength': len(buf)}]
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
o = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf))
o += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf)
open(dst, 'wb').write(o)
print('written', dst, len(o))
