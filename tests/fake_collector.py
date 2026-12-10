"""Collecteur Windows simulé (tests sous Linux) : même protocole que collecteur_windows.ps1,
réponses tirées du serveur de maquette Windows (mock_server.py) dont l'adresse est passée en argument."""
import json, sys, urllib.request, http.cookiejar
base = sys.argv[1].rstrip('/')
cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
op.open(urllib.request.Request(base + '/api/login', data=json.dumps({'password': 'FH@izyos2027*'}).encode(), headers={'Content-Type': 'application/json'}))
R = {'Get-SystemInfo': '/api/system', 'Get-BatteryInfo': '/api/battery', 'Get-PowerState': '/api/power', 'Get-SecurityInfo': '/api/security',
     'Get-UpdatesInfo': '/api/updates', 'Get-StorageHealth': '/api/storage', 'Get-Thermal': '/api/thermal', 'Get-NetworkInfo': '/api/network',
     'Get-DeviceErrors': '/api/devices', 'Get-Activation': '/api/activation', 'Get-MemTest': '/api/memtest', 'Get-UsbSnapshot': '/api/usb',
     'Get-Displays': '/api/displays', 'Get-Brightness': '/api/brightness', 'Get-LhmStatus': '/api/lhm', 'Get-EthernetAdapters': '/api/ethernet'}
print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    req = json.loads(line); fn = req['fn']; a = req.get('args') or {}
    try:
        if fn in R: r = json.loads(op.open(base + R[fn]).read())
        elif fn == 'Start-BenchJob': r = json.loads(op.open(urllib.request.Request(base + '/api/bench/start', data=b'')).read())
        elif fn == 'Get-JobStatus': r = json.loads(op.open(base + '/api/job?id=' + a.get('Id', '')).read())
        elif fn == 'Get-OsCaption': r = 'Microsoft Windows 11 Professionnel'
        elif fn in ('Stop-Lhm', 'Set-Brightness', 'Start-Lhm'): r = {'ok': True}
        else: raise Exception('fonction inconnue : ' + fn)
        print(json.dumps({'ok': True, 'r': r}), flush=True)
        if fn == 'Get-Thermal': print('Cyan|Capteurs (simulés) lus', file=sys.stderr, flush=True)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}), flush=True)
