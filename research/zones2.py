exec(open('zones.py').read().split("print('days'")[0])
import itertools
def ema(x,n): return np.array(list(itertools.accumulate(x,lambda p,v:p+(v-p)*2/(n+1))))
e1=ema(C,240); e2=ema(C,960); uh=((T/3600e3)%24).astype(int)
VPL=['POH','POL','POC','VAH','VAL']
def trendok(i,d): return (e1[i]-e2[i])*d>0
def show(nm,res):
    if not res: print(f'{nm:46s} n=0'); return
    R=np.array([x[2] for x in res]); W=np.mean([x[3] for x in res]); h=len(res)//2
    print(f'{nm:46s} n={len(R):4d} win={W*100:4.1f}% avg={R.mean():+.3f}R halves {np.mean(R[:h]):+.2f}/{np.mean(R[h:]):+.2f}  /day {len(R)/len(levels):.2f}')
def rej(i,x):
    rng=H[i]-L[i]+1e-9
    if L[i]<=x+1 and L[i]>=x-6 and C[i]>=x+2 and C[i]>O[i] and (min(O[i],C[i])-L[i])>=0.4*rng: return 1, C[i]-min(L[i],x)+2
    if H[i]>=x-1 and H[i]<=x+6 and C[i]<=x-2 and C[i]<O[i] and (H[i]-max(O[i],C[i]))>=0.4*rng: return -1, max(H[i],x)-C[i]+2
    return 0,0
def gen(tp, names=VPL, trend=True, extra=None, confirm=False, gap=24):
    res=[]; last={}
    for i in range(300,len(C)-60):
        lv=levels.get(day[i])
        if not lv: continue
        for name,x in lv.items():
            if names and name not in names: continue
            d,sl=rej(i,x)
            if not d: continue
            if trend and not trendok(i,d): continue
            if extra and not extra(i,d,x,name): continue
            e_i=i; e=C[i]
            if confirm:  # market shift: within 6 bars a close beyond the last 3-bar swing (incl. rejection bar)
                lvl=max(H[i-3:i+1]) if d>0 else min(L[i-3:i+1]); j=None
                for k in range(i+1,i+7):
                    if (C[k]-x)*d< -2: break      # level lost -> cancel
                    if (C[k]>lvl if d>0 else C[k]<lvl): j=k; break
                if j is None: continue
                e_i=j; e=C[j]; ext=min(L[i:j+1]) if d>0 else max(H[i:j+1]); sl=(e-ext)*d+2
            sl=max(sl,8)
            if sl>14: continue
            key=(name,d)
            if i-last.get(key,-999)<gap: continue
            last[key]=i
            r=sim(e_i,d,e,sl,tp); res.append((i,d,r/sl,r>0,name))
    return res
sweep=lambda i,d,x,n: (L[i]<x-1) if d>0 else (H[i]>x+1)
nosweep=lambda i,d,x,n: not sweep(i,d,x,n)
def flipped(i,d,x,n):  # level was crossed the other way within last 48 bars (resistance->support or vice versa)
    s=slice(i-48,i)
    if d>0: return (C[s]<x-2).any() and (C[s]>x+3).any() and np.argmax(C[s]<x-2) < len(C[s])-1-np.argmax((C[s]>x+3)[::-1])
    return (C[s]>x+2).any() and (C[s]<x-3).any() and np.argmax(C[s]>x+2) < len(C[s])-1-np.argmax((C[s]<x-3)[::-1])
kz=lambda i,d,x,n: 7<=uh[i]<17
nkz=lambda i,d,x,n: not (7<=uh[i]<17)
ALL=None
for tp in (10,15):
    print(f'\n===== TARGET ${tp}  (SL $8-14, spread 0.6 included) =====')
    show('BASELINE (V11): VP level + trend',gen(tp))
    show('#1 + liquidity SWEEP (wick beyond level)',gen(tp,extra=sweep))
    show('#1   no sweep',gen(tp,extra=nosweep))
    show('#2 + MARKET SHIFT confirmation',gen(tp,confirm=True))
    show('#2 + sweep + market shift',gen(tp,extra=sweep,confirm=True))
    show('#3 FLIP/retest, VP levels + trend',gen(tp,extra=flipped))
    show('#3 FLIP/retest, ALL levels + trend',gen(tp,names=ALL,extra=flipped))
    show('#3 FLIP/retest, ALL levels, no trend',gen(tp,names=ALL,trend=False,extra=flipped))
    show('#4 KILLZONE London+NY (12-22 PKT)',gen(tp,extra=kz))
    show('#4 outside killzone',gen(tp,extra=nkz))
    show('#4 killzone + sweep',gen(tp,extra=lambda *a: kz(*a) and sweep(*a)))
