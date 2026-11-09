# Meshy-GLB fürs Spiel verkleinern:
#   python3 tools/meshy/repack.py in.glb out.glb
# - Animationen raus (das Spiel bewegt die Knochen selbst)
# - Farbtextur als JPEG 1024, Normal-Map als PNG 1024
# - Metall/Rauheit-Textur raus (feste Werte: kein Metall, Rauheit 0.8)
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
pbr['metallicFactor'] = 0.0
pbr['roughnessFactor'] = 0.8
col_tex = pbr['baseColorTexture']['index']
# Texturen neu nummerieren (Normal-Map ist optional: manche Meshy-Modelle haben keine)
old_tex = j['textures']
if 'normalTexture' in mat:
  nrm_tex = mat['normalTexture']['index']
  j['textures'] = [old_tex[nrm_tex], old_tex[col_tex]]
  mat['normalTexture']['index'] = 0
  pbr['baseColorTexture']['index'] = 1
  KINDS = ['normal', 'color']
else:
  j['textures'] = [old_tex[col_tex]]
  pbr['baseColorTexture']['index'] = 0
  KINDS = ['color']
img_new = {}
def img_bytes(ii, kind):
  im = j['images'][ii]; bv = j['bufferViews'][im['bufferView']]; o = bv.get('byteOffset', 0)
  I = Image.open(io.BytesIO(b[o:o + bv['byteLength']])).convert('RGB').resize((1024, 1024), Image.LANCZOS)
  out = io.BytesIO()
  if kind == 'jpg': I.save(out, 'JPEG', quality=90, optimize=True); return out.getvalue(), 'image/jpeg'
  I.save(out, 'PNG', optimize=True); return out.getvalue(), 'image/png'
blobs = []   # (bytes) neue BufferViews
views = []
def add_view(data, target=None, stride=None):
  views.append({'data': data, 'target': target, 'stride': stride}); return len(views) - 1
# Accessor-Views übernehmen (nur benutzte)
vmap = {}
for a in j['accessors']:
  vi = a['bufferView']
  if vi not in vmap:
    bv = j['bufferViews'][vi]; o = bv.get('byteOffset', 0)
    vmap[vi] = add_view(b[o:o + bv['byteLength']], bv.get('target'), bv.get('byteStride'))
  a['bufferView'] = vmap[vi]
images = []
for k, t in enumerate(j['textures']):
  data, mime = img_bytes(t['source'], 'png' if KINDS[k] == 'normal' else 'jpg')
  images.append({'name': KINDS[k], 'mimeType': mime, 'bufferView': add_view(data)})
  t['source'] = k
j['images'] = images
# Puffer zusammensetzen (4-Byte-Ausrichtung)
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
out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf))
out += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf)
open(dst, 'wb').write(out)
print('written', dst, len(out))
