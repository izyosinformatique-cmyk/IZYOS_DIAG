"""Test de fumée : démarre l'application (sources ou exécutable compilé) sans fenêtre, se connecte, interroge
toutes les mesures, vérifie les notes de version du système, puis arrête le moteur.

    python tests/api_smoke_test.py                      # sources
    python tests/api_smoke_test.py "dist/IZYOS Diagnostic.exe"
"""
import http.cookiejar, json, os, subprocess, sys, tempfile, time, urllib.request

PORT = 8830
exe = sys.argv[1:] or [sys.executable, '-m', 'izyos_diag']
appdir = tempfile.mkdtemp(prefix='izyos_test_')
env = dict(os.environ, IZYOS_APPDIR=appdir)
proc = subprocess.Popen(exe + ['--no-window', '--port', str(PORT)], env=env)
cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
base = f'http://127.0.0.1:{PORT}'


def get(path, data=None, timeout=180):
    req = urllib.request.Request(base + path, data=data, headers={'Content-Type': 'application/json'})
    with op.open(req, timeout=timeout) as r:
        return r.read()


ok = False
for _ in range(120):
    try:
        ping = json.loads(get('/api/ping', timeout=3)); ok = True; break
    except Exception:
        if proc.poll() is not None:
            break
        time.sleep(1)
assert ok, 'le moteur ne répond pas'
print('ping', ping)
assert json.loads(get('/api/login', json.dumps({'password': 'FH@izyos2027*'}).encode()))['ok']
cfg = json.loads(get('/api/config'))
print('config', {k: cfg[k] for k in ('version', 'platform', 'isAdmin', 'dataDir', 'os')})
assert cfg['dataDir'].startswith(appdir), cfg['dataDir']
plat = cfg['platform']
others = {'windows': ['Mac', 'Linux', 'AppImage'], 'mac': ['LANCER-DIAGNOSTIC.bat', 'AppImage'], 'linux': ['.exe', 'Apple Silicon']}[plat]
cl = get('/js/changelog.js').decode('utf-8')
first = cl.split('"version"')[1][:3000]
for w in others:
    assert w not in first, f'note d\'un autre système dans la version courante : {w}'
assert b'<!DOCTYPE' in get('/') or b'<html' in get('/')
fails = []
for r in ['system', 'battery', 'power', 'security', 'storage', 'thermal', 'network', 'devices', 'activation', 'memtest',
          'usb', 'displays', 'ethernet', 'brightness', 'lhm', 'netup', 'updates', 'diags']:
    t = time.time()
    try:
        j = json.loads(get('/api/' + r))
        print(f'  /api/{r:<10} {time.time() - t:5.1f} s  {json.dumps(j, ensure_ascii=False)[:150]}')
    except Exception as e:
        fails.append(r); print(f'  /api/{r:<10} ERREUR {e}')
d = {'id': 'TEST_SMOKE', 'kind': 'test'}
assert json.loads(get('/api/diag?id=TEST_SMOKE&kind=test', json.dumps(d).encode()))['ok']
assert json.loads(get('/api/diag?id=TEST_SMOKE&kind=test'))['id'] == 'TEST_SMOKE'
get('/api/shutdown', b'')
try:
    proc.wait(30)
except subprocess.TimeoutExpired:
    proc.kill()
print('routes en erreur :', fails or 'aucune')
sys.exit(1 if fails else 0)
