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
           'Get-Displays', 'Get-Brightness', 'Get-LhmStatus', 'Get-EthernetAdapters', 'Get-UpdatesInfo',
           'Get-EventHistory', 'Get-PanelEdid', 'Get-SpecialDevices', 'Get-RemovableVolumes']:
    t = time.time()
    try:
        r = c.call(fn)
        print(f'{fn:<22} {time.time() - t:5.1f} s  {json.dumps(r, ensure_ascii=False)[:160]}')
    except Exception as e:
        fails.append(fn); print(f'{fn:<22} ERREUR {e}')
r = c.call('Start-BenchJob')
print('bench', r)
for _ in range(300):
    st = c.call('Get-JobStatus', Id=r['job'])
    if st.get('done'):
        print('bench résultat', st); break
    time.sleep(2)
# surface du disque : lecture brute du disque système de la machine de test (20 zones)
from izyos_diag import labo
job = {'res': {}}
labo.disk_surface(job, [{'name': 'disque 0', 'path': r'\\.\PhysicalDrive0'}], samples=20)
dk = job['res']['disks'][0]
print('surface', {k: v for k, v in dk.items() if k != 'samples'})
if dk.get('error') or not dk.get('medianMBs'):
    fails.append('disk_surface')
job = {'res': {}}
labo.stability(job, 5)
print('stabilité', job['res'])
if job['res'].get('cpuErrors') or not job['res'].get('ops'):
    fails.append('stability')
c.stop()
print('journal :', ' / '.join(logs)[:600])
print('en erreur :', fails or 'aucune')
sys.exit(1 if fails else 0)
