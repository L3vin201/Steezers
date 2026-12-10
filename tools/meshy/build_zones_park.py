# Farbzonen für den Park-Fahrer (Modell des Besitzers aus Meshy, Dez 2026, ohne Textur).
# Aufruf: python3 tools/meshy/build_zones_park.py tools/meshy <quelle.glb> game/assets/models/rider_park.glb
# Zonen wie SLOTS in player.js: 1 Jacke, 3 Hose, 4 Handschuhe, 5 Helm, 6 Glas, 7 Brillenrahmen,
# 10 Schuhe, 11 Gesicht (Sturmhaube). Grenzen: Knochen-Gewichte + Höhe, an Helm/Brille/Gesicht,
# Jackensaum und Hosensaum per Region-Wachstum entlang der Falten (seg.py).
import sys; sys.path.insert(0,sys.argv[1])
from glb_io import load, save
import numpy as np
j,b,acc=load(sys.argv[2])
p=j['meshes'][0]['primitives'][0]; A=p['attributes']
P=acc(A['POSITION']).astype(float); N=acc(A['NORMAL']).astype(float)
J=np.concatenate([acc(A['JOINTS_0']),acc(A['JOINTS_1'])],1); W=np.concatenate([acc(A['WEIGHTS_0']),acc(A['WEIGHTS_1'])],1)
names=[j['nodes'][k]['name'] for k in j['skins'][0]['joints']]
def wsum(pred):
  m=np.array([pred(n) for n in names]); return (W*m[J]).sum(1)
x,y,z=P.T
hand=wsum(lambda n:'Hand' in n)
foot=wsum(lambda n:'Foot' in n or 'Toe' in n)
head=wsum(lambda n:n=='Head')
slot=np.full(len(P),1)            # Jacke
HEM=0.848
rad=np.hypot(x-0.005,z-0.01)
slot[y<HEM]=3                     # Hose
slot[(y>=0.80)&(y<HEM)&(N[:,1]<-0.35)]=1   # Saum-Unterkante der Jacke
slot[(foot>0.5)&(y<0.16)]=10      # Schuhe
slot[hand>0.5]=4                  # Handschuhe
hd=(head>0.5)&(y>1.5)
slot[hd]=5                        # Helm
hr=np.hypot(x-0.008,z+0.0)
slot[hd&(y<1.72)]=1               # Kapuze/Kragen = Jacke
slot[hd&(y<1.70)&(hr<0.13)&(z>-0.07)]=11   # Gesicht (vorläufig)
slot[hd&(y>=1.66)]=5
from seg import segment
I=acc(p['indices']).reshape(-1,3)
kopf=hd|((head>0.3)&(y>1.45))
seeds=[(5,(0.008,1.90,-0.02)),(5,(0.12,1.80,-0.05)),(5,(-0.12,1.80,-0.05)),(5,(0.0,1.75,-0.12)),
       (6,(0.008,1.745,0.19)),(6,(0.07,1.745,0.17)),(6,(-0.06,1.745,0.17)),
       (7,(0.008,1.792,0.18)),(7,(0.11,1.74,0.11)),(7,(-0.10,1.74,0.11)),
       (11,(0.008,1.60,0.10)),(11,(0.06,1.62,0.07)),(11,(-0.05,1.62,0.07)),
       (1,(0.0,1.62,-0.21)),(1,(0.17,1.6,-0.05)),(1,(-0.17,1.6,-0.05)),(1,(0.0,1.70,-0.17)),(1,(0.12,1.52,0.06)),(1,(-0.12,1.52,0.06)),(1,(0.0,1.48,0.10))]
lab=segment(P,N,I,np.where(kopf)[0],seeds,k=40)
slot[kopf]=np.where(lab[kopf]<0,5,lab[kopf])
hr2=np.hypot(x-0.008,z+0.02)
slot[kopf&(slot==5)&(y<1.675)]=2                      # Kapuzen-Innenseite unter dem Helm (Futter, schwarz)
slot[kopf&(slot==11)&((abs(x-0.008)>0.112)|(z<-0.01))]=2       # Kapuzenfutter / Kragen innen (schwarz)
slot[(slot==11)&(y<1.565)]=1
# Saum Jacke/Hose und Hosensaum/Schuh: entlang der Falten trennen
def ring(L,yy,cx,r,n=10,zc=0.0):
  return [(L,(cx+r*np.sin(a),yy,zc+r*np.cos(a))) for a in np.linspace(0,2*np.pi,n,endpoint=False)]
mH=np.where((y>0.68)&(y<1.0)&(abs(x)<0.34)&((slot==1)|(slot==3)))[0]
sd=ring(1,0.97,0.0,0.24,16)+ring(3,0.70,0.12,0.15,8)+ring(3,0.70,-0.12,0.15,8)
lab=segment(P,N,I,mH,sd,k=40); m=lab[mH]>=0; slot[mH[m]]=lab[mH[m]]
mF=np.where((y<0.32)&((slot==3)|(slot==10)))[0]
sd=[]
for sx in (1,-1):
  sd+=ring(3,0.30,sx*0.15,0.15,10)
  sd+=[(10,(sx*0.165,0.02,0.20)),(10,(sx*0.165,0.03,-0.15)),(10,(sx*0.23,0.03,0.0)),(10,(sx*0.10,0.03,0.0)),(10,(sx*0.165,0.06,0.17))]
lab=segment(P,N,I,mF,sd,k=40); m=lab[mF]>=0; slot[mF[m]]=lab[mF[m]]
out=sys.argv[3] if len(sys.argv)>3 else 'zones.glb'
from collections import Counter; print('Punkte',Counter(slot.tolist()))
# Je Dreieck eine Zone, Inseln weg, dann eine Fläche pro Zone mit eigenem (mattem) Material
from glb_split import tri_labels, clean_islands, write_split
tl=tri_labels(I,slot,[6,7,11,5,4,10,2,3,1])
tl=clean_islands(I,P,tl)
# Brille: fein unterteilen und Glas/Rahmen nach glatter Umrisslinie
from goggle import refine, classify
prim=j['meshes'][0]['primitives'][0]
attrs={k:np.ascontiguousarray(acc(v)) for k,v in prim['attributes'].items()}
c=P[I].mean(1)
sel=(c[:,0]>-0.12)&(c[:,0]<0.16)&(c[:,1]>1.66)&(c[:,1]<1.81)&(c[:,2]>0.0)
attrs,I2,tl,start=refine(attrs,I,tl,sel,3)
tl=classify(attrs['POSITION'].astype(float),I2,tl,start)
# Helm reicht vorne nicht unter die Brille (links war ein weisser Zipfel auf der Wange)
cc=attrs['POSITION'].astype(float)[I2].mean(1)
tl[(tl==5)&(cc[:,1]<1.70)&(cc[:,2]>0.02)&(abs(cc[:,0]-0.015)<0.13)]=11
print('Dreiecke nach Brille',Counter(tl.tolist()))
from trim import add_trim
attrs,I2,tl=add_trim(attrs,I2,tl)
print('Dreiecke',Counter(tl.tolist()))
def M(c,r,m=0.0): return {'pbrMetallicRoughness':{'baseColorFactor':list(c)+[1],'metallicFactor':m,'roughnessFactor':r},'doubleSided':True}
ZONES=[(1,'jacket',M((0.42,0.43,0.44),0.9)),(2,'trim',M((0.02,0.02,0.022),0.8)),(3,'pants',M((0.022,0.023,0.026),0.9)),
       (4,'gloves',M((0.02,0.02,0.022),0.85)),(5,'helmet',M((0.025,0.025,0.028),0.7)),
       (6,'lens',M((0.85,0.16,0.03),0.15,0.5)),(7,'goggle_frame',M((0.02,0.02,0.022),0.6)),
       (10,'boots',M((0.02,0.02,0.022),0.45)),(11,'balaclava',M((0.02,0.02,0.022),0.95))]
write_split(out,j,acc,tl,ZONES,attrs=attrs,I=I2)
