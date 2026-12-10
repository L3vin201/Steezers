import numpy as np, heapq
def segment(P,N,I,mask,seeds,k=40.0):
  """Multi-Seed-Dijkstra über die Netz-Kanten (Punkte nach Lage zusammengelegt).
  Kosten = Länge * (1 + k*(1-dot)^2): Falten/Kanten sind teuer -> Grenzen liegen dort.
  seeds: Liste (label, punkt). Gibt label pro Vertex zurück (-1 = ausserhalb mask)."""
  key={}; rep=np.zeros(len(P),int)
  for i,v in enumerate(map(tuple,np.round(P,5))): rep[i]=key.setdefault(v,i)
  # Normale je Gruppe gemittelt
  Ng=np.zeros_like(N); np.add.at(Ng,rep,N); Ng/=np.linalg.norm(Ng,axis=1,keepdims=True)+1e-9
  adj={}
  T=rep[I]
  for a,b,c in T:
    for u,v in ((a,b),(b,c),(c,a)):
      if u==v: continue
      adj.setdefault(u,set()).add(v); adj.setdefault(v,set()).add(u)
  inmask=np.zeros(len(P),bool); inmask[rep[mask]]=True
  lab=np.full(len(P),-1); dist=np.full(len(P),np.inf); h=[]
  cand=np.unique(rep[mask])
  for L,pt in seeds:
    i=cand[np.argmin(np.linalg.norm(P[cand]-pt,axis=1))]
    dist[i]=0; lab[i]=L; heapq.heappush(h,(0.0,i))
  while h:
    d,u=heapq.heappop(h)
    if d>dist[u]: continue
    for v in adj.get(u,()):
      if not inmask[v]: continue
      dt=float(np.dot(Ng[u],Ng[v])); c=np.linalg.norm(P[u]-P[v])*(1+k*(1-dt)**2*100)
      if d+c<dist[v]: dist[v]=d+c; lab[v]=lab[u]; heapq.heappush(h,(d+c,v))
  return lab[rep]
