"""Download Binance USD-M XAUUSDT aggTrades (data.binance.vision, one zip per day) and reduce every day to 5-minute
order-flow bars: OHLC, volume, taker buy / sell volume (delta), trade count, sum(price*qty) for VWAP, bar POC ($0.5 buckets),
and buy/sell volume in the bottom 25% and top 25% of the bar range (footprint at the extremes)."""
import io, os, zipfile, urllib.request, datetime as dt, concurrent.futures as cf
import numpy as np, pandas as pd
SYM = 'XAUUSDT'; DAYS = int(os.environ.get('DAYS', '75')); os.makedirs('of', exist_ok=True)
end = dt.date.today() - dt.timedelta(days=1); days = [end - dt.timedelta(days=i) for i in range(DAYS)]
def get(day):
    url = f'https://data.binance.vision/data/futures/um/daily/aggTrades/{SYM}/{SYM}-aggTrades-{day:%Y-%m-%d}.zip'
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=120) as r: return day, r.read()
    except Exception as e: return day, str(e)
def reduce(day, blob):
    z = zipfile.ZipFile(io.BytesIO(blob)); name = z.namelist()[0]
    raw = z.read(name).decode()
    first = raw.split('\n', 1)[0]
    df = pd.read_csv(io.StringIO(raw), header=0 if 'price' in first else None)
    if 'price' not in df.columns: df.columns = ['agg_trade_id', 'price', 'quantity', 'first_trade_id', 'last_trade_id', 'transact_time', 'is_buyer_maker'][:df.shape[1]]
    df['is_buyer_maker'] = df['is_buyer_maker'].astype(str).str.lower().isin(['true', '1'])
    p = df['price'].to_numpy(float); q = df['quantity'].to_numpy(float); t = df['transact_time'].to_numpy(np.int64)
    sell = df['is_buyer_maker'].to_numpy(); b = (t // 300000) * 300000
    d = pd.DataFrame({'b': b, 'p': p, 'q': q, 'buy': np.where(sell, 0.0, q), 'sell': np.where(sell, q, 0.0), 'pq': p * q})
    g = d.groupby('b')
    bars = pd.DataFrame({'o': g['p'].first(), 'h': g['p'].max(), 'l': g['p'].min(), 'c': g['p'].last(), 'v': g['q'].sum(), 'buy': g['buy'].sum(), 'sell': g['sell'].sum(), 'n': g['p'].size(), 'pq': g['pq'].sum()})
    d['bk'] = np.round(d['p'] * 2) / 2
    poc = d.groupby(['b', 'bk'])['q'].sum().reset_index().sort_values('q').groupby('b').tail(1).set_index('b')['bk']
    bars['poc'] = poc
    d = d.join(bars[['h', 'l']], on='b'); rng = (d['h'] - d['l']).replace(0, np.nan)
    pos = (d['p'] - d['l']) / rng
    lo = d[pos <= 0.25].groupby('b'); hi = d[pos >= 0.75].groupby('b')
    bars['lo_buy'] = lo['buy'].sum(); bars['lo_sell'] = lo['sell'].sum(); bars['hi_buy'] = hi['buy'].sum(); bars['hi_sell'] = hi['sell'].sum()
    bars = bars.fillna(0.0); bars.index.name = 't'
    return bars.reset_index()
out, rep = [], []
with cf.ThreadPoolExecutor(6) as ex:
    for day, blob in ex.map(get, days):
        if isinstance(blob, str): rep.append(f'{day} MISSING {blob[:80]}'); continue
        try: bars = reduce(day, blob); out.append(bars); rep.append(f'{day} ok {len(bars)} bars, {len(blob)//1024} KB zip')
        except Exception as e: rep.append(f'{day} ERROR {e}')
if out:
    allb = pd.concat(out).sort_values('t').drop_duplicates('t')
    allb.to_csv('of/xau_of_5m.csv.gz', index=False, float_format='%.4f')
    rep.insert(0, f'TOTAL {len(allb)} bars {pd.to_datetime(allb.t.min(), unit="ms")} .. {pd.to_datetime(allb.t.max(), unit="ms")}')
open('of/report.txt', 'w').write('\n'.join(sorted(rep, reverse=True)))
print('\n'.join(rep[:10]))
