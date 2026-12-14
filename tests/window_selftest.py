"""Windows : lance l'exécutable compilé normalement (avec sa fenêtre) et vérifie que la fenêtre intégrée
s'ouvre, charge l'interface et dialogue avec le moteur, puis que tout se ferme seul."""
import json, os, subprocess, sys, tempfile, time
exe = sys.argv[1]
out = os.path.join(tempfile.mkdtemp(), 'selftest.json')
env = dict(os.environ, IZYOS_SELFTEST=out, IZYOS_APPDIR=tempfile.mkdtemp(prefix='izyos_win_'))
p = subprocess.Popen([exe], env=env)
closed = True
try:
    p.wait(150)
except subprocess.TimeoutExpired:
    p.kill(); closed = False; print('ÉCHEC : l\'application ne s\'est pas fermée')
if len(sys.argv) > 2 and sys.argv[2] == '--reseau':
    # lancé depuis un partage réseau : le premier processus se copie sur le PC et passe la main à la copie
    t0 = time.time()
    while not os.path.exists(out) and time.time() - t0 < 150:
        time.sleep(1)
    time.sleep(3)
    copie = os.path.join(os.environ['LOCALAPPDATA'], 'IzyosDiag', 'programme')
    print('copie locale :', os.listdir(copie) if os.path.isdir(copie) else 'ABSENTE')
    if not os.path.isdir(copie) or not any(x.endswith('.exe') for x in os.listdir(copie)):
        print('ÉCHEC : pas de copie locale'); closed = False
r = json.load(open(out)) if os.path.exists(out) else {}
print('résultat', r, 'code', p.returncode)
journal = os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-journal.txt')
explored = False
if os.path.exists(journal):
    lines = open(journal, encoding='utf-8', errors='replace').readlines()
    print(''.join(l[:300] for l in lines[-15:]))
    explored = any('window.native' in l for l in lines)        # 2.2.0 : pywebview parcourait les objets de la fenêtre
    if explored:
        print('ÉCHEC : pywebview explore les objets internes de la fenêtre')
closed = closed and not explored
sys.exit(0 if closed and r.get('native') and r.get('ui') and r.get('config') else 1)
