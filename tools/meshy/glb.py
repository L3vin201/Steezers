import json,struct,numpy as np
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def load(path):
  d=open(path,'rb').read()
  l=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+l]); off=20+l
  bl=struct.unpack('<I',d[off:off+4])[0]; b=d[off+8:off+8+bl]
  def acc(i):
    a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]
    n=NC[a['type']]; dt=CT[a['componentType']]
    o=bv.get('byteOffset',0)+a.get('byteOffset',0)
    st=bv.get('byteStride',0); isz=np.dtype(dt).itemsize*n
    if st and st!=isz:
      raw=np.frombuffer(b,np.uint8,a['count']*st,o).reshape(-1,st)[:,:isz].copy()
      arr=raw.view(dt).reshape(-1,n)
    else: arr=np.frombuffer(b,dt,a['count']*n,o).reshape(-1,n)
    if a.get('normalized'): arr=arr.astype(np.float32)/np.iinfo(dt).max
    return arr
  return j,b,acc

def save_with_image(j, b, img_index, data, dst, mime='image/jpeg'):
  """GLB neu schreiben, ein Bild (images[img_index]) durch data ersetzt."""
  import struct as _s
  bvi = j['images'][img_index]['bufferView']
  views = []
  for i, v in enumerate(j['bufferViews']):
    vo = v.get('byteOffset', 0)
    views.append(data if i == bvi else b[vo:vo + v['byteLength']])
  j['images'][img_index]['mimeType'] = mime
  blob = b''
  for i, v in enumerate(j['bufferViews']):
    while len(blob) % 4: blob += b'\0'
    v['byteOffset'] = len(blob); v['byteLength'] = len(views[i]); blob += views[i]
  while len(blob) % 4: blob += b'\0'
  j['buffers'] = [{'byteLength': len(blob)}]
  js = json.dumps(j, separators=(',', ':')).encode()
  while len(js) % 4: js += b' '
  with open(dst, 'wb') as f:
    f.write(_s.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
    f.write(_s.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(_s.pack('<II', len(blob), 0x004E4942)); f.write(blob)
