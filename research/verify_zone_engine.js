const GAP=+process.env.GAP;require('/home/claude/mgpro/js/indicators.js');require('/home/claude/mgpro/js/engine.js');const E=MGE,fs=require('fs');
for (const SYM of ['XAU','XAG']){
const R=JSON.parse(fs.readFileSync(`/home/claude/replay/${SYM}.json`));const m=a=>({t:a[0],o:a[1],h:a[2],l:a[3],c:a[4],v:a[5]});
const b5=R['5m'].map(m).filter(b=>b.c),b1=R['60m'].map(m).filter(b=>b.c);
const agg=(B,ms)=>{const o=[];for(const b of B){const k=Math.floor(b.t/ms)*ms;const l=o[o.length-1];if(l&&l.t===k){l.h=Math.max(l.h,b.h);l.l=Math.min(l.l,b.l);l.c=b.c;l.v+=b.v}else o.push({...b,t:k})}return o};
const b15=agg(b5,900e3);const k=SYM==='XAU'?1:0.012,cost=0.6*k;let res={tested:[],other:[]},cool={},j1=0,j15=0;
for(let i=400;i<b5.length-40;i++){const now=b5[i].t+300e3+1000;
 while(j1<b1.length&&b1[j1].t+3600e3<=now)j1++; while(j15<b15.length&&b15[j15].t+900e3<=now)j15++;
 const B5=b5.slice(Math.max(0,i-1300),i+1),B1=b1.slice(Math.max(0,j1-300),j1),B15=b15.slice(Math.max(0,j15-200),j15);
 const map=E.levelMap({sym:SYM,bars5:B5,now});const ms=map&&E.marketState({sym:SYM,bars5:B5,bars15:B15,bars1h:B1,now});if(!ms)continue;
 const z=E.zoneScalp({sym:SYM,bars5:B5,map,ms,now});if(!z)continue;const ck=z.level.k+z.side;if(cool[ck]&&i-cool[ck]<GAP)continue;cool[ck]=i;
 const d=z.dir,e=z.entry,st=e-d*z.sl,tg=e+d*(+process.env.TP||10)*k;let out=null;for(let q=i+1;q<Math.min(b5.length,i+37);q++){const b=b5[q];if(d>0?b.l<=st:b.h>=st){out=-z.sl-cost;break}if(d>0?b.h>=tg:b.l<=tg){out=(+process.env.TP||10)*k-cost;break}}
 if(out===null)out=(b5[Math.min(b5.length-1,i+36)].c-e)*d-cost;(z.tested?res.tested:res.other).push(out/z.sl); if(z.tested){const dd=new Date(now+5*3600e3).toISOString().slice(0,10);(global.PD=global.PD||{})[SYM+dd]=(global.PD[SYM+dd]||0)+1;}}
for(const kk in res){const a=res[kk];console.log(SYM,kk,'n',a.length,'win',(a.filter(x=>x>0).length/a.length*100).toFixed(1)+'%','avgR',(a.reduce((s,x)=>s+x,0)/a.length).toFixed(3))}}
const R=JSON.parse(fs.readFileSync('/home/claude/replay/XAU.json'));const days=new Set(R['5m'].filter(a=>a[4]).map(a=>new Date(a[0]+5*3600e3).toISOString().slice(0,10)).filter(d=>[1,2,3,4,5].includes(new Date(d).getUTCDay())));
const cnt=[...days].map(d=>(global.PD||{})['XAU'+d]||0);const h={};cnt.forEach(c=>h[c]=(h[c]||0)+1);console.log('weekdays',cnt.length,'hist',h,'avg',(cnt.reduce((a,b)=>a+b,0)/cnt.length).toFixed(2));
