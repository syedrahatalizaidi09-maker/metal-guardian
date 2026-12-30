# debug 30 Dec: last 2 days of gold 1m (Binance daily zip + Yahoo GC=F 1m)
import io,zipfile,urllib.request,json,os
os.makedirs('of',exist_ok=True)
for d in ('2026-12-28','2026-12-29','2026-12-30'):
    u=f'https://data.binance.vision/data/futures/um/daily/klines/XAUUSDT/1m/XAUUSDT-1m-{d}.zip'
    try:
        b=urllib.request.urlopen(u,timeout=60).read();z=zipfile.ZipFile(io.BytesIO(b));open(f'of/bn_{d}.csv','wb').write(z.open(z.namelist()[0]).read());print('ok',d)
    except Exception as e:print('no',d,e)
for sym in ('GC=F','XAUUSD=X'):
    try:
        r=urllib.request.Request(f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval=1m&range=5d',headers={'User-Agent':'Mozilla/5.0 (MetalGuardian robot)'})
        open(f'of/yh_{sym.replace("=","")}.json','wb').write(urllib.request.urlopen(r,timeout=60).read());print('ok',sym)
    except Exception as e:print('no',sym,e)
