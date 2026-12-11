"""Windows (GitHub) : le module capteurs intégré se charge, le pilote PawnIO s'installe en silencieux, les capteurs se
lisent, puis le pilote est retiré à la fermeture (comme sur un PC de l'atelier)."""
import json, sys
sys.path.insert(0, '.')
from izyos_diag import windows

c = windows.Collector(lambda m, col='': print('   journal :', m))
c.start()
fails = []
st = c.call('Get-LhmStatus'); print('état initial', st)
if not st['bundled'] or not st['canInstall']:
    fails.append('module capteurs non intégré')
r = c.call('Start-LhmInstall'); print('activation', r)
if not r.get('ok'):
    fails.append('activation : ' + str(r.get('error')))
t = c.call('Get-Thermal'); print('températures', json.dumps({k: t.get(k) for k in ('sensors', 'fans', 'source', 'cpuTemp')}, ensure_ascii=False)[:600])
print('PawnIO présent :', c.call('Test-PawnIO'), c.call('Get-PawnIOInfo'))
c.call('Stop-Lhm', timeout=90)
after = c.call('Test-PawnIO'); print('PawnIO après fermeture :', after, c.call('Get-PawnIOInfo'))
if after:
    fails.append('PawnIO non retiré')
c.stop()
print('échecs :', fails or 'aucun')
sys.exit(1 if fails else 0)
