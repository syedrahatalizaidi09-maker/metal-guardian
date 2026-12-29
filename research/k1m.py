# V42 research: 1m klines for gold + cross-asset proxies (Binance public data dumps)
import io,zipfile,urllib.request,datetime as dt,pandas as pd,concurrent.futures as cf,os
os.makedirs('of',exist_ok=True)
end=dt.date(2026,12,28);days=[end-dt.timedelta(d) for d in range(330)]
SYM=[('um','XAUUSDT'),('um','XAGUSDT'),('spot','EURUSDT'),('um','BTCUSDT'),('spot','PAXGUSDT')]
def get(a):
    kind,s,d=a
    base='futures/um' if kind=='um' else 'spot'
    u=f'https://data.binance.vision/data/{base}/daily/klines/{s}/1m/{s}-1m-{d}.zip'
    try:
        b=urllib.request.urlopen(u,timeout=60).read();z=zipfile.ZipFile(io.BytesIO(b));f=z.open(z.namelist()[0])
        df=pd.read_csv(f,header=None);df=df[pd.to_numeric(df[0],errors='coerce').notna()]
        df=df.iloc[:,[0,1,2,3,4,5,9]].astype(float)
        return df
    except Exception as e:return None
for kind,s in SYM:
    with cf.ThreadPoolExecutor(8) as ex:parts=[p for p in ex.map(get,[(kind,s,d) for d in days]) if p is not None]
    if not parts:print('none',s);continue
    a=pd.concat(parts);a.columns=['t','o','h','l','c','v','tb'];a['t']=a.t.astype('int64')
    a.loc[a.t>1e14,'t']//=1000  # spot dumps in microseconds since 2025
    a=a.sort_values('t').drop_duplicates('t')
    cols=['t','o','h','l','c','v','tb'] if s=='XAUUSDT' else ['t','o','h','l','c','v']
    a[cols].to_csv(f'of/{s.lower()}_1m.csv.gz',index=False,float_format='%.5f')
    print(s,'bars',len(a),pd.to_datetime(a.t.min(),unit='ms'),pd.to_datetime(a.t.max(),unit='ms'))
