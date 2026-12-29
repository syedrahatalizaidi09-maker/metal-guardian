# V43 research: Binance positioning data for XAUUSDT perps (5-min metrics: open interest, long/short ratios, taker ratio) + funding
import io,zipfile,urllib.request,datetime as dt,pandas as pd,concurrent.futures as cf,os
os.makedirs('of',exist_ok=True)
end=dt.date(2026,12,28);days=[end-dt.timedelta(d) for d in range(330)]
def get(u):
    try:
        b=urllib.request.urlopen(u,timeout=60).read();z=zipfile.ZipFile(io.BytesIO(b));return pd.read_csv(z.open(z.namelist()[0]))
    except Exception as e:return None
for s in ('XAUUSDT','XAGUSDT'):
    us=[f'https://data.binance.vision/data/futures/um/daily/metrics/{s}/{s}-metrics-{d}.zip' for d in days]
    with cf.ThreadPoolExecutor(8) as ex:parts=[p for p in ex.map(get,us) if p is not None]
    if parts:
        a=pd.concat(parts);a.to_csv(f'of/{s.lower()}_metrics.csv.gz',index=False);print(s,'metrics',len(a),a.columns.tolist(),a.iloc[0].tolist())
    ms=sorted({(d.year,d.month) for d in days})
    us=[f'https://data.binance.vision/data/futures/um/monthly/fundingRate/{s}/{s}-fundingRate-{y}-{m:02d}.zip' for y,m in ms]
    with cf.ThreadPoolExecutor(8) as ex:parts=[p for p in ex.map(get,us) if p is not None]
    if parts:
        a=pd.concat(parts);a.to_csv(f'of/{s.lower()}_funding.csv.gz',index=False);print(s,'funding',len(a),a.columns.tolist())
