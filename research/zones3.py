import sys,json,numpy as np
SYM=sys.argv[1]
src=open('zones.py').read().split("print('days'")[0]
if SYM=='XAG':
    src=src.replace("A=np.array(json.load(open('XAU.json'))['5m'],dtype=float); T,O,H,L,C,V=A.T",
     "A=np.array([r for r in json.load(open('XAG.json'))['5m'] if r[4]],dtype=float); T,O,H,L,C,V=A.T; K=3600/np.median(C); O,H,L,C=O*K,H*K,L*K,C*K")
exec(src)
exec(open('zones2.py').read().split('\n',1)[1].split("VPL=['POH'")[0])
VPL=['POH','POL','POC','VAH','VAL']
exec("def trendok"+open('zones2.py').read().split("def trendok")[1].split("sweep=lambda")[0])
print(SYM,'days',len(levels))
for tp in (10,15,20):
    show(f'TP{tp} BASELINE',gen(tp))
    for th in (0.5,1,2,3):
        show(f'TP{tp} no sweep (wick <= {th} beyond)',gen(tp,extra=lambda i,d,x,n,th=th: not ((L[i]<x-th) if d>0 else (H[i]>x+th))))
sweep=lambda i,d,x,n: (L[i]<x-1) if d>0 else (H[i]>x+1)
exec("def flipped"+open('zones2.py').read().split("def flipped")[1].split("ALL=None")[0])
for tp in (10,15):
    show(f'TP{tp} market shift',gen(tp,confirm=True))
    show(f'TP{tp} flip VP',gen(tp,extra=flipped))
    show(f'TP{tp} killzone',gen(tp,extra=kz)); show(f'TP{tp} outside kz',gen(tp,extra=nkz))
    show(f'TP{tp} against trend',gen(tp,trend=False,extra=lambda i,d,x,n: not trendok(i,d)))
