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
r = json.load(open(out)) if os.path.exists(out) else {}
print('résultat', r, 'code', p.returncode)
journal = os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-journal.txt')
if os.path.exists(journal):
    print(''.join(open(journal, encoding='utf-8', errors='replace').readlines()[-15:]))
sys.exit(0 if closed and r.get('native') and r.get('ui') and r.get('config') else 1)
