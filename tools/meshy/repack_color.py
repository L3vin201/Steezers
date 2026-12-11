# Meshy-GLB (nur Farbtextur, ohne Normal-Map) fürs Spiel verkleinern:
#   python3 tools/meshy/repack_color.py in.glb out.glb
# - Animationen und alle nur dafür benutzten Daten raus (das Spiel bewegt die Knochen selbst)
# - nur die Farbtextur, als JPEG 1024; Metall/Rauheit fest (kein Metall, Rauheit 0.8)
import sys, os, io, json, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image
from glb import load
src, dst = sys.argv[1], sys.argv[2]
j, b, acc = load(src)
j.pop('animations', None)
mat = j['materials'][0]
pbr = mat['pbrMetallicRoughness']
pbr.pop('metallicRoughnessTexture', None)
mat.pop('normalTexture', None)
pbr['metallicFactor'] = 0.0
pbr['roughnessFactor'] = 0.8
col_src = j['textures'][pbr['baseColorTexture']['index']]['source']
# benutzte Accessoren: Mesh-Attribute, Indizes, Skin-Matrizen
used = []
for m in j['meshes']:
  for p in m['primitives']:
    used += list(p['attributes'].values())
    if 'indices' in p: used.append(p['indices'])
for s in j.get('skins', []):
  if 'inverseBindMatrices' in s: used.append(s['inverseBindMatrices'])
used = sorted(set(used))
amap = {o: n for n, o in enumerate(used)}
views = []
def add_view(data, target=None, stride=None):
  views.append({'data': data, 'target': target, 'stride': stride}); return len(views) - 1
vmap = {}
accs = []
for o in used:
  a = dict(j['accessors'][o]); vi = a['bufferView']
  if vi not in vmap:
    bv = j['bufferViews'][vi]; off = bv.get('byteOffset', 0)
    vmap[vi] = add_view(b[off:off + bv['byteLength']], bv.get('target'), bv.get('byteStride'))
  a['bufferView'] = vmap[vi]; accs.append(a)
j['accessors'] = accs
for m in j['meshes']:
  for p in m['primitives']:
    p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
    if 'indices' in p: p['indices'] = amap[p['indices']]
for s in j.get('skins', []):
  if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = amap[s['inverseBindMatrices']]
im = j['images'][col_src]; bv = j['bufferViews'][im['bufferView']]; off = bv.get('byteOffset', 0)
I = Image.open(io.BytesIO(b[off:off + bv['byteLength']])).convert('RGB').resize((1024, 1024), Image.LANCZOS)
out = io.BytesIO(); I.save(out, 'JPEG', quality=90, optimize=True)
j['images'] = [{'name': 'color', 'mimeType': 'image/jpeg', 'bufferView': add_view(out.getvalue())}]
j['textures'] = [{'sampler': 0, 'source': 0}]
pbr['baseColorTexture'] = {'index': 0}
buf = bytearray(); bvs = []
for v in views:
  while len(buf) % 4: buf.append(0)
  e = {'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(v['data'])}
  if v['target']: e['target'] = v['target']
  if v['stride']: e['byteStride'] = v['stride']
  bvs.append(e); buf += v['data']
while len(buf) % 4: buf.append(0)
j['bufferViews'] = bvs
j['buffers'] = [{'byteLength': len(buf)}]
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
o = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf))
o += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf)
open(dst, 'wb').write(o)
print('written', dst, len(o))
