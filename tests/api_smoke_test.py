"""Test de fumée : démarre l'application (sources ou exécutable compilé) sans fenêtre, se connecte, interroge
toutes les mesures, vérifie les notes de version du système, puis arrête le moteur.

    python tests/api_smoke_test.py                      # sources
    python tests/api_smoke_test.py "dist/IZYOS Diagnostic.exe"
"""
import http.cookiejar, json, os, subprocess, sys, tempfile, time, urllib.request

PORT = 8830
exe = sys.argv[1:] or [sys.executable, '-m', 'izyos_diag']
appdir = tempfile.mkdtemp(prefix='izyos_test_')
env = dict(os.environ, IZYOS_APPDIR=appdir, IZYOS_COOL_REST='2', IZYOS_COOL_AFTER='4')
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
          'usb', 'displays', 'ethernet', 'brightness', 'lhm', 'netup', 'updates', 'diags', 'events', 'panels', 'special', 'usbvolumes']:
    t = time.time()
    try:
        j = json.loads(get('/api/' + r))
        print(f'  /api/{r:<10} {time.time() - t:5.1f} s  {json.dumps(j, ensure_ascii=False)[:150]}')
    except Exception as e:
        fails.append(r); print(f'  /api/{r:<10} ERREUR {e}')


def job(path):
    jid = json.loads(get(path, b''))['job']
    for _ in range(300):
        st = json.loads(get('/api/job?id=' + jid))
        if st.get('done'):
            return st
        time.sleep(1)
    raise RuntimeError('tâche trop longue : ' + path)


for name, path in (('cpubench', '/api/cpubench'), ('ramtest', '/api/ramtest?mb=256'), ('bench', '/api/bench/start'), ('stability', '/api/stability?seconds=30'), ('surface', '/api/surface?samples=30')):
    t = time.time()
    try:
        st = job(path)
        print(f'  {name:<10} {time.time() - t:5.1f} s  {json.dumps(st, ensure_ascii=False)[:200]}')
        if name == 'cpubench':
            assert st['cpuSingle'] > 0 and st['cpuMulti'] >= st['cpuSingle'], st
        if name == 'ramtest':
            assert st['testedMB'] >= 256 and st['errors'] == 0, st
        if name == 'stability':
            assert st['ops'] > 0 and not st['cpuErrors'] and not st['ramErrors'], st
        if name == 'surface':
            assert st['disks'] and any(d.get('medianMBs') or d.get('error') for d in st['disks']), st
            if sys.platform == 'win32':
                assert any(d.get('medianMBs') for d in st['disks']), st
    except Exception as e:
        fails.append(name); print(f'  {name:<10} ERREUR {e}')
# test de chauffe : 2 s de repos, 10 s de charge, 4 s de refroidissement, mesures reçues en direct
try:
    info = json.loads(get('/api/cooling/start?seconds=10', b''))
    n, ended, phases = 0, None, set()
    with op.open(base + '/api/cooling/stream?since=0', timeout=60) as r:
        ev = None
        for raw in r:
            line = raw.decode('utf-8').rstrip('\n')
            if line.startswith('event: '):
                ev = line[7:]
            elif line.startswith('data: '):
                obj = json.loads(line[6:])
                if ev == 'end':
                    ended = obj; break
                if ev is None:
                    n += 1; phases.add(obj['phase'])
            elif line == '':
                ev = None
    print(f'  cooling    {n} mesures, phases {sorted(phases)}, fin {ended}')
    assert ended and ended['state'] == 'done' and n >= 20 and phases == {'repos', 'charge', 'refroidissement'} and ended['work'] > 0
except Exception as e:
    fails.append('cooling'); print(f'  cooling    ERREUR {e}')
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
