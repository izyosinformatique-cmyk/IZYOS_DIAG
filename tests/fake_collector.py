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
import os, time
PHYS = {'temp': 46.0, 'prev': None}
def cpu_load():
    v = [int(x) for x in open('/proc/stat').readline().split()[1:]]
    idle, tot = v[3] + v[4], sum(v); p = PHYS['prev']; PHYS['prev'] = (idle, tot)
    return 0 if not p or tot == p[1] else round(100 * (1 - (idle - p[0]) / (tot - p[1])))
def phys_thermal():
    load = cpu_load(); target = 45 + 0.48 * load
    PHYS['temp'] += (target - PHYS['temp']) * 0.12
    return {'zones': [{'name': 'THM0', 'celsius': round(PHYS['temp'], 1)}], 'sensors': [], 'fans': [{'name': 'Ventilateur', 'rpm': 2000 + load * 25}],
            'cpuLoad': load, 'cpuPerf': 120 - (10 if PHYS['temp'] > 85 else 0), 'cpuMHz': 3100, 'source': ['simulation']}
def phys_power():
    return {'present': True, 'powerOnline': False, 'charging': False, 'discharging': True, 'percent': 80, 'chargeRateW': 0,
            'dischargeRateW': round(8 + cpu_load() * 0.2, 1), 'voltageV': 11.4, 'fullChargeMWh': 50000, 'remainingMWh': 40000}
print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    req = json.loads(line); fn = req['fn']; a = req.get('args') or {}
    try:
        if os.environ.get('FAKE_PHYS') and fn == 'Get-Thermal': r = phys_thermal()
        elif os.environ.get('FAKE_PHYS') and fn == 'Get-PowerState': r = phys_power()
        elif fn in R: r = json.loads(op.open(base + R[fn]).read())
        elif fn == 'Start-BenchJob': r = json.loads(op.open(urllib.request.Request(base + '/api/bench/start', data=b'')).read())
        elif fn == 'Get-JobStatus': r = json.loads(op.open(base + '/api/job?id=' + a.get('Id', '')).read())
        elif fn == 'Get-OsCaption': r = 'Microsoft Windows 11 Professionnel'
        elif fn in ('Stop-Lhm', 'Set-Brightness', 'Start-Lhm'): r = {'ok': True}
        elif fn == 'Get-EventHistory': r = {'days': 30, 'bsod': 1, 'unexpected': 2, 'wheaFatal': 0, 'wheaCorrected': 0, 'diskErrors': 0, 'ntfs': 0, 'gpuResets': 0, 'appCrashes': 3, 'minidumps': 1, 'error': '',
                                             'items': [{'kind': 'bsod', 'date': '2026-12-01T10:00:00', 'id': 1001, 'source': 'Microsoft-Windows-WER-SystemErrorReporting', 'text': 'Écran bleu (arrêt critique)'}]}
        elif fn == 'Get-PanelEdid': r = {'panels': [{'instance': 'DISPLAY\\AUO403D\\1', 'internal': True, 'edid': 'AP///////wAGrz1AAAAAAAwfAAAAIhMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/gBCMTU2SEFOMDIuMQogAAA='}]}
        elif fn == 'Get-SpecialDevices': r = {'devices': [{'kind': "Lecteur d'empreintes", 'name': 'Synaptics FS7605 Touch Fingerprint Sensor', 'cls': 'Biometric', 'status': 'OK', 'ok': True}]}
        elif fn == 'Get-RemovableVolumes': r = {'volumes': []}
        else: raise Exception('fonction inconnue : ' + fn)
        print(json.dumps({'ok': True, 'r': r}), flush=True)
        if fn == 'Get-Thermal': print('Cyan|Capteurs (simulés) lus', file=sys.stderr, flush=True)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}), flush=True)
