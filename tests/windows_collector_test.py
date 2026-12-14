"""Test du collecteur PowerShell sur un vrai Windows (machine GitHub) : chaque mesure doit répondre sans erreur."""
import json, sys, time
sys.path.insert(0, '.')
from izyos_diag import windows

logs = []
c = windows.Collector(lambda m, col='': logs.append(m))
t = time.time(); c.start(); print(f'collecteurs prêts en {time.time() - t:.1f} s')
fails = []
for fn in ['Test-IsAdmin', 'Get-OsCaption', 'Get-SystemInfo', 'Get-BatteryInfo', 'Get-PowerState', 'Get-SecurityInfo', 'Get-StorageHealth',
           'Get-Thermal', 'Get-Thermal', 'Get-NetworkInfo', 'Get-DeviceErrors', 'Get-Activation', 'Get-MemTest', 'Get-UsbSnapshot',
           'Get-Displays', 'Get-Brightness', 'Get-LhmStatus', 'Get-EthernetAdapters', 'Get-UpdatesInfo']:
    t = time.time()
    try:
        r = c.call(fn)
        print(f'{fn:<22} {time.time() - t:5.1f} s  {json.dumps(r, ensure_ascii=False)[:160]}')
    except Exception as e:
        fails.append(fn); print(f'{fn:<22} ERREUR {e}')
try:
    r = c.call('Get-NetworkInfo', Quick=True)
    print('Wi-Fi rapide', json.dumps(r, ensure_ascii=False)[:300])
    assert 'wifi' in r and 'adapters' in r
except Exception as e:
    fails.append('Get-NetworkInfo -Quick'); print('Wi-Fi rapide ERREUR', e)
r = c.call('Start-BenchJob')
print('bench', r)
for _ in range(300):
    st = c.call('Get-JobStatus', Id=r['job'])
    if st.get('done'):
        print('bench résultat', st); break
    time.sleep(2)
c.stop()
print('journal :', ' / '.join(logs)[:600])
print('en erreur :', fails or 'aucune')
sys.exit(1 if fails else 0)
