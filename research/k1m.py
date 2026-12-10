import io,zipfile,urllib.request,datetime as dt,pandas as pd,concurrent.futures as cf,os
os.makedirs('of',exist_ok=True)
days=[dt.date(2026,12,10)-dt.timedelta(d) for d in range(300)]
def get(d):
    u=f'https://data.binance.vision/data/futures/um/daily/klines/XAUUSDT/1m/XAUUSDT-1m-{d}.zip'
    try:
        b=urllib.request.urlopen(u,timeout=60).read();z=zipfile.ZipFile(io.BytesIO(b));f=z.open(z.namelist()[0])
        df=pd.read_csv(f,header=None);df=df[pd.to_numeric(df[0],errors='coerce').notna()]
        return df.iloc[:,:6].astype(float)
    except Exception as e:print('miss',d,e);return None
with cf.ThreadPoolExecutor(6) as ex:parts=[p for p in ex.map(get,days) if p is not None]
a=pd.concat(parts);a.columns=['t','o','h','l','c','v'];a=a.sort_values('t').drop_duplicates('t')
a['t']=a.t.astype('int64');a.to_csv('of/xau_1m.csv.gz',index=False,float_format='%.3f')
print('bars',len(a),pd.to_datetime(a.t.min(),unit='ms'),pd.to_datetime(a.t.max(),unit='ms'))
