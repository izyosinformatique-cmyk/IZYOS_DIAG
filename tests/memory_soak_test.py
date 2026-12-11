"""Endurance mémoire (Windows réel) : enchaîne les mesures comme l'interface (tests automatiques en parallèle,
test RAM 2 Go, score CPU, benchmark, relevés de température toutes les 2 s) puis surveille la mémoire du moteur et
de ses collecteurs pendant 2 minutes de repos. Échec si la mémoire ne redescend pas."""
import http.cookiejar, json, os, subprocess, sys, tempfile, threading, time, urllib.request
import psutil

PORT = 8840
exe = sys.argv[1:] or [sys.executable, '-m', 'izyos_diag']
env = dict(os.environ, IZYOS_APPDIR=tempfile.mkdtemp(prefix='izyos_soak_'))
proc = subprocess.Popen(exe + ['--no-window', '--port', str(PORT)], env=env)
cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
base = f'http://127.0.0.1:{PORT}'
def get(p, data=None, t=300):
    with op.open(urllib.request.Request(base + p, data=data, headers={'Content-Type': 'application/json'}), timeout=t) as r:
        return json.loads(r.read())
for _ in range(120):
    try: get('/api/ping'); break
    except Exception: time.sleep(1)
get('/api/login', json.dumps({'password': 'FH@izyos2027*'}).encode())
P = psutil.Process(proc.pid)
def mem():
    rows = []
    for p in [P] + P.children(recursive=True):
        try: rows.append((p.name(), round(p.memory_info().private / 1048576 if hasattr(p.memory_info(), 'private') else p.memory_info().rss / 1048576)))
        except Exception: pass
    return rows
def show(tag):
    m = mem(); print(f'{tag:<28} moteur {m[0][1]:>6} Mo | total {sum(x[1] for x in m):>6} Mo | ' + ', '.join(f'{n}:{v}' for n, v in m[1:]), flush=True)
    return m[0][1]
stop = False
def poll():
    while not stop:
        try: get('/api/thermal')
        except Exception: pass
        time.sleep(2)
threading.Thread(target=poll, daemon=True).start()
show('départ')
light = ['devices', 'storage', 'battery', 'thermal', 'network', 'activation', 'security', 'updates']
ths = [threading.Thread(target=lambda r=r: get('/api/' + r)) for r in light]
[t.start() for t in ths]; [t.join() for t in ths]; show('tests légers')
def job(p):
    j = get(p, b'')['job']
    while not get('/api/job?id=' + j).get('done'): time.sleep(1)
job('/api/ramtest?mb=2048'); show('test RAM 2 Go')
job('/api/cpubench'); show('score CPU')
job('/api/bench/start'); show('benchmark')
peak = 0
for i in range(12):
    time.sleep(10); peak = max(peak, show(f'repos {10 * (i + 1)} s'))
stop = True
d = get('/api/debug/mem'); print('fils :', *d['threads'], sep='\n  ')
end = show('fin')
get('/api/shutdown', b''); proc.wait(30)
sys.exit(1 if end > 1500 else 0)
