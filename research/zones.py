import json,numpy as np,datetime as D
A=np.array(json.load(open('XAU.json'))['5m'],dtype=float); T,O,H,L,C,V=A.T
PK=5*3600e3; day=((T+PK)//864e5).astype(int)
COST=0.6
def vp(lo,hi,cl,vol,step=1.0):
    bins={}
    for l,h,c,v in zip(lo,hi,cl,vol):
        k=round(c/step)*step; bins[k]=bins.get(k,0)+v
    ks=sorted(bins); vs=np.array([bins[k] for k in ks]); i=int(vs.argmax()); tot=vs.sum(); a=b=i; s=vs[i]
    while s<0.7*tot and (a>0 or b<len(ks)-1):
        if b<len(ks)-1 and (a==0 or vs[b+1]>=vs[a-1]): b+=1; s+=vs[b]
        else: a-=1; s+=vs[a]
    return ks[i],ks[b],ks[a]
levels={}
ud=sorted(set(day))
for k in range(1,len(ud)):
    m=day==ud[k-1]
    if m.sum()<100: continue
    h,l,c=H[m].max(),L[m].min(),C[m][-1]; P=(h+l+c)/3
    poc,vah,val=vp(L[m],H[m],C[m],V[m])
    levels[ud[k]]=dict(P=P,R1=2*P-l,S1=2*P-h,R2=P+h-l,S2=P-(h-l),R3=h+2*(P-l),S3=l-2*(h-P),POH=h,POL=l,POC=poc,VAH=vah,VAL=val)
def sim(i,d,e,sl,tp,maxb=36):
    st=e-d*sl; tg=e+d*tp
    for j in range(i+1,min(len(C),i+1+maxb)):
        if (L[j]<=st if d>0 else H[j]>=st): return -sl-COST
        if (H[j]>=tg if d>0 else L[j]<=tg): return tp-COST
    j=min(len(C)-1,i+maxb); return (C[j]-e)*d-COST
def run(mode,tp,slmin,slmax,which=None,gap=24):
    res=[]; last={}
    for i in range(300,len(C)-40):
        lv=levels.get(day[i]); 
        if not lv: continue
        rng=H[i]-L[i]+1e-9
        for name,x in lv.items():
            if which and name not in which: continue
            d=0
            if mode=='rej':
                if L[i]<=x+1 and L[i]>=x-6 and C[i]>=x+2 and C[i]>O[i] and (min(O[i],C[i])-L[i])>=0.4*rng: d=1; sl=C[i]-min(L[i],x)+2
                elif H[i]>=x-1 and H[i]<=x+6 and C[i]<=x-2 and C[i]<O[i] and (H[i]-max(O[i],C[i]))>=0.4*rng: d=-1; sl=max(H[i],x)-C[i]+2
            elif mode=='brk':
                if C[i-1]<=x and C[i]>x+2 and C[i]-O[i]>0.6*rng: d=1; sl=C[i]-x+3
                elif C[i-1]>=x and C[i]<x-2 and O[i]-C[i]>0.6*rng: d=-1; sl=x-C[i]+3
            if not d: continue
            if sl<slmin: sl=slmin
            if sl>slmax: continue
            key=(name,d)
            if i-last.get(key,-999)<gap: continue
            last[key]=i
            res.append((i,d,sim(i,d,C[i],sl,tp)/sl,sim(i,d,C[i],sl,tp)>0,name))
    return res
def base(tp,sl):
    r=[sim(i,d,C[i],sl,tp)/sl for i in range(300,len(C)-40,12) for d in (1,-1)]; return np.mean(r), np.mean([x>0 for x in r])
def show(nm,res):
    if not res: print(nm,'n=0'); return
    R=np.array([x[2] for x in res]); W=np.mean([x[3] for x in res]); h=len(res)//2
    print(f'{nm:40s} n={len(R):4d} win={W*100:4.1f}% avg={R.mean():+.3f}R halves {np.mean([x[2] for x in res[:h]]):+.2f}/{np.mean([x[2] for x in res[h:]]):+.2f}  per-day {len(R)/len(levels):.1f}')
print('days',len(levels))
for tp,slmin,slmax in [(10,6,12),(15,8,14),(20,10,16)]:
    b=base(tp,(slmin+slmax)/2); print(f'--- TP ${tp} SL ${slmin}-{slmax}  random baseline avg {b[0]:+.3f}R win {b[1]*100:.0f}%')
    show('rejection at any level',run('rej',tp,slmin,slmax))
    show('rejection at POH/POL/POC/VAH/VAL',run('rej',tp,slmin,slmax,['POH','POL','POC','VAH','VAL']))
    show('rejection at pivots R/S',run('rej',tp,slmin,slmax,['P','R1','S1','R2','S2','R3','S3']))
    show('breakout through level',run('brk',tp,slmin,slmax))
    show('breakout POH/POL',run('brk',tp,slmin,slmax,['POH','POL']))
import itertools
def ema(x,n): return np.array(list(itertools.accumulate(x,lambda p,v:p+(v-p)*2/(n+1))))
e1=ema(C,240); e2=ema(C,960)   # ~20h vs ~80h trend on 5m bars
uh=((T/3600e3)%24).astype(int)
def filt(res,f): return [r for r in res if f(r)]
print('\n=== filters on TP $15 / SL $8-14 rejection at VP levels ===')
r=run('rej',15,8,14,['POH','POL','POC','VAH','VAL'])
show('with trend',filt(r,lambda x:(e1[x[0]]-e2[x[0]])*x[1]>0))
show('against trend',filt(r,lambda x:(e1[x[0]]-e2[x[0]])*x[1]<0))
show('London+NY (07-17 UTC)',filt(r,lambda x:7<=uh[x[0]]<17))
show('Asia/late',filt(r,lambda x:not(7<=uh[x[0]]<17)))
r=run('rej',10,6,12)
show('TP10 any level, with trend',filt(r,lambda x:(e1[x[0]]-e2[x[0]])*x[1]>0))
print()
for tp in (10,15,20):
    r=run('rej',tp,8,14,['POH','POL','POC','VAH','VAL']); show(f'VP+trend TP{tp} SL8-14',filt(r,lambda x:(e1[x[0]]-e2[x[0]])*x[1]>0))
