# Farbzonen-Maske für ein bemaltes Meshy/Mixamo-Modell bauen.
#   python3 tools/meshy/build_mask.py <modell>.glb  (altes Modell "Alpine Sentinel"; neu: build_mask_rookie.py)
# Schreibt <modell>_mask.png (Rotkanal = Zone, siehe SLOTS in js/player.js)
# und gibt die Referenzhelligkeiten aus (→ SLOT_REF in js/player.js).
# Zone = Farbe des Texels + Körperteil (Knochen der Dreiecke im UV-Raum).
import sys, io, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, json
from PIL import Image, ImageFilter
from glb import load
GLB=sys.argv[1]
j,b,acc=load(GLB)
p=j['meshes'][0]['primitives'][0]; A=p['attributes']
uv=acc(A['TEXCOORD_0']); J=acc(A['JOINTS_0']); W=acc(A['WEIGHTS_0']); idx=acc(p['indices']).ravel()
pos=acc(A['POSITION'])
skin=j['skins'][0]
par={}
for i,n in enumerate(j['nodes']):
  for c in n.get('children',[]): par[c]=i
def region(ni):
  while True:
    nm=j['nodes'][ni]['name'].replace('mixamorig:','')
    for k,r in [('Hand','hand'),('ForeArm','arm'),('Arm','arm'),('Shoulder','torso'),('Spine','torso'),('Neck','neck'),('Head','head'),('headfront','head'),('UpLeg','leg'),('Leg','leg'),('Foot','foot'),('Toe','foot'),('Hips','hips')]:
      if k in nm: return r
    ni=par[ni]
REG=['torso','arm','hand','head','hips','leg','foot','neck']
jr=np.array([REG.index(region(n)) for n in skin['joints']])
vr=jr[J[np.arange(len(J)),W.argmax(1)]]
mat=j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']
bv=j['bufferViews'][j['images'][j['textures'][mat]['source']]['bufferView']]
img=np.asarray(Image.open(io.BytesIO(b[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']])).convert('RGB')).astype(np.float32)/255
S=img.shape[0]
reg=np.full((S,S),255,np.uint8)
zt=np.zeros((S,S),np.float32)   # mittlere Tiefe (z, vorne = +) je Texel
yt=np.zeros((S,S),np.float32)   # mittlere Höhe je Texel
for t in idx.reshape(-1,3):
  r=np.bincount(vr[t],minlength=len(REG)).argmax()
  if REG[r]=='head' and pos[t][:,1].mean()<1.475: r=REG.index('neck')   # Kragen unter dem Kinn
  P=uv[t]*[S,S]
  x0,y0=np.floor(P.min(0)).astype(int)-1; x1,y1=np.ceil(P.max(0)).astype(int)+1
  x0=max(x0,0);y0=max(y0,0);x1=min(x1,S);y1=min(y1,S)
  if x1<=x0 or y1<=y0: continue
  ys,xs=np.mgrid[y0:y1,x0:x1]; px=xs+0.5; py=ys+0.5
  (ax,ay),(bx,by),(cx,cy)=P
  den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
  if abs(den)<1e-9: continue
  l1=((by-cy)*(px-cx)+(cx-bx)*(py-cy))/den; l2=((cy-ay)*(px-cx)+(ax-cx)*(py-cy))/den; l3=1-l1-l2
  # etwas über den Rand hinaus (ca. 1.5 Texel), damit Filterränder stimmen
  e=-1.5/max(np.hypot(*(P.max(0)-P.min(0))),1)
  m=(l1>=e)&(l2>=e)&(l3>=e)
  reg[ys[m],xs[m]]=r
  zt[ys[m],xs[m]]=pos[t][:,2].mean()
  yt[ys[m],xs[m]]=pos[t][:,1].mean()
# Farbklassen: nächster Referenzwert (sRGB)
REF={'orange':(1.0,0.45,0.12),'dark':(0.08,0.08,0.08),'green':(0.12,0.22,0.17),'white':(0.95,0.95,0.95),'grey':(0.5,0.5,0.52),'skin':(0.95,0.7,0.58),'blue':(0.05,0.6,0.8),'blue2':(0.15,0.2,0.85),'brown':(0.45,0.32,0.2),'brown2':(0.3,0.2,0.12)}   # braun = Haare (bleiben)
names=list(REF); R=np.array([REF[k] for k in names])
d=((img[:,:,None,:]-R[None,None])**2).sum(-1)
cl=d.argmin(-1).astype(np.uint8)
# Modusfilter gegen JPEG-Rauschen an Kanten
cl=np.asarray(Image.fromarray(cl).filter(ImageFilter.ModeFilter(3)))
C=lambda n: cl==names.index(n)
SLOT={'keep':0,'jacket':1,'accent':2,'pants':3,'gloves':4,'helmet':5,'lens':6,'frame':7,'skin':8}
out=np.zeros((S,S),np.uint8)
R_=lambda *ns: np.isin(reg,[REG.index(n) for n in ns])
body=R_('torso','arm','hips','neck','leg')
out[C('orange')&(body|R_('hand'))]=1
# Braun am Körper = Jacke im Schatten (Braun am Kopf = Haare, bleibt)
out[(C('brown')|C('brown2'))&body]=1
# Dunkel an den Beinen = Hose im Schatten
out[C('dark')&R_('leg')]=3
# Kapuze hängt am Kopfknochen: Orange am Kopf hinten/seitlich = Jacke (vorne = Lippen, bleiben)
out[C('orange')&R_('head')&(zt<0.06)]=1
out[C('dark')&R_('torso','arm','hips','neck')]=2
out[C('green')&~R_('head')]=3
out[C('dark')&R_('hand')]=4
out[(C('white')|C('grey'))&R_('head')]=5
out[(C('blue')|C('blue2'))&R_('head')]=6
lens_y=yt[(C('blue')|C('blue2'))&R_('head')]
gy=float(np.percentile(lens_y,5))-0.012 if lens_y.size else 0
# Dunkel am Kopf ab Brillenhöhe = Rahmen/Band; darunter Augen, Brauen (bleiben)
out[C('dark')&R_('head')&(yt>=gy)]=7
out[C('skin')&R_('head','neck')]=8
# Referenzhelligkeit je Slot (linear)
lin=np.where(img<=0.04045,img/12.92,((img+0.055)/1.055)**2.4)
L=lin@np.array([0.2126,0.7152,0.0722])
ref=[0.0]+[float(np.median(L[out==k])) if (out==k).any() else 1.0 for k in range(1,9)]
print({k:(int((out==v).sum()),round(ref[v],4)) for k,v in SLOT.items()})
# Lücken (JPEG-Rauschen, Mischfarben an Kanten) am Körper: Nachbarzone übernehmen
body2=R_('torso','arm','hips','leg','hand','neck')
for it in range(12):
  hole=body2&(out==0)
  if not hole.any(): break
  for dy,dx in ((0,1),(0,-1),(1,0),(-1,0),(1,1),(-1,-1),(1,-1),(-1,1)):
    so=np.roll(out,(dy,dx),(0,1)); sr=np.roll(reg,(dy,dx),(0,1))
    take=hole&(out==0)&(so>0)&(sr==reg)
    out[take]=so[take]
# Maske über die Inselränder hinaus ausdehnen (Textur blutet dort aus):
# sonst schimmert an UV-Nähten die Originalfarbe als Pünktchen durch
for it in range(4):
  empty=(reg==255)&(out==0)
  for dy,dx in ((0,1),(0,-1),(1,0),(-1,0)):
    so=np.roll(out,(dy,dx),(0,1))
    take=empty&(out==0)&(so>0)
    out[take]=so[take]
print('rest holes',int((body2&(out==0)).sum()))
Image.fromarray(out).save(GLB.replace('.glb','_mask.png'),optimize=True)
print('SLOT_REF =', [round(x,4) for x in ref])
