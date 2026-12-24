"""Build the single-file site: python3 src/build.py  → writes ../index.html (repo root).
Then bump the cache name in sw.js (mg5-shell-vNN) so phones load the new version."""
import os
src = os.path.dirname(os.path.abspath(__file__)) + '/'
h = open(src + 'index.html').read(); css = open(src + 'css/styles.css').read()
css += '\n' + open(src + 'css/v2.css').read()
h = h.replace('<link rel="stylesheet" href="css/styles.css">', '<style>\n' + css + '\n</style>')
for f in ['indicators', 'engine', 'data', 'news', 'macro', 'track', 'chart', 'app', 'report', 'cloud-config', 'cloud']:
    js = open(src + f'js/{f}.js').read()
    if f == 'app': js = js.replace('  /*@UI2@*/', open(src + 'js/ui2.js').read())
    js = js.replace('</script>', '<\\/script>')
    h = h.replace(f'<script src="js/{f}.js"></script>', '<script>\n' + js + '\n</script>')
open(src + '../index.html', 'w').write(h)
print('built index.html', len(h))
