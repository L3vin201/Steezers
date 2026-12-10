import json,struct,numpy as np
CT={5126:np.float32,5123:np.uint16,5121:np.uint8,5125:np.uint32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def load(path):
  d=open(path,'rb').read(); l=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+l])
  bl=struct.unpack('<I',d[20+l:24+l])[0]; bin_=d[28+l:28+l+bl]
  def acc(i):
    a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]; off=bv.get('byteOffset',0)+a.get('byteOffset',0)
    n=NC[a['type']]; dt=CT[a['componentType']]
    arr=np.frombuffer(bin_,dtype=dt,count=a['count']*n,offset=off).reshape(a['count'],n)
    return arr
  return j,bin_,acc

def save(path,j,bin_,extra):
  """extra: list of (attrName, np.array float32 Nx k) -> neue Attribute am ersten Primitive"""
  import copy
  j=copy.deepcopy(j); bin_=bytearray(bin_)
  p=j['meshes'][0]['primitives'][0]
  for name,arr in extra:
    arr=np.ascontiguousarray(arr.astype(np.float32))
    while len(bin_)%4: bin_.append(0)
    off=len(bin_); bin_+=arr.tobytes()
    j['bufferViews'].append({'buffer':0,'byteOffset':off,'byteLength':arr.nbytes})
    k=arr.shape[1] if arr.ndim>1 else 1
    j['accessors'].append({'bufferView':len(j['bufferViews'])-1,'componentType':5126,'count':len(arr),'type':{1:'SCALAR',3:'VEC3',4:'VEC4'}[k]})
    p['attributes'][name]=len(j['accessors'])-1
  while len(bin_)%4: bin_.append(0)
  j['buffers'][0]['byteLength']=len(bin_)
  js=json.dumps(j,separators=(',',':')).encode()
  while len(js)%4: js+=b' '
  out=struct.pack('<III',0x46546C67,2,12+8+len(js)+8+len(bin_))+struct.pack('<II',len(js),0x4E4F534A)+js+struct.pack('<II',len(bin_),0x004E4942)+bytes(bin_)
  open(path,'wb').write(out)
