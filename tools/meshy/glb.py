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
