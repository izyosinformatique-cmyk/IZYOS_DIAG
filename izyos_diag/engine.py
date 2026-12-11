#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
IZYOS Diagnostic 2 — moteur (serveur local + interface web)

Un seul programme Python pour les trois systèmes ; chaque exécutable compilé ne sert que son système :
  Windows : mesures par le collecteur PowerShell (windows.py / collecteur_windows.ps1, WMI/CIM, winsat, Edge)
  Linux   : sysfs, lsblk, et s'ils sont présents smartctl, dmidecode, lspci, nmcli
  macOS   : system_profiler, ioreg, sysctl, networksetup, profiles, powermetrics (administrateur)
Les données (donnees/, config.json, outils/) restent rangées à côté de l'exécutable, comme en 1.x.
"""
import argparse, glob, hashlib, json, mmap, os, platform, plistlib, random, re, secrets, shutil, socket
import subprocess, sys, tempfile, threading, time, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

from .changelog import CURRENT_VERSION, CURRENT_DATE, changelog_js
from . import paths, labo

VERSION = CURRENT_VERSION
DATE = CURRENT_DATE                                   # AAAA-MM-JJ
APP_ROOT = paths.APP_DIR                              # dossier de l'exécutable (clé USB, NAS…)
WWW = paths.WWW
SYS = os.environ.get('IZYOS_SYSROOT', '')          # racine simulée (tests)
FAKECMD = os.environ.get('IZYOS_FAKECMD', '')      # sorties de commandes simulées (tests)
PLATFORM = paths.PLATFORM
IS_MAC = PLATFORM == 'mac'
IS_WIN = PLATFORM == 'windows'
DEFAULT_PW_HASH = '1d6a4d29598327c120d051251a40503b6098b62b46b407bcbe217dd11fb8738b'
TOKEN = secrets.token_hex(32)
IS_ROOT = paths.is_admin()
OWNER = None                                         # utilisateur qui a lancé l'application (fichiers, navigateur)
STATE = {'last_ui': None, 'bye_at': None, 'running': True, 'data_warning': '', 'cpu_prev': None, 'port': 8765}
JOBS = {}
LOCK = threading.Lock()
WIN = None                                           # collecteur Windows (windows.py), démarré par serve()

# ------------------------------------------------------------------ utilitaires

def rd(path, default=None):
    try:
        with open(SYS + path, 'r', encoding='utf-8', errors='replace') as f:
            return f.read().strip()
    except Exception:
        return default

def rdb(path):
    try:
        with open(SYS + path, 'rb') as f:
            return f.read()
    except Exception:
        return None

def num(v):
    try:
        return float(v)
    except Exception:
        return None

def run(cmd, timeout=15):
    """Exécute une commande si elle existe ; renvoie la sortie texte ou ''."""
    if FAKECMD:
        f = os.path.join(FAKECMD, re.sub(r'[^A-Za-z0-9]+', '_', ' '.join(cmd)).strip('_')[:150])
        return open(f, encoding='utf-8').read() if os.path.exists(f) else ''
    if not shutil.which(cmd[0]):
        return ''
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, errors='replace').stdout
    except Exception:
        return ''

def owner_ids():
    if IS_WIN or not (IS_ROOT and OWNER):
        return None
    try:
        import pwd
        p = pwd.getpwnam(OWNER)
        return p.pw_uid, p.pw_gid, p.pw_dir
    except Exception:
        return None

def fix_owner(path):
    ids = owner_ids()
    if ids:
        try:
            os.chown(path, ids[0], ids[1])
        except Exception:
            pass  # clé USB FAT32/exFAT : sans objet

def makedirs(path):
    if os.path.isdir(path):
        return
    parent = os.path.dirname(path.rstrip('/'))
    if parent and not os.path.isdir(parent):
        makedirs(parent)
    os.makedirs(path, exist_ok=True)
    fix_owner(path)

def write_file(path, data):
    makedirs(os.path.dirname(path))
    tmp = path + '.tmp'
    with open(tmp, 'wb') as f:
        f.write(data if isinstance(data, bytes) else data.encode('utf-8'))
    os.replace(tmp, path)
    fix_owner(path)

def as_owner(cmd):
    """Lance un programme graphique (navigateur, explorateur) au nom de l'utilisateur, jamais en root."""
    ids = owner_ids()
    if not ids:
        return cmd
    env = [f'{k}={os.environ[k]}' for k in ('DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'XAUTHORITY') if os.environ.get(k)]
    return ['sudo', '-u', OWNER, 'env', f'HOME={ids[2]}'] + env + cmd

def log(msg, color=''):
    codes = {'yellow': '\033[33m', 'red': '\033[31m', 'green': '\033[32m', 'cyan': '\033[36m'}
    print(f"  {codes.get(color, '')}{msg}\033[0m" if color else f'  {msg}', flush=True)
    try:
        lf = os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-journal.txt')
        with open(lf, 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S  ') + msg + '\n')
    except Exception:
        pass

# ------------------------------------------------------------------ configuration / données

LOCAL_CFG = paths.CONFIG_FILE
CFG_KEY = {'mac': 'dataDirMac', 'linux': 'dataDirLinux', 'windows': 'dataDir'}[PLATFORM]   # chaque système garde son propre chemin
DATA_DIR = ''

def read_json(path):
    try:
        with open(path, 'r', encoding='utf-8-sig') as f:
            return json.load(f)
    except Exception:
        return None

def isdir_timeout(path, seconds=8):
    res = {'ok': False}
    t = threading.Thread(target=lambda: res.__setitem__('ok', os.path.isdir(path)), daemon=True)
    t.start(); t.join(seconds)
    return res['ok']

def init_data_dir():
    """Dossier des données : clé « dataDirLinux » (un chemin Windows \\\\NAS\\... n'a pas de sens ici)."""
    global DATA_DIR
    local = paths.LOCAL_DATA
    cfg = read_json(LOCAL_CFG) or read_json(paths.LEGACY_CONFIG) or {}
    d = cfg.get(CFG_KEY) or (cfg.get('dataDir') if not IS_WIN and str(cfg.get('dataDir', '')).startswith('/') else '') or local
    STATE['data_warning'] = ''
    if d != local and not isdir_timeout(d):
        STATE['data_warning'] = f"Dossier réseau inaccessible ({d}) : enregistrement local temporaire dans {local}."
        log(STATE['data_warning'], 'yellow')
        d = local
    DATA_DIR = d
    for sub in ['', 'diagnostics', 'photos', 'reports', 'reparations-clients', 'reparations-clients/diagnostics', 'reparations-clients/photos', 'reparations-clients/reports',
                'tests-diag', 'tests-diag/diagnostics', 'tests-diag/photos', 'tests-diag/reports']:
        makedirs(os.path.join(DATA_DIR, sub))

KIND_SUB = {'repair': 'reparations-clients', 'test': 'tests-diag'}

def kind_root(q):
    sub = KIND_SUB.get(q.get('kind'))
    return os.path.join(DATA_DIR, sub) if sub else DATA_DIR

def kind_prefix(q):
    sub = KIND_SUB.get(q.get('kind'))
    return sub + '/' if sub else ''

SAFE_ID = re.compile(r'^[A-Za-z0-9_\-]{1,80}$')

def safe_name(n):
    n = re.sub(r'[^A-Za-z0-9_\-\.]', '_', n or '')[:120]
    return n.strip('.')

def pw_hash(pw):
    return hashlib.sha256(('IZYOS-DIAG|' + pw).encode('utf-8')).hexdigest()

def stored_pw_hash():
    j = read_json(os.path.join(DATA_DIR, 'auth.json'))
    return (j or {}).get('hash') or DEFAULT_PW_HASH

# ------------------------------------------------------------------ identification

LAPTOP_CHASSIS = {8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32}
MEM_TYPES = {'DDR': 'DDR', 'DDR2': 'DDR2', 'DDR3': 'DDR3', 'DDR4': 'DDR4', 'DDR5': 'DDR5', 'LPDDR3': 'LPDDR3', 'LPDDR4': 'LPDDR4', 'LPDDR4X': 'LPDDR4', 'LPDDR5': 'LPDDR5'}
BAD_SERIAL = re.compile(r'^(To be filled.*|Default string|System Serial Number|None|N/?A|Not Applicable|Chassis Serial Number|0+|1234567890|123456789|O\.E\.M\.?|)$', re.I)

def dmi(key):
    v = rd(f'/sys/class/dmi/id/{key}') or ''
    return v.strip()

def parse_dmidecode_memory(txt):
    mods, slots = [], 0
    for block in txt.split('\n\n'):
        if 'Memory Device' not in block:
            continue
        slots += 1
        f = dict(re.findall(r'^\s*([^:\n]+):\s*(.*)$', block, re.M))
        size = f.get('Size', '')
        m = re.match(r'(\d+)\s*(GB|MB)', size)
        if not m:
            continue
        gb = int(m.group(1)) / (1024 if m.group(2) == 'MB' else 1)
        sp = lambda k: int(re.match(r'(\d+)', f.get(k, '')).group(1)) if re.match(r'(\d+)', f.get(k, '')) else None
        mods.append({'slot': f.get('Locator', ''), 'bank': f.get('Bank Locator', ''), 'sizeGB': round(gb, 1),
                     'speed': sp('Speed'), 'configuredSpeed': sp('Configured Memory Speed') or sp('Configured Clock Speed'),
                     'type': MEM_TYPES.get(f.get('Type', '').strip(), f.get('Type', '').strip() if f.get('Type', '') not in ('Unknown', 'Other') else ''),
                     'manufacturer': f.get('Manufacturer', '').strip(), 'partNumber': f.get('Part Number', '').strip(), 'serial': f.get('Serial Number', '').strip()})
    return mods, slots

def lsblk_disks():
    out = run(['lsblk', '-J', '-b', '-d', '-o', 'NAME,MODEL,SERIAL,SIZE,ROTA,TRAN,TYPE,REV,RM'])
    disks = []
    try:
        for d in json.loads(out).get('blockdevices', []):
            name = d.get('name') or ''
            if d.get('type') != 'disk' or re.match(r'^(loop|zram|ram|sr|fd)', name):
                continue
            tran = (d.get('tran') or '').lower()
            bus = 'NVMe' if name.startswith('nvme') or tran == 'nvme' else {'sata': 'SATA', 'ata': 'SATA', 'usb': 'USB', 'sas': 'SAS', 'mmc': 'MMC'}.get(tran, tran.upper() or ('MMC' if name.startswith('mmcblk') else ''))
            rota = str(d.get('rota')) in ('1', 'True', 'true')
            disks.append({'id': name, 'model': (d.get('model') or '').strip(), 'serial': (d.get('serial') or '').strip(),
                          'sizeGB': round(int(d.get('size') or 0) / 1e9), 'mediaType': 'HDD' if rota else 'SSD', 'bus': bus,
                          'firmware': (d.get('rev') or '').strip(), 'health': '', 'removable': str(d.get('rm')) in ('1', 'True', 'true')})
    except Exception:
        pass
    return disks

def os_info():
    rel = {}
    for line in (rd('/etc/os-release') or '').splitlines():
        if '=' in line:
            k, v = line.split('=', 1)
            rel[k] = v.strip().strip('"')
    up = num((rd('/proc/uptime') or '0').split()[0]) or 0
    return {'caption': rel.get('PRETTY_NAME', 'Linux'), 'version': platform.release(), 'build': platform.release(),
            'displayVersion': rel.get('VERSION_ID', ''), 'arch': '64 bits' if platform.machine() in ('x86_64', 'aarch64') else platform.machine(),
            'installDate': '', 'lastBoot': time.strftime('%Y-%m-%d %H:%M', time.localtime(time.time() - up))}

def secure_boot(uefi):
    if not uefi:
        return 'Non supporte / BIOS Legacy'
    out = run(['mokutil', '--sb-state'], 5)
    if 'enabled' in out.lower():
        return 'Active'
    if 'disabled' in out.lower():
        return 'Desactive'
    for f in glob.glob(SYS + '/sys/firmware/efi/efivars/SecureBoot-*'):
        try:
            b = open(f, 'rb').read()
            return 'Active' if b[-1] == 1 else 'Desactive'
        except Exception:
            pass
    return 'Inconnu'

def _cache_kb(level):
    for idx in glob.glob(SYS + '/sys/devices/system/cpu/cpu0/cache/index*'):
        p = idx[len(SYS):]
        if rd(p + '/level') == str(level) and rd(p + '/type') in ('Unified', 'Data'):
            m = re.match(r'(\d+)([KMG]?)', rd(p + '/size', '') or '')
            if m:
                v = int(m.group(1)); return v * 1024 if m.group(2) == 'M' else v
    return None

def gpu_list():
    out, gpus = run(['lspci', '-mm']), []
    for line in out.splitlines():
        parts = re.findall(r'"([^"]*)"', line)
        if len(parts) >= 3 and re.search(r'VGA|3D|Display', parts[0]):
            vid = {'Intel Corporation': '8086', 'NVIDIA Corporation': '10DE'}.get(parts[1], '1002' if re.search(r'AMD|ATI', parts[1]) else '')
            gpus.append({'name': f'{parts[1]} {parts[2]}'.strip(), 'driver': '', 'driverDate': '', 'vramMB': None, 'resolution': '', 'refresh': None, 'status': 'OK', 'vendorId': vid})
    if not gpus:
        for card in sorted(glob.glob(SYS + '/sys/class/drm/card[0-9]')):
            ven, dev = rd(card[len(SYS):] + '/device/vendor', ''), rd(card[len(SYS):] + '/device/device', '')
            vn = {'0x8086': 'Intel', '0x10de': 'NVIDIA', '0x1002': 'AMD'}.get(ven, ven)
            drv = os.path.basename(os.path.realpath(card + '/device/driver')) if os.path.exists(card + '/device/driver') else ''
            gpus.append({'name': f'{vn} carte graphique {dev}'.strip(), 'driver': drv, 'driverDate': '', 'vramMB': None, 'resolution': '', 'refresh': None, 'status': 'OK',
                         'vendorId': (ven or '').replace('0x', '').upper()})
    return gpus

def system_info():
    manu, model, version = dmi('sys_vendor'), dmi('product_name'), dmi('product_version')
    if 'LENOVO' in manu.upper() and version and version.lower() not in ('none', 'not available'):
        model = f'{version} ({model})'
    serial = dmi('product_serial') or run(['dmidecode', '-s', 'system-serial-number'], 5).strip()
    chassis = int(dmi('chassis_type') or 0)
    has_bat = bool(battery_paths())
    form = 'laptop' if chassis in LAPTOP_CHASSIS or has_bat else 'aio' if chassis == 13 else 'desktop'
    # processeur
    cpuinfo = rd('/proc/cpuinfo') or ''
    names = re.findall(r'^model name\s*:\s*(.+)$', cpuinfo, re.M)
    cores = len(set(re.findall(r'^physical id\s*:\s*(\d+)[\s\S]*?^core id\s*:\s*(\d+)', cpuinfo, re.M))) or None
    threads = len(re.findall(r'^processor\s*:', cpuinfo, re.M)) or os.cpu_count()
    maxk = num(rd('/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq'))
    basek = num(rd('/sys/devices/system/cpu/cpu0/cpufreq/base_frequency'))
    mb = re.search(r'@\s*([\d.]+)\s*GHz', names[0] if names else '')
    base_mhz = round(basek / 1000) if basek else (round(float(mb.group(1)) * 1000) if mb else None)
    cpu = [{'name': names[0].strip() if names else platform.processor(), 'cores': cores or threads, 'threads': threads,
            'maxMHz': base_mhz or (round(maxk / 1000) if maxk else None), 'turboMHz': round(maxk / 1000) if maxk and base_mhz and maxk / 1000 > base_mhz + 50 else None, 'manufacturer': '', 'socket': '',
            'l2KB': _cache_kb(2), 'l3KB': _cache_kb(3), 'virtualization': bool(re.search(r'^flags\s*:.*\b(vmx|svm)\b', cpuinfo, re.M))}]
    # mémoire
    mods, slots = parse_dmidecode_memory(run(['dmidecode', '-t', '17'], 10))
    mt = num((re.search(r'MemTotal:\s*(\d+)', rd('/proc/meminfo') or '') or [None, None])[1])
    visible = round(mt / 1024 / 1024, 1) if mt else None
    total = round(sum(m['sizeGB'] for m in mods), 1) if mods else (round(visible) if visible else 0)
    disks = lsblk_disks()
    uefi = os.path.isdir(SYS + '/sys/firmware/efi')
    tpm_major = rd('/sys/class/tpm/tpm0/tpm_version_major')
    return {
        'computerName': socket.gethostname(), 'manufacturer': manu, 'model': model, 'family': dmi('product_family'), 'sku': dmi('product_sku'),
        'serial': serial, 'serialValid': not BAD_SERIAL.match(serial or ''), 'formFactor': form, 'chassisTypes': [chassis] if chassis else [], 'hasBattery': has_bat,
        'cpu': cpu, 'gpu': gpu_list(),
        'ram': {'totalGB': total, 'visibleGB': visible, 'slots': slots, 'modules': mods},
        'disks': disks, 'os': os_info(),
        'bios': {'manufacturer': dmi('bios_vendor'), 'version': dmi('bios_version'), 'date': dmi('bios_date'), 'uefi': uefi},
        'board': {'manufacturer': dmi('board_vendor'), 'product': dmi('board_name'), 'serial': dmi('board_serial'), 'version': dmi('board_version')},
        'tpm': {'2': '2.0', '1': '1.2'}.get(tpm_major or '', ''), 'secureBoot': secure_boot(uefi), 'isAdmin': IS_ROOT, 'platform': 'linux',
        'limited': [] if IS_ROOT else ['n° de série', 'barrettes RAM', 'SMART', 'luminosité'],
    }

# ------------------------------------------------------------------ batterie

def battery_paths():
    out = []
    for d in sorted(glob.glob(SYS + '/sys/class/power_supply/*')):
        p = d[len(SYS):]
        if rd(p + '/type') == 'Battery' and rd(p + '/scope', '') != 'Device':
            out.append(p)
    return out

def battery_info():
    res = {'present': False, 'batteries': [], 'source': 'sysfs', 'runtimeFullMin': None, 'runtimeDesignMin': None, 'powerOnline': None,
           'charging': None, 'chargePercent': None, 'dischargeRateMW': 0, 'chargeRateMW': 0, 'voltageMV': None, 'critical': False, 'error': ''}
    bats = battery_paths()
    if not bats:
        return res
    res['present'] = True
    dis = chg = 0
    for i, p in enumerate(bats):
        g = lambda k: num(rd(f'{p}/{k}'))
        volt = g('voltage_min_design') or g('voltage_now')
        def mwh(e_key, c_key):
            if g(e_key) is not None:
                return round(g(e_key) / 1000)                      # µWh → mWh
            if g(c_key) is not None and volt:
                return round(g(c_key) * volt / 1e9)                # µAh × µV → mWh
            return None
        cyc = g('cycle_count')
        res['batteries'].append({'id': rd(p + '/model_name', ''), 'manufacturer': rd(p + '/manufacturer', ''), 'serial': rd(p + '/serial_number', ''),
                                 'chemistry': rd(p + '/technology', ''), 'designMWh': mwh('energy_full_design', 'charge_full_design'),
                                 'fullMWh': mwh('energy_full', 'charge_full'), 'cycles': int(cyc) if cyc else None})
        status = rd(p + '/status', '')
        pw = g('power_now') or ((g('current_now') or 0) * (g('voltage_now') or 0) / 1e6)
        if status == 'Discharging':
            dis += (pw or 0) / 1000
        elif status == 'Charging':
            chg += (pw or 0) / 1000
        if i == 0:
            res['chargePercent'] = g('capacity')
            res['charging'] = status == 'Charging'
            res['voltageMV'] = round(g('voltage_now') / 1000) if g('voltage_now') else None
            res['critical'] = (rd(p + '/capacity_level', '') == 'Critical')
    res['dischargeRateMW'], res['chargeRateMW'] = round(dis), round(chg)
    online = None
    for d in glob.glob(SYS + '/sys/class/power_supply/*'):
        p = d[len(SYS):]
        if rd(p + '/type') == 'Mains':
            online = (online or False) or rd(p + '/online') == '1'
    res['powerOnline'] = online
    return res

# ------------------------------------------------------------------ stockage (SMART)

ATA_WEAR_IDS = (231, 177, 233, 202, 169)

def parse_smartctl(j):
    """Traduit la sortie JSON de smartctl dans les champs du moteur Windows."""
    out = {'health': '', 'wear': None, 'temperature': None, 'temperatureMax': None, 'powerOnHours': None,
           'readErrorsUncorrected': None, 'writeErrorsUncorrected': None, 'readErrorsTotal': None, 'startStop': None, 'reliability': False, 'predict': False}
    if not isinstance(j, dict) or 'smart_status' not in j and 'nvme_smart_health_information_log' not in j and 'ata_smart_attributes' not in j:
        return out
    out['reliability'] = True
    passed = (j.get('smart_status') or {}).get('passed')
    out['health'] = 'Healthy' if passed is not False else 'Unhealthy'
    out['predict'] = passed is False
    out['temperature'] = (j.get('temperature') or {}).get('current')
    out['powerOnHours'] = (j.get('power_on_time') or {}).get('hours')
    out['startStop'] = j.get('power_cycle_count')
    out['powerCycles'] = j.get('power_cycle_count')
    nv = j.get('nvme_smart_health_information_log')
    if nv:
        out['wear'] = nv.get('percentage_used')
        out['powerCycles'] = out['powerCycles'] or nv.get('power_cycles')
        out['unsafeShutdowns'] = nv.get('unsafe_shutdowns')
        out['mediaErrors'] = nv.get('media_errors')
        if nv.get('data_units_written') is not None:
            out['writtenTB'] = round(nv['data_units_written'] * 512000 / 1e12, 2)
        out['readErrorsUncorrected'] = nv.get('media_errors')
        out['powerOnHours'] = out['powerOnHours'] or nv.get('power_on_hours')
        if nv.get('critical_warning'):
            out['health'] = 'Warning' if out['health'] == 'Healthy' else out['health']
    attrs = {a.get('id'): a for a in ((j.get('ata_smart_attributes') or {}).get('table') or [])}
    if attrs:
        raw = lambda i: ((attrs.get(i) or {}).get('raw') or {}).get('value')
        unc = sum(v for v in (raw(197), raw(198)) if v)
        out['readErrorsUncorrected'] = unc
        realloc = raw(5) or 0
        out['reallocated'] = raw(5); out['pending'] = raw(197)
        out['unsafeShutdowns'] = raw(192) if raw(192) is not None else raw(174)
        if realloc > 0 and out['health'] == 'Healthy':
            out['health'] = 'Warning'
        for i in ATA_WEAR_IDS:
            if i in attrs and attrs[i].get('value') is not None and attrs[i].get('value') <= 100:
                out['wear'] = max(0, 100 - int(attrs[i]['value']))
                break
    for st in (j.get('ata_device_statistics') or {}).get('pages') or []:
        for e in st.get('table') or []:
            if 'Percentage Used Endurance' in (e.get('name') or '') and e.get('value') is not None:
                out['wear'] = e['value']
    return out

def storage_health():
    out = {'disks': [], 'predictFailure': [], 'volumes': [], 'error': '', 'smartUnavailable': False}
    have = bool(shutil.which('smartctl')) or bool(FAKECMD)
    smart_read = 0
    for d in lsblk_disks():
        info = dict(d)
        s = {}
        if have and IS_ROOT:
            try:
                s = parse_smartctl(json.loads(run(['smartctl', '-j', '-a', f'/dev/{d["id"]}'], 25) or '{}'))
            except Exception:
                s = {}
        if s.get('reliability'):
            smart_read += 1
        info.update({k: s.get(k) for k in ('wear', 'temperature', 'temperatureMax', 'powerOnHours', 'readErrorsUncorrected', 'writeErrorsUncorrected', 'readErrorsTotal', 'startStop', 'powerCycles', 'unsafeShutdowns', 'writtenTB', 'mediaErrors', 'reallocated', 'pending')})
        info['health'] = s.get('health') or 'Inconnu'
        info['reliability'] = bool(s.get('reliability'))
        info['operational'] = ''
        info['spindle'] = None
        out['disks'].append(info)
        if s.get('reliability'):
            out['predictFailure'].append({'instance': d['id'], 'predict': bool(s.get('predict')), 'reason': 0})
    internal = [x for x in out['disks'] if x['bus'] not in ('USB', 'MMC')]
    if internal and not any(x['reliability'] for x in internal):
        out['smartUnavailable'] = True
        out['error'] = ('SMART non lu : installez smartmontools (sudo apt install smartmontools)' if not have
                        else 'SMART non lu : lancez l\'application avec les droits administrateur (sudo)')
    seen = set()
    for line in (rd('/proc/mounts') or '').splitlines():
        p = line.split()
        if len(p) < 3 or not p[0].startswith('/dev/') or p[2] in ('squashfs', 'iso9660') or p[0] in seen:
            continue
        seen.add(p[0])
        try:
            st = os.statvfs(p[1])
            out['volumes'].append({'letter': p[1], 'label': os.path.basename(p[0]), 'fs': p[2], 'sizeGB': round(st.f_blocks * st.f_frsize / 1024 ** 3, 1), 'freeGB': round(st.f_bavail * st.f_frsize / 1024 ** 3, 1)})
        except Exception:
            pass
    return out

# ------------------------------------------------------------------ températures / processeur

def cpu_load():
    def snap():
        f = (rd('/proc/stat') or 'cpu 0 0 0 0').splitlines()[0].split()[1:]
        v = [int(x) for x in f]
        return sum(v), v[3] + (v[4] if len(v) > 4 else 0)
    cur = snap()
    prev = STATE['cpu_prev']
    if not prev or cur[0] - prev[0] <= 0:
        time.sleep(0.25); prev, cur = cur, snap()
    STATE['cpu_prev'] = cur
    tot, idle = cur[0] - prev[0], cur[1] - prev[1]
    return round(100 * (1 - idle / tot), 1) if tot > 0 else None

def thermal():
    out = {'zones': [], 'sensors': [], 'fans': [], 'cpuLoad': None, 'cpuPerf': None, 'cpuMHz': None, 'source': []}
    for z in sorted(glob.glob(SYS + '/sys/class/thermal/thermal_zone*')):
        p = z[len(SYS):]
        t = num(rd(p + '/temp'))
        if t and 0 < t / 1000 < 130:
            out['zones'].append({'name': rd(p + '/type', os.path.basename(p)), 'celsius': round(t / 1000, 1)})
    if out['zones']:
        out['source'].append('thermal_zone')
    for h in sorted(glob.glob(SYS + '/sys/class/hwmon/hwmon*')):
        p = h[len(SYS):]
        hname = rd(p + '/name', '')
        for t in sorted(glob.glob(h + '/temp*_input')):
            v = num(rd(t[len(SYS):]))
            if v and 0 < v / 1000 < 130:
                label = rd(t[len(SYS):].replace('_input', '_label'), '') or hname
                out['sensors'].append({'name': label, 'parent': hname, 'celsius': round(v / 1000, 1)})
        for fpath in sorted(glob.glob(h + '/fan*_input')):
            v = num(rd(fpath[len(SYS):]))
            if v is not None:
                out['fans'].append({'name': rd(fpath[len(SYS):].replace('_input', '_label'), '') or f'{hname} {os.path.basename(fpath)[:4]}', 'rpm': round(v)})
    if out['sensors']:
        out['source'].append('hwmon')
    out['cpuLoad'] = cpu_load()
    freqs = [num(rd(f[len(SYS):])) for f in glob.glob(SYS + '/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq')]
    freqs = [f for f in freqs if f]
    maxk = num(rd('/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq'))
    if freqs:
        out['cpuMHz'] = round(max(freqs) / 1000)
        if maxk:
            out['cpuPerf'] = round(max(freqs) / maxk * 100)
    else:
        m = re.findall(r'^cpu MHz\s*:\s*([\d.]+)', rd('/proc/cpuinfo') or '', re.M)
        if m:
            out['cpuMHz'] = round(max(float(x) for x in m))
    return out

# ------------------------------------------------------------------ réseau

def network():
    out = {'adapters': [], 'wifi': {'present': False, 'enabled': False, 'connected': False, 'ssid': '', 'signal': None, 'networksVisible': None, 'radioOff': False, 'adapter': ''},
           'bluetooth': {'present': False, 'devices': [], 'service': ''}, 'ethernet': [], 'internet': False}
    rf = {}
    for r in glob.glob(SYS + '/sys/class/rfkill/rfkill*'):
        p = r[len(SYS):]
        t = rd(p + '/type', '')
        blocked = rd(p + '/soft') == '1' or rd(p + '/hard') == '1'
        rf[t] = rf.get(t, False) or blocked
    for n in sorted(glob.glob(SYS + '/sys/class/net/*')):
        p = n[len(SYS):]
        name = os.path.basename(p)
        if not os.path.exists(n + '/device'):          # interfaces virtuelles ignorées
            continue
        wifi = os.path.isdir(n + '/wireless') or os.path.exists(n + '/phy80211')
        oper = rd(p + '/operstate', '')
        carrier = rd(p + '/carrier') == '1'
        spd = num(rd(p + '/speed'))
        drv = os.path.basename(os.path.realpath(n + '/device/driver')) if os.path.exists(n + '/device/driver') else ''
        info = {'name': name, 'description': f'{name} ({drv})' if drv else name, 'status': 'Up' if oper == 'up' else ('Disabled' if oper == 'down' and not carrier and rd(p + '/flags', '0x0') in ('0x1002', '0x1000') else 'Disconnected'),
                'media': 'Connected' if carrier and oper == 'up' else 'Disconnected', 'speed': f'{int(spd)} Mbps' if spd and spd > 0 else '', 'mac': rd(p + '/address', ''), 'type': 'wifi' if wifi else 'ethernet'}
        out['adapters'].append(info)
        if wifi:
            w = out['wifi']
            w.update({'present': True, 'adapter': info['description'], 'enabled': True, 'radioOff': rf.get('wlan', False)})
            if oper == 'up':
                w['connected'] = True
        else:
            out['ethernet'].append(info)
    if out['wifi']['present']:
        nm = run(['nmcli', '-t', '-f', 'ACTIVE,SSID,SIGNAL', 'dev', 'wifi', 'list', '--rescan', 'no'], 8)
        if nm:
            lines = [l for l in nm.splitlines() if l.strip()]
            out['wifi']['networksVisible'] = len({l.split(':')[1] for l in lines if len(l.split(':')) > 2 and l.split(':')[1]})
            for l in lines:
                parts = l.split(':')
                if parts[0] == 'yes' and len(parts) >= 3:
                    out['wifi'].update({'connected': True, 'ssid': parts[1], 'signal': int(parts[2]) if parts[2].isdigit() else None})
        if not out['wifi']['ssid']:
            iw = run(['iwgetid', '-r'], 3).strip()
            if iw:
                out['wifi'].update({'connected': True, 'ssid': iw})
    hcis = sorted(glob.glob(SYS + '/sys/class/bluetooth/hci*'))
    for h in hcis:
        out['bluetooth']['devices'].append({'name': os.path.basename(h), 'status': 'OK', 'error': 0})
    out['bluetooth']['present'] = bool(hcis)
    if rf.get('bluetooth'):
        out['bluetooth']['devices'].append({'name': 'Bluetooth coupé (rfkill)', 'status': 'Blocked', 'error': 22})
    out['bluetooth']['service'] = run(['systemctl', 'is-active', 'bluetooth'], 3).strip()
    for host in ('1.1.1.1', '8.8.8.8'):
        try:
            socket.create_connection((host, 53), 1.5).close(); out['internet'] = True; break
        except Exception:
            pass
    return out

def ethernet():
    return {'adapters': network()['ethernet']}

# ------------------------------------------------------------------ périphériques / Windows / mémoire

PCI_CLASSES = {'0x02': 'Réseau', '0x03': 'Affichage', '0x04': 'Multimédia', '0x0c03': 'USB', '0x0d': 'Sans fil', '0x01': 'Stockage'}

def devices():
    errors, total = [], 0
    names = {}
    for line in run(['lspci', '-mm', '-D']).splitlines():
        parts = re.findall(r'"([^"]*)"', line)
        if parts:
            names[line.split()[0]] = f'{parts[1]} {parts[2]}'.strip()
    for d in sorted(glob.glob(SYS + '/sys/bus/pci/devices/*')):
        total += 1
        cls = rd(d[len(SYS):] + '/class', '')
        cat = next((v for k, v in PCI_CLASSES.items() if cls.startswith(k)), None)
        if cat and not os.path.exists(d + '/driver'):
            addr = os.path.basename(d)
            errors.append({'name': names.get(addr, f'Périphérique {cat} {addr}'), 'class': cat, 'code': 28, 'id': addr})
    for d in glob.glob(SYS + '/sys/bus/usb/devices/*'):
        if os.path.exists(d + '/idVendor'):
            total += 1
    return {'errors': errors, 'total': total}

def activation():
    """Sous Linux : pas de licence Windows à contrôler ; on signale la clé Windows OEM du BIOS (table ACPI MSDM)."""
    res = {'na': True, 'licensed': None, 'status': None, 'name': '', 'channel': '', 'oemKey': False, 'oemKeyEnd': ''}
    b = rdb('/sys/firmware/acpi/tables/MSDM')
    if b and len(b) >= 85:
        key = b[56:85].decode('ascii', 'ignore').strip('\x00 ')
        if re.match(r'^[A-Z0-9]{5}(-[A-Z0-9]{5}){4}$', key):
            res.update({'oemKey': True, 'oemKeyEnd': key[-5:]})
    return res

def memtest():
    return {'found': False, 'unsupported': True, 'ok': None, 'date': '', 'message': 'Sous Linux, utilisez memtest86+ depuis le menu de démarrage.'}

# ------------------------------------------------------------------ ports / écrans / luminosité

def usb_snapshot():
    devs = []
    for d in sorted(glob.glob(SYS + '/sys/bus/usb/devices/*')):
        p = d[len(SYS):]
        v = rd(p + '/idVendor')
        if not v or rd(p + '/bDeviceClass') == '09':            # concentrateurs ignorés
            continue
        name = f"{rd(p + '/manufacturer', '')} {rd(p + '/product', '')}".strip() or f"USB {v}:{rd(p + '/idProduct', '')}"
        devs.append({'id': f"{os.path.basename(p)}|{v}:{rd(p + '/idProduct', '')}|{rd(p + '/serial', '')}", 'name': name, 'class': rd(p + '/bDeviceClass', '')})
    return {'devices': devs}

def edid_name(b):
    if not b or len(b) < 128:
        return ''
    for i in range(54, 126, 18):
        if b[i:i + 3] == b'\x00\x00\x00' and b[i + 3] == 0xFC:
            return b[i + 5:i + 18].decode('ascii', 'ignore').strip()
    return ''

def displays():
    out = []
    for c in sorted(glob.glob(SYS + '/sys/class/drm/card*-*')):
        p = c[len(SYS):]
        if rd(p + '/status') != 'connected':
            continue
        conn = re.sub(r'^card\d+-', '', os.path.basename(p))
        internal = bool(re.match(r'^(eDP|LVDS|DSI)', conn))
        label = 'eDP (interne)' if conn.startswith('eDP') else 'LVDS (interne)' if conn.startswith('LVDS') else 'HDMI' if conn.startswith('HDMI') else \
            'DisplayPort' if conn.startswith('DP') else 'VGA' if conn.startswith('VGA') else 'DVI' if conn.startswith('DVI') else conn
        out.append({'instance': conn, 'name': edid_name(rdb(p + '/edid')), 'connection': label, 'code': conn, 'internal': internal, 'active': rd(p + '/enabled', 'enabled') == 'enabled'})
    return {'displays': out}

def backlight():
    b = sorted(glob.glob(SYS + '/sys/class/backlight/*'))
    return b[0][len(SYS):] if b else None

def get_brightness():
    p = backlight()
    if not p:
        return {'supported': False, 'current': None}
    cur, mx = num(rd(p + '/brightness')), num(rd(p + '/max_brightness'))
    return {'supported': bool(mx), 'current': round(cur / mx * 100) if mx else None}

def set_brightness(level):
    p = backlight()
    if not p:
        return {'ok': False, 'error': 'Non supporte (ecran externe ou pilote)'}
    mx = num(rd(p + '/max_brightness')) or 0
    try:
        with open(SYS + p + '/brightness', 'w') as f:
            f.write(str(max(1, round(mx * max(0, min(100, level)) / 100))))
        return {'ok': True, 'level': level}
    except Exception as e:
        return {'ok': False, 'error': 'Droits administrateur requis' if isinstance(e, PermissionError) else str(e)}

# ------------------------------------------------------------------ benchmarks (en arrière-plan)

def system_disk():
    disks = [d for d in lsblk_disks() if d['bus'] not in ('USB', 'MMC') and not d['removable']]
    return disks[0] if disks else None

def bench_worker(job):
    job['stage'] = 'mem'
    try:                                                     # mémoire : copie de 128 Mo
        a = bytearray(128 * 1024 * 1024); b = bytearray(len(a))
        t = time.perf_counter(); n = 0
        while time.perf_counter() - t < 2.5:
            b[:] = a; n += 1
        job['res']['memMBs'] = round(n * len(a) / 1024 / 1024 / (time.perf_counter() - t), 1)
        del a, b
    except Exception:
        pass
    if IS_MAC:
        file_bench(job, '/private/var/tmp' if os.path.isdir('/private/var/tmp') else tempfile.gettempdir()); return
    d = system_disk()
    if not d:
        job['res']['raw'] = 'aucun disque interne'; return
    dev = f'/dev/{d["id"]}'
    if not IS_ROOT:
        job['res']['raw'] = 'lecture du disque : droits administrateur requis'; return
    fd = None
    try:                                                     # lecture séquentielle brute (lecture seule, sans risque)
        job['stage'] = 'read'
        fd = os.open(dev, os.O_RDONLY | getattr(os, 'O_DIRECT', 0))
        buf = mmap.mmap(-1, 4 * 1024 * 1024)
        t = time.perf_counter(); total = 0
        while time.perf_counter() - t < 6 and total < 2 * 1024 ** 3:
            k = os.readv(fd, [buf])
            if k <= 0:
                break
            total += k
        job['res']['readMBs'] = round(total / 1024 / 1024 / (time.perf_counter() - t), 1)
        job['stage'] = 'random'                                 # lectures aléatoires de 4 Ko
        size = os.lseek(fd, 0, os.SEEK_END)
        small = mmap.mmap(-1, 4096)
        t = time.perf_counter(); cnt = 0
        while time.perf_counter() - t < 4:
            os.lseek(fd, random.randrange(0, max(1, size // 4096 - 1)) * 4096, os.SEEK_SET)
            os.readv(fd, [small]); cnt += 1
        job['res']['randomReadMBs'] = round(cnt * 4096 / 1024 / 1024 / (time.perf_counter() - t), 1)
    except Exception as e:
        job['res']['raw'] = f'lecture disque : {e}'
    finally:
        if fd is not None:
            os.close(fd)
    # écriture : uniquement si le système Linux est installé sur ce disque (sinon on mesurerait la clé USB / la RAM)
    root_src = next((l.split()[0] for l in (rd('/proc/mounts') or '').splitlines() if len(l.split()) > 1 and l.split()[1] == '/'), '')
    if root_src.startswith(dev):
        job['stage'] = 'write'
        path = os.path.join('/var/tmp', f'izyos_bench_{uuid.uuid4().hex}')
        try:
            fdw = os.open(path, os.O_WRONLY | os.O_CREAT | getattr(os, 'O_DIRECT', 0), 0o600)
            buf = mmap.mmap(-1, 4 * 1024 * 1024); buf.write(os.urandom(len(buf)))
            t = time.perf_counter(); total = 0
            while time.perf_counter() - t < 5 and total < 1024 ** 3:
                total += os.writev(fdw, [buf])
            os.fsync(fdw); os.close(fdw)
            job['res']['writeMBs'] = round(total / 1024 / 1024 / (time.perf_counter() - t), 1)
        except Exception:
            pass
        finally:
            try:
                os.remove(path)
            except Exception:
                pass

def start_bench():
    jid = 'bench' + uuid.uuid4().hex[:10]
    job = {'type': 'bench', 'started': time.time(), 'stage': 'mem', 'done': False, 'res': {'memMBs': None, 'readMBs': None, 'writeMBs': None, 'randomReadMBs': None, 'raw': ''}}
    def w():
        try:
            bench_worker(job)
        finally:
            job['done'] = True
    threading.Thread(target=w, daemon=True).start()
    JOBS[jid] = job
    return {'job': jid}

# ------------------------------------------------------------------ rapport PDF (Chrome / Chromium / Edge en mode invisible)

BROWSERS = ['microsoft-edge', 'microsoft-edge-stable', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'brave-browser']

MAC_BROWSERS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
                '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']

def find_browser():
    if IS_WIN:
        from . import windows
        return windows.find_browser()
    if IS_MAC:
        return next((b for b in MAC_BROWSERS if os.path.exists(b)), None)
    for b in BROWSERS:
        p = shutil.which(b)
        if p:
            return p
    return None

def report_tmp_dir(browser):
    ids = owner_ids()
    home = ids[2] if ids else os.path.expanduser('~')
    if IS_WIN:
        d = os.path.join(tempfile.gettempdir(), 'izyos-rapports')
    elif browser and '/snap/' in os.path.realpath(browser):      # Chromium « snap » : seul ce dossier lui est accessible
        d = os.path.join(home, 'snap', 'chromium', 'common', 'izyos')
    else:
        d = os.path.join(tempfile.gettempdir(), 'izyos-rapports')
    makedirs(d)
    if ids:
        try:
            os.chown(d, ids[0], ids[1]); os.chmod(d, 0o755)
        except Exception:
            pass
    return d

def start_report(q, html):
    root, prefix = kind_root(q), kind_prefix(q)
    rep = os.path.join(root, 'reports')
    base = safe_name(q.get('name') or q['id']) or q['id']
    old = os.path.splitext(safe_name(q.get('replace') or ''))[0]
    for b in (old, base):                                     # un seul rapport par diagnostic, jamais de HTML
        if not b:
            continue
        for ext in ('.pdf', '.html'):
            f = os.path.join(rep, b + ext)
            if (ext == '.html' or b != base) and os.path.exists(f):
                try: os.remove(f)
                except Exception: pass
    www_uri = Path(WWW).resolve().as_uri() + '/'
    data_uri = Path(DATA_DIR).resolve().as_uri().rstrip('/') + '/'
    html = html.replace('__WWW__/', www_uri).replace('__DATA__/', data_uri)
    browser = find_browser()
    tmpdir = report_tmp_dir(browser)
    tok = uuid.uuid4().hex
    tmp_html = os.path.join(tmpdir, f'izyos_rapport_{tok}.html')
    tmp_pdf = os.path.join(tmpdir, f'izyos_rapport_{tok}.pdf')
    write_file(tmp_html, ('\ufeff' if IS_WIN else '') + html)
    os.chmod(tmp_html, 0o644)
    if not browser:
        return {'done': True, 'ok': False, 'printable': f'/api/printable?f=izyos_rapport_{tok}.html', 'name': base + '.pdf',
                'error': ('Microsoft Edge introuvable sur ce PC' if IS_WIN else 'Aucun navigateur Chrome / Chromium / Edge') + ' : version imprimable ouverte, enregistrez-la en PDF.'}
    j = {'type': 'pdf', 'proc': None, 'started': time.time(), 'tmp_html': tmp_html, 'tmp_pdf': tmp_pdf, 'final': os.path.join(rep, base + '.pdf'),
         'url': f'/data/{prefix}reports/{base}.pdf', 'name': base + '.pdf', 'last': -1, 'tok': tok, 'browser': browser, 'tmpdir': tmpdir, 'attempt': 0, 'prof': None}
    err = pdf_attempt(j)
    if err:
        return {'done': True, 'ok': False, 'printable': f'/api/printable?f=izyos_rapport_{tok}.html', 'name': base + '.pdf', 'error': err}
    jid = 'pdf' + uuid.uuid4().hex[:10]
    JOBS[jid] = j
    return {'job': jid}

def pdf_attempt(j):
    """Navigateur invisible avec un profil neuf (un profil partagé peut bloquer les générations suivantes)."""
    j['attempt'] += 1
    j['exited_at'] = None
    j['last'] = -1
    j['attempt_at'] = time.time()
    j['prof'] = os.path.join(j['tmpdir'], 'profil-pdf-' + uuid.uuid4().hex[:8])
    headless = '--headless' if j['attempt'] == 1 else '--headless=new'
    cmd = [j['browser'], headless, '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--allow-file-access-from-files',
           '--no-pdf-header-footer', '--print-to-pdf-no-header', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=3000',
           f"--user-data-dir={j['prof']}", f"--print-to-pdf={j['tmp_pdf']}", Path(j['tmp_html']).as_uri()]
    if IS_WIN:
        cmd.insert(2, '--disable-features=msEdgeSidebarV2')
    elif IS_ROOT and not owner_ids():
        cmd.insert(1, '--no-sandbox')
    try:
        j['proc'] = subprocess.Popen(as_owner(cmd), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                     **({'creationflags': 0x08000000} if IS_WIN else {}))
        return None
    except Exception as e:
        return f'Navigateur non lancé : {e}'

def pdf_stop(j):
    p = j.get('proc')
    if p and p.poll() is None:
        if IS_WIN:
            from . import windows
            windows.kill_tree(p)
        else:
            p.kill()
    if j.get('prof'):
        time.sleep(0.3)
        shutil.rmtree(j['prof'], ignore_errors=True)

def pdf_status(j):
    el = time.time() - j['started']
    exited = j['proc'] is None or j['proc'].poll() is not None
    size = os.path.getsize(j['tmp_pdf']) if os.path.exists(j['tmp_pdf']) else -1
    printable = {'done': True, 'ok': False, 'printable': f"/api/printable?f=izyos_rapport_{j['tok']}.html", 'name': j['name']}
    if size > 0 and (exited or size == j['last']):                   # PDF écrit et stable : on n'attend pas la fermeture du navigateur
        pdf_stop(j)
        try:
            makedirs(os.path.dirname(j['final']))
            shutil.copyfile(j['tmp_pdf'], j['final']); fix_owner(j['final'])
        except Exception as e:
            log(f'PDF non enregistré : {e}', 'yellow')
            return dict(printable, error=f"PDF créé mais impossible de l'enregistrer dans le dossier des rapports : {e}")
        for f in (j['tmp_pdf'], j['tmp_html']):
            try: os.remove(f)
            except Exception: pass
        return {'done': True, 'ok': True, 'pdf': j['url'], 'path': j['final'], 'seconds': round(el), 'attempt': j['attempt']}
    j['last'] = size
    if exited and size <= 0 and not j.get('exited_at'):
        j['exited_at'] = time.time()          # Edge confie parfois l'impression à un autre processus : on laisse 15 s au fichier
    if (exited and size <= 0 and time.time() - j['exited_at'] > 15) or time.time() - j['attempt_at'] > 60:
        code = j['proc'].returncode if exited and j['proc'] else 'délai dépassé'
        log(f"PDF : tentative {j['attempt']} sans résultat ({code}).", 'yellow')
        pdf_stop(j)
        if j['attempt'] < 2 and not pdf_attempt(j):                  # 2e essai avec l'autre mode invisible
            return {'done': False, 'elapsed': round(el), 'attempt': j['attempt']}
        return dict(printable, error=f"Le navigateur n'a pas produit le PDF ({code}).")
    return {'done': False, 'elapsed': round(el)}


# ================================================================== macOS

_SP = {}

def sp(dtype, ttl=30):
    """system_profiler -json <type>, mis en cache quelques secondes (commande lente)."""
    c = _SP.get(dtype)
    if c and time.time() - c[0] < ttl:
        return c[1]
    try:
        data = json.loads(run(['system_profiler', '-json', dtype], 40) or '{}').get(dtype, [])
    except Exception:
        data = []
    _SP[dtype] = (time.time(), data)
    return data

def sysctl(k):
    return run(['sysctl', '-n', k], 5).strip()

def size_gb(v):
    m = re.match(r'([\d.,]+)\s*(TB|GB|MB)', str(v or ''))
    if not m:
        return None
    x = float(m.group(1).replace(',', '.'))
    return x * 1024 if m.group(2) == 'TB' else x / 1024 if m.group(2) == 'MB' else x

def mac_product_name():
    out = run(['ioreg', '-l', '-d', '2', '-k', 'product-name'], 8)
    m = re.search(r'"product-name"\s*=\s*<"([^"]+)">', out)
    return m.group(1).strip() if m else ''

def mac_disks():
    disks = []
    for dtype, bus in (('SPNVMeDataType', 'NVMe'), ('SPSerialATADataType', 'SATA')):
        for ctrl in sp(dtype):
            for it in ctrl.get('_items', []) or []:
                med = str(it.get('spsata_medium_type', ''))
                smart = str(it.get('smart_status', ''))
                disks.append({'id': it.get('bsd_name', ''), 'model': it.get('device_model') or it.get('_name', ''), 'serial': it.get('device_serial', ''),
                              'sizeGB': round((it.get('size_in_bytes') or 0) / 1e9), 'mediaType': 'HDD' if 'Rotational' in med else 'SSD', 'bus': bus,
                              'firmware': it.get('device_revision', ''), 'removable': False,
                              'health': 'Healthy' if smart == 'Verified' else 'Unhealthy' if smart.lower().startswith('fail') else 'Inconnu'})
    return disks

def mac_activation_lock():
    hw = (sp('SPHardwareDataType') or [{}])[0]
    v = str(hw.get('activation_lock_status', ''))
    return True if 'enabled' in v else False if 'disabled' in v else None

def mac_system_info():
    hw = (sp('SPHardwareDataType') or [{}])[0]
    name, ident = hw.get('machine_name', 'Mac'), hw.get('machine_model', '') or sysctl('hw.model')
    product = mac_product_name()
    model = f'{product} ({ident})' if product else f'{name} ({ident})'
    serial = hw.get('serial_number', '')
    form = 'laptop' if 'MacBook' in name else 'aio' if 'iMac' in name else 'desktop'
    arm = platform.machine() == 'arm64' or 'chip_type' in hw
    cpu_name = hw.get('chip_type') or f"{hw.get('cpu_type', '')} {hw.get('current_processor_speed', '')}".strip()
    fmax = num(sysctl('hw.cpufrequency_max'))
    cpu = [{'name': cpu_name, 'cores': int(sysctl('hw.physicalcpu') or 0) or None, 'threads': int(sysctl('hw.logicalcpu') or 0) or None,
            'maxMHz': round(fmax / 1e6) if fmax else None, 'manufacturer': 'Apple' if arm else 'Intel', 'socket': '',
            'l2KB': round(num(sysctl('hw.l2cachesize')) / 1024) if num(sysctl('hw.l2cachesize')) else None, 'l3KB': round(num(sysctl('hw.l3cachesize')) / 1024) if num(sysctl('hw.l3cachesize')) else None}]
    mods, slots = [], 0
    for e in sp('SPMemoryDataType'):
        if 'SPMemoryDataType' in e:                                  # Apple Silicon : mémoire unifiée soudée
            gb = size_gb(e.get('SPMemoryDataType'))
            mods.append({'slot': 'Mémoire unifiée (soudée)', 'bank': '', 'sizeGB': round(gb or 0, 1), 'speed': None, 'configuredSpeed': None,
                         'type': e.get('dimm_type', ''), 'manufacturer': e.get('dimm_manufacturer', ''), 'partNumber': '', 'serial': ''})
            slots += 1
        for it in e.get('_items', []) or []:                       # Intel : barrettes
            slots += 1
            gb = size_gb(it.get('dimm_size'))
            if not gb:
                continue
            spd = re.match(r'(\d+)', str(it.get('dimm_speed', '')))
            mods.append({'slot': it.get('_name', ''), 'bank': '', 'sizeGB': round(gb, 1), 'speed': int(spd.group(1)) if spd else None, 'configuredSpeed': int(spd.group(1)) if spd else None,
                         'type': it.get('dimm_type', ''), 'manufacturer': it.get('dimm_manufacturer', ''), 'partNumber': it.get('dimm_part_number', ''), 'serial': it.get('dimm_serial_number', '')})
    memsize = num(sysctl('hw.memsize'))
    visible = round(memsize / 1024 ** 3, 1) if memsize else None
    gpus, res = [], ''
    for g in sp('SPDisplaysDataType'):
        vram = size_gb(g.get('spdisplays_vram') or g.get('spdisplays_vram_shared') or '')
        for dsp in g.get('spdisplays_ndrvs', []) or []:
            if dsp.get('spdisplays_connection_type') == 'spdisplays_internal' or not res:
                res = str(dsp.get('_spdisplays_resolution') or dsp.get('spdisplays_resolution') or '').split(' @')[0]
        gpus.append({'name': g.get('sppci_model') or g.get('_name', ''), 'driver': f"{g.get('sppci_cores', '')} cœurs GPU".strip() if g.get('sppci_cores') else '',
                     'driverDate': '', 'vramMB': round(vram * 1024) if vram else None, 'resolution': res, 'refresh': None, 'status': 'OK'})
    osn = f"{run(['sw_vers', '-productName']).strip() or 'macOS'} {run(['sw_vers', '-productVersion']).strip()}".strip()
    up = num((re.search(r'sec = (\d+)', sysctl('kern.boottime')) or [None, None])[1])
    return {
        'computerName': socket.gethostname(), 'manufacturer': 'Apple', 'model': model, 'family': name, 'sku': hw.get('model_number', ''),
        'serial': serial, 'serialValid': not BAD_SERIAL.match(serial or ''), 'formFactor': form, 'chassisTypes': [], 'hasBattery': form == 'laptop',
        'cpu': cpu, 'gpu': gpus,
        'ram': {'totalGB': round(sum(m['sizeGB'] for m in mods), 1) or (round(visible) if visible else 0), 'visibleGB': visible, 'slots': slots, 'modules': mods},
        'disks': mac_disks(),
        'os': {'caption': osn, 'version': run(['sw_vers', '-productVersion']).strip(), 'build': run(['sw_vers', '-buildVersion']).strip(), 'displayVersion': '',
               'arch': 'Apple Silicon (arm64)' if arm else 'Intel (x86_64)', 'installDate': '', 'lastBoot': time.strftime('%Y-%m-%d %H:%M', time.localtime(up)) if up else ''},
        'bios': {'manufacturer': 'Apple', 'version': hw.get('boot_rom_version', ''), 'date': '', 'uefi': True},
        'board': {'manufacturer': 'Apple', 'product': hw.get('model_number', '') or ident, 'serial': '', 'version': ''},
        'tpm': 'Secure Enclave' if arm else '', 'secureBoot': 'Démarrage sécurisé Apple' if arm else 'Inconnu', 'isAdmin': IS_ROOT, 'platform': 'mac',
        'mac': {'activationLock': mac_activation_lock(), 'identifier': ident}, 'limited': [] if IS_ROOT else ['températures', 'MDM'],
    }

def mac_battery_info():
    res = {'present': False, 'batteries': [], 'source': 'ioreg', 'runtimeFullMin': None, 'runtimeDesignMin': None, 'powerOnline': None, 'charging': None,
           'chargePercent': None, 'dischargeRateMW': 0, 'chargeRateMW': 0, 'voltageMV': None, 'critical': False, 'error': '', 'condition': ''}
    raw = run(['ioreg', '-rn', 'AppleSmartBattery', '-a'], 8)
    try:
        arr = plistlib.loads(raw.encode('utf-8')) if raw.strip() else []
    except Exception:
        arr = []
    b = arr[0] if isinstance(arr, list) and arr else (arr if isinstance(arr, dict) else None)
    if not b:
        return res
    sgn = lambda v: v - 2 ** 64 if isinstance(v, int) and v > 2 ** 63 else v
    volt = b.get('Voltage') or (b.get('BatteryData') or {}).get('Voltage') or 11400
    full_mah = b.get('AppleRawMaxCapacity') or (b.get('MaxCapacity') if (b.get('MaxCapacity') or 0) > 100 else None) or b.get('NominalChargeCapacity')
    design_mah = b.get('DesignCapacity') or (b.get('BatteryData') or {}).get('DesignCapacity')
    mwh = lambda mah: round(mah * volt / 1000) if mah else None
    res['present'] = True
    res['batteries'] = [{'id': b.get('DeviceName', ''), 'manufacturer': b.get('Manufacturer', '') or 'Apple', 'serial': b.get('BatterySerialNumber') or b.get('Serial', ''),
                         'chemistry': 'Li-ion', 'designMWh': mwh(design_mah), 'fullMWh': mwh(full_mah), 'cycles': b.get('CycleCount')}]
    cur = b.get('CurrentCapacity')
    res['chargePercent'] = cur if (cur is not None and cur <= 100 and (b.get('MaxCapacity') or 0) <= 100) else (round(b.get('AppleRawCurrentCapacity', 0) / full_mah * 100) if full_mah else None)
    res['charging'] = bool(b.get('IsCharging'))
    res['powerOnline'] = bool(b.get('ExternalConnected'))
    amp = sgn(b.get('InstantAmperage', b.get('Amperage', 0))) or 0
    if amp < 0:
        res['dischargeRateMW'] = round(-amp * volt / 1000)
    elif amp > 0:
        res['chargeRateMW'] = round(amp * volt / 1000)
    res['voltageMV'] = volt
    for e in sp('SPPowerDataType'):
        h = e.get('sppower_battery_health_info') or {}
        if h.get('sppower_battery_health'):
            res['condition'] = str(h['sppower_battery_health'])
            res['maxCapacityApple'] = h.get('sppower_battery_health_maximum_capacity', '')
    return res

def mac_storage_health():
    out = {'disks': [], 'predictFailure': [], 'volumes': [], 'error': '', 'smartUnavailable': False}
    have = bool(shutil.which('smartctl')) or bool(FAKECMD)
    for d in mac_disks():
        s = {}
        if have and d['id']:
            try:
                s = parse_smartctl(json.loads(run(['smartctl', '-j', '-a', d['id']], 25) or '{}'))
            except Exception:
                s = {}
        info = dict(d)
        info.update({k: s.get(k) for k in ('wear', 'temperature', 'temperatureMax', 'powerOnHours', 'readErrorsUncorrected', 'writeErrorsUncorrected', 'readErrorsTotal', 'startStop', 'powerCycles', 'unsafeShutdowns', 'writtenTB', 'mediaErrors', 'reallocated', 'pending')})
        if s.get('health') == 'Unhealthy' or d['health'] == 'Unhealthy':
            info['health'] = 'Unhealthy'
        info['reliability'] = bool(s.get('reliability'))
        info['operational'] = ''
        info['spindle'] = None
        out['disks'].append(info)
        out['predictFailure'].append({'instance': d['id'], 'predict': info['health'] == 'Unhealthy', 'reason': 0})
    for mp in ('/System/Volumes/Data', '/'):
        if os.path.isdir(mp):
            try:
                st = os.statvfs(mp)
                out['volumes'].append({'letter': mp, 'label': 'Macintosh HD', 'fs': 'APFS', 'sizeGB': round(st.f_blocks * st.f_frsize / 1024 ** 3, 1), 'freeGB': round(st.f_bavail * st.f_frsize / 1024 ** 3, 1)})
                break
            except Exception:
                pass
    if not out['disks']:
        out['error'] = 'Disque interne non identifié'
    return out

def mac_thermal():
    out = {'zones': [], 'sensors': [], 'fans': [], 'cpuLoad': None, 'cpuPerf': None, 'cpuMHz': None, 'source': [], 'pressure': ''}
    try:
        tot = sum(float(x) for x in run(['ps', '-A', '-o', '%cpu'], 5).split()[1:] if re.match(r'^[\d.]+$', x))
        out['cpuLoad'] = round(min(100, tot / max(1, int(sysctl('hw.logicalcpu') or 1))), 1)
    except Exception:
        pass
    if IS_ROOT or FAKECMD:
        pm = run(['powermetrics', '--samplers', 'smc,cpu_power', '-i', '300', '-n', '1'], 10)
        if not pm.strip():
            pm = run(['powermetrics', '--samplers', 'cpu_power,thermal', '-i', '300', '-n', '1'], 10)
        for lbl, rx in (('CPU', r'CPU die temperature:\s*([\d.]+)'), ('GPU', r'GPU die temperature:\s*([\d.]+)')):
            m = re.search(rx, pm)
            if m:
                out['sensors'].append({'name': f'{lbl} die', 'parent': 'smc', 'celsius': round(float(m.group(1)), 1)})
        for m in re.finditer(r'Fan:\s*([\d.]+)\s*rpm', pm):
            out['fans'].append({'name': f'Ventilateur {len(out["fans"]) + 1}', 'rpm': round(float(m.group(1)))})
        fr = [int(x) for x in re.findall(r'(?:HW active frequency|CPU \d+ frequency):\s*(\d+)\s*MHz', pm)]
        if fr:
            out['cpuMHz'] = max(fr)
        m = re.search(r'pressure level:\s*(\w+)', pm)
        if m:
            out['pressure'] = m.group(1)
        if pm.strip():
            out['source'].append('powermetrics')
    if not out['sensors'] and not out['pressure']:
        # sans droits administrateur (ou sans powermetrics) : limite de vitesse imposée par macOS pour cause de chaleur
        th = run(['pmset', '-g', 'therm'], 5)
        m = re.search(r'CPU_Speed_Limit\s*=\s*(\d+)', th)
        if m:
            lim = int(m.group(1))
            out['pressure'] = 'Nominal' if lim >= 100 else f'Bridé ({lim} % de la vitesse)'
            out['speedLimit'] = lim
            out['source'].append('pmset')
    if not STATE.get('therm_logged'):
        STATE['therm_logged'] = True
        log(f"Capteurs de temperature : {', '.join(out['source']) or 'aucun'}{'' if IS_ROOT else ' (sans droits administrateur : relancer et saisir le mot de passe du Mac)'}"
            f"{' - ' + str(len(out['sensors'])) + ' capteur(s)' if out['sensors'] else ''}")
    fmax = num(sysctl('hw.cpufrequency_max'))
    if out['cpuMHz'] and fmax:
        out['cpuPerf'] = round(out['cpuMHz'] / (fmax / 1e6) * 100)
    return out

def mac_ports():
    ports, cur = [], {}
    for line in run(['networksetup', '-listallhardwareports'], 8).splitlines():
        if line.startswith('Hardware Port:'):
            cur = {'port': line.split(':', 1)[1].strip()}; ports.append(cur)
        elif line.startswith('Device:') and cur is not None:
            cur['dev'] = line.split(':', 1)[1].strip()
        elif line.startswith('Ethernet Address:') and cur is not None:
            cur['mac'] = line.split(':', 1)[1].strip()
    return ports

def mac_network():
    out = {'adapters': [], 'wifi': {'present': False, 'enabled': False, 'connected': False, 'ssid': '', 'signal': None, 'networksVisible': None, 'radioOff': False, 'adapter': ''},
           'bluetooth': {'present': False, 'devices': [], 'service': ''}, 'ethernet': [], 'internet': False}
    for p in mac_ports():
        dev = p.get('dev')
        if not dev:
            continue
        ifc = run(['ifconfig', dev], 5)
        active = 'status: active' in ifc
        media = (re.search(r'media:\s*(.+)', ifc) or [None, ''])[1].strip()
        wifi = p['port'] in ('Wi-Fi', 'AirPort')
        if not wifi and re.search(r'Bluetooth|Thunderbolt Bridge|iPhone|iPad|VPN', p['port']):
            continue
        spd = (re.search(r'(\d+)base', media) or [None, ''])[1]
        info = {'name': dev, 'description': f"{p['port']} ({dev})", 'status': 'Up' if active else 'Disconnected', 'media': 'Connected' if active else 'Disconnected',
                'speed': f'{spd} Mbps' if spd else '', 'mac': p.get('mac', ''), 'type': 'wifi' if wifi else 'ethernet'}
        out['adapters'].append(info)
        if wifi:
            power = run(['networksetup', '-getairportpower', dev], 5)
            w = out['wifi']
            w.update({'present': True, 'adapter': info['description'], 'enabled': True, 'radioOff': power.strip().endswith('Off'), 'connected': active})
            for e in sp('SPAirPortDataType', 10):
                for itf in e.get('spairport_airport_interfaces', []) or []:
                    if itf.get('_name') != dev:
                        continue
                    curn = itf.get('spairport_current_network_information') or {}
                    if curn:
                        w['connected'] = True
                        w['ssid'] = curn.get('_name', '') if curn.get('_name') != '<redacted>' else '(masqué par macOS)'
                        dbm = re.match(r'(-?\d+)\s*dBm', str(curn.get('spairport_signal_noise', '')))
                        if dbm:
                            w['signal'] = max(0, min(100, 2 * (int(dbm.group(1)) + 100)))
                    others = itf.get('spairport_airport_other_local_wireless_networks')
                    if isinstance(others, list):
                        w['networksVisible'] = len(others) + (1 if curn else 0)
        else:
            out['ethernet'].append(info)
    for e in sp('SPBluetoothDataType', 10):
        cp = e.get('controller_properties')
        if cp:
            out['bluetooth']['present'] = True
            state = str(cp.get('controller_state', ''))
            out['bluetooth']['devices'].append({'name': cp.get('controller_chipset', 'Bluetooth'), 'status': 'OK' if 'on' in state else 'Off', 'error': 0 if 'on' in state else 22})
    for host in ('1.1.1.1', '8.8.8.8'):
        try:
            socket.create_connection((host, 53), 1.5).close(); out['internet'] = True; break
        except Exception:
            pass
    return out

def mac_activation():
    """Mac : verrouillage d'activation (Localiser / iCloud) et inscription MDM d'entreprise — indispensables avant revente."""
    enr = run(['profiles', 'status', '-type', 'enrollment'], 10)
    yes = lambda rx: (lambda m: None if not m else m.group(1).lower().startswith('yes'))(re.search(rx, enr, re.I))
    return {'mac': True, 'activationLock': mac_activation_lock(), 'mdm': yes(r'MDM enrollment:\s*(\w+)'), 'dep': yes(r'Enrolled via DEP:\s*(\w+)'),
            'raw': enr.strip()[:200]}

def mac_usb():
    devs = []
    for line in run(['ioreg', '-p', 'IOUSB', '-w0'], 6).splitlines():
        m = re.search(r'\+-o\s+(.+?)@[0-9a-f]+\s+<class (IOUSBHostDevice|IOUSBDevice), id (0x[0-9a-f]+)', line)
        if m and 'Root Hub' not in m.group(1) and 'Hub' not in m.group(1):
            devs.append({'id': m.group(3), 'name': m.group(1).strip(), 'class': ''})
    return {'devices': devs}

def mac_displays():
    out = []
    for g in sp('SPDisplaysDataType', 0):
        for d in g.get('spdisplays_ndrvs', []) or []:
            internal = d.get('spdisplays_connection_type') == 'spdisplays_internal'
            out.append({'instance': d.get('_spdisplays_displayID') or d.get('_name', ''), 'name': d.get('_name', ''),
                        'connection': 'Interne' if internal else 'Externe (HDMI / USB-C / Thunderbolt)', 'code': '', 'internal': internal, 'active': True})
    return {'displays': out}

def file_bench(job, folder):
    """Mesure du disque par un fichier temporaire, sans cache (Mac : F_NOCACHE)."""
    path = os.path.join(folder, f'izyos_bench_{uuid.uuid4().hex}')
    F_NOCACHE = 48
    try:
        import fcntl
        job['stage'] = 'write'
        fd = os.open(path, os.O_WRONLY | os.O_CREAT, 0o600)
        try: fcntl.fcntl(fd, F_NOCACHE, 1)
        except Exception: pass
        buf = os.urandom(8 * 1024 * 1024)
        t = time.perf_counter(); total = 0
        while time.perf_counter() - t < 5 and total < 2 * 1024 ** 3:
            total += os.write(fd, buf)
        os.fsync(fd); os.close(fd)
        job['res']['writeMBs'] = round(total / 1024 / 1024 / (time.perf_counter() - t), 1)
        job['stage'] = 'read'
        fd = os.open(path, os.O_RDONLY)
        try: fcntl.fcntl(fd, F_NOCACHE, 1)
        except Exception: pass
        t = time.perf_counter(); rtot = 0
        while True:
            k = len(os.read(fd, 8 * 1024 * 1024))
            if k <= 0:
                break
            rtot += k
        job['res']['readMBs'] = round(rtot / 1024 / 1024 / max(0.001, time.perf_counter() - t), 1)
        job['stage'] = 'random'
        t = time.perf_counter(); cnt = 0
        while time.perf_counter() - t < 3:
            os.lseek(fd, random.randrange(0, max(1, total // 4096 - 1)) * 4096, os.SEEK_SET); os.read(fd, 4096); cnt += 1
        os.close(fd)
        job['res']['randomReadMBs'] = round(cnt * 4096 / 1024 / 1024 / (time.perf_counter() - t), 1)
    except Exception as e:
        job['res']['raw'] = f'mesure disque : {e}'
    finally:
        try: os.remove(path)
        except Exception: pass

# ------------------------------------------------------------------ serveur HTTP

MIME = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'}

class Handler(BaseHTTPRequestHandler):
    server_version = 'IzyosDiag'
    timeout = 30

    def log_message(self, *a):
        pass

    def send(self, body, ct='application/json; charset=utf-8', code=200, headers=None):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ct)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except Exception:
            pass

    def j(self, obj, code=200, headers=None):
        self.send(json.dumps(obj, ensure_ascii=False), code=code, headers=headers)

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        return self.rfile.read(n) if n else b''

    def file(self, root, rel):
        rel = unquote(rel).lstrip('/')
        if '..' in rel.split('/'):
            return self.send('Interdit', 'text/plain', 403)
        f = os.path.join(root, rel)
        if not os.path.isfile(f):
            return self.send('Introuvable', 'text/plain', 404)
        with open(f, 'rb') as fh:
            self.send(fh.read(), MIME.get(os.path.splitext(f)[1].lower(), 'application/octet-stream'))

    def authed(self):
        return f'izyos={TOKEN}' in (self.headers.get('Cookie') or '').replace(' ', '')

    def do_GET(self):
        self.route('GET')

    def do_POST(self):
        self.route('POST')

    def do_DELETE(self):
        self.route('DELETE')

    def route(self, method):
        STATE['last_ui'] = time.time()
        u = urlparse(self.path)
        path = u.path
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if path != '/api/bye':
            STATE['bye_at'] = None
        if len(STATE.setdefault('paths', [])) < 40:
            STATE['paths'].append(f'{method} {path}')
        try:
            if path in ('/', '/index.html'):
                return self.file(WWW, 'index.html')
            if path == '/js/changelog.js':
                return self.send(changelog_js(PLATFORM), 'application/javascript; charset=utf-8')
            is_data = path.startswith('/data/')
            if not is_data and not path.startswith('/api/'):
                return self.file(WWW, path)
            if path == '/api/bye':
                STATE['bye_at'] = time.time(); return self.j({'ok': True})
            if path == '/api/clientlog':                       # erreurs JavaScript de la fenêtre → journal
                n = int(self.headers.get('Content-Length') or 0)
                if 0 < n < 8000:
                    log('Interface : ' + self.rfile.read(n).decode('utf-8', 'replace')[:600], 'yellow')
                return self.j({'ok': True})
            if path == '/api/debug/mem':
                return self.j({'mb': process_mb(), 'threads': thread_dump(), 'jobs': len(JOBS)})
            if path == '/api/ping':
                return self.j({'ok': True, 'version': VERSION, 'date': DATE})
            if path == '/api/session':
                STATE['ui_config'] = True                    # interface chargée (écran de connexion affiché)
                return self.j({'authenticated': self.authed()})
            if path == '/api/login':
                try:
                    pw = json.loads(self.body() or b'{}').get('password') or ''
                except Exception:
                    pw = ''
                if pw and pw_hash(pw) == stored_pw_hash():
                    return self.j({'ok': True}, headers={'Set-Cookie': f'izyos={TOKEN}; Path=/; HttpOnly; SameSite=Strict'})
                time.sleep(1.2)
                return self.j({'ok': False, 'error': 'Mot de passe incorrect'}, 401)
            if path == '/api/logout':
                return self.j({'ok': True}, headers={'Set-Cookie': 'izyos=; Path=/; Max-Age=0'})
            if not self.authed():
                return self.j({'error': 'Authentification requise', 'auth': True}, 401)
            if is_data:
                return self.file(DATA_DIR, path[6:])
            return self.api(path, method, q)
        except Exception as e:
            log(f'Erreur {path} : {e}', 'red')
            try:
                self.j({'error': str(e)}, 500)
            except Exception:
                pass

    # ---- flux en direct (Server-Sent Events) : les mesures arrivent dès qu'elles sont prises
    def sse_open(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()

    def sse(self, data=None, event=None, eid=None, comment=None):
        if comment is not None:
            msg = f': {comment}\n\n'
        else:
            msg = (f'id: {eid}\n' if eid is not None else '') + (f'event: {event}\n' if event else '') + 'data: ' + json.dumps(data, ensure_ascii=False) + '\n\n'
        self.wfile.write(msg.encode('utf-8'))
        self.wfile.flush()

    def stream_cooling(self, since):
        c = STATE.get('cooling')
        self.sse_open()
        try:
            if not c:
                return self.sse({'state': 'none'}, event='end')
            self.sse(c.info(), event='info')
            while True:
                new = c.wait_new(since, 2.0)
                c.last_client = STATE['last_ui'] = time.time()
                for smp in new:
                    self.sse(smp, eid=smp['i'])
                since += len(new)
                if c.state != 'running' and since >= len(c.samples):
                    return self.sse(c.info(), event='end')
                if not new:
                    self.sse(comment='attente')
        except (BrokenPipeError, ConnectionError, OSError):
            return

    def stream_power(self):
        reader = read_power
        self.sse_open()
        last, last_at = None, 0
        try:
            while STATE['running']:
                try:
                    p = reader()
                except Exception as e:
                    p = {'error': str(e)}
                STATE['last_ui'] = time.time()
                txt = json.dumps(p, sort_keys=True)
                if txt != last or time.time() - last_at > 5:
                    self.sse(p); last, last_at = txt, time.time()
                else:
                    self.sse(comment='ok')
                time.sleep(0.5)
        except (BrokenPipeError, ConnectionError, OSError):
            return

    def api_windows(self, path, method, q):
        """Routes de mesure Windows : collecteur PowerShell. Les autres routes sont communes."""
        from . import windows
        if path == '/api/power':
            return self.j(read_power())
        simple = {'/api/system': 'Get-SystemInfo', '/api/battery': 'Get-BatteryInfo',
                  '/api/security': 'Get-SecurityInfo', '/api/updates': 'Get-UpdatesInfo', '/api/storage': 'Get-StorageHealth',
                  '/api/thermal': 'Get-Thermal', '/api/network': 'Get-NetworkInfo', '/api/devices': 'Get-DeviceErrors',
                  '/api/activation': 'Get-Activation', '/api/memtest': 'Get-MemTest', '/api/usb': 'Get-UsbSnapshot',
                  '/api/displays': 'Get-Displays', '/api/ethernet': 'Get-EthernetAdapters'}
        if path in simple:
            return self.j(WIN.call(simple[path]))
        if path == '/api/brightness':
            if method == 'POST':
                return self.j(WIN.call('Set-Brightness', Level=int(q.get('level', 50))))
            return self.j(WIN.call('Get-Brightness'))
        if path == '/api/lhm':
            if method == 'POST':
                return self.j(WIN.call('Start-LhmInstall' if q.get('action') == 'install' else 'Start-Lhm'))
            return self.j(WIN.call('Get-LhmStatus'))
        if path == '/api/memtest/schedule':
            try:
                windows.schedule_memtest(); return self.j({'ok': True})
            except Exception as e:
                return self.j({'ok': False, 'error': str(e)})
        if path == '/api/netup':
            return self.j({'up': isdir_timeout(DATA_DIR, 3)})
        if path == '/api/bench/start':
            return self.j(start_job('bench', win_bench_worker))
        if path == '/api/job' and q.get('id', '') not in JOBS:
            return self.j(WIN.call('Get-JobStatus', Id=q.get('id', '')))
        if path == '/api/open':
            what, root = q.get('what'), kind_root(q)
            target = None
            if what == 'printable':                      # version imprimable : ouverte dans le navigateur du PC
                what, target = 'file', os.path.join(report_tmp_dir(find_browser()), os.path.basename(q.get('f', '')))
            elif what == 'reports':
                target = os.path.join(root, 'reports')
            elif what == 'data':
                target = DATA_DIR
            elif what == 'file':
                n = safe_name(q.get('name', ''))
                target = os.path.join(root, 'reports', n) if n else None
            try:
                windows.open_target(what, target); return self.j({'ok': True})
            except Exception as e:
                return self.j({'ok': False, 'error': str(e)})
        return self.api(path, method, q, common_only=True)

    def api(self, path, method, q, common_only=False):
        if path == '/api/password':
            try:
                jb = json.loads(self.body() or b'{}')
            except Exception:
                jb = {}
            if pw_hash(str(jb.get('old', ''))) != stored_pw_hash():
                return self.j({'ok': False, 'error': 'Mot de passe actuel incorrect'}, 400)
            if len(str(jb.get('new', ''))) < 6:
                return self.j({'ok': False, 'error': 'Le nouveau mot de passe doit contenir au moins 6 caracteres'}, 400)
            write_file(os.path.join(DATA_DIR, 'auth.json'), json.dumps({'hash': pw_hash(str(jb['new']))}))
            return self.j({'ok': True})
        if path == '/api/config':
            if method == 'POST':
                try:
                    d = str(json.loads(self.body() or b'{}').get('dataDir') or '').strip()
                except Exception:
                    d = ''
                if not d:
                    return self.j({'ok': False, 'error': 'Chemin vide'}, 400)
                if not IS_WIN and not d.startswith('/'):
                    return self.j({'ok': False, 'error': f"Indiquez un chemin absolu (ex. {'/Volumes/diagnostics' if IS_MAC else '/mnt/nas/diagnostics'}) : le partage doit être monté."}, 400)
                try:
                    makedirs(d)
                    probe = os.path.join(d, '.izyos_test'); open(probe, 'w').write('ok'); os.remove(probe)
                except Exception as e:
                    return self.j({'ok': False, 'error': f'Dossier inaccessible en écriture : {e}'}, 400)
                cfg = read_json(LOCAL_CFG) or read_json(paths.LEGACY_CONFIG) or {}
                cfg[CFG_KEY] = d                        # les chemins des autres systèmes sont conservés
                write_file(LOCAL_CFG, json.dumps(cfg, ensure_ascii=False, indent=1))
                init_data_dir()
                return self.j({'ok': True, 'dataDir': DATA_DIR})
            STATE['ui_config'] = True
            return self.j({'version': VERSION, 'date': DATE, 'platform': PLATFORM, 'dataWarning': STATE['data_warning'], 'port': STATE['port'],
                           'dataDir': DATA_DIR, 'appRoot': APP_ROOT, 'isAdmin': IS_ROOT, 'browser': find_browser() or '', 'computerName': socket.gethostname(),
                           'ps': f'Python {platform.python_version()}', 'os': os_caption(), 'native': bool(STATE.get('native'))})
        if path == '/api/settings':
            f = os.path.join(DATA_DIR, 'settings.json')
            if method == 'POST':
                write_file(f, self.body()); return self.j({'ok': True})
            return self.send(open(f, 'rb').read() if os.path.exists(f) else b'null')
        if IS_WIN and not common_only:
            return self.api_windows(path, method, q)
        if IS_MAC:
            simple = {'/api/system': mac_system_info, '/api/battery': mac_battery_info, '/api/storage': mac_storage_health, '/api/thermal': mac_thermal,
                      '/api/network': mac_network, '/api/devices': lambda: {'errors': [], 'total': 0, 'na': True}, '/api/activation': mac_activation,
                      '/api/memtest': lambda: {'found': False, 'unsupported': True, 'mac': True, 'ok': None, 'date': '', 'message': 'Sur Mac : Diagnostics Apple au démarrage (touche D, ou bouton marche maintenu sur Apple Silicon).'},
                      '/api/usb': mac_usb, '/api/displays': mac_displays, '/api/ethernet': lambda: {'adapters': mac_network()['ethernet']}}
        else:
            simple = {'/api/system': system_info, '/api/battery': battery_info, '/api/storage': storage_health, '/api/thermal': thermal,
                      '/api/network': network, '/api/devices': devices, '/api/activation': activation, '/api/memtest': memtest,
                      '/api/usb': usb_snapshot, '/api/displays': displays, '/api/ethernet': ethernet}
        simple.update({'/api/power': read_power, '/api/security': security_info, '/api/updates': updates_info,
                       '/api/netup': lambda: {'up': isdir_timeout(DATA_DIR, 3)},
                       '/api/lhm': lambda: {'installed': False, 'running': False, 'startedByApp': False, 'isAdmin': IS_ROOT, 'na': True}})
        if path in simple and not common_only:
            return self.j(simple[path]())
        if path == '/api/memtest/schedule':
            return self.j({'ok': False, 'error': 'Sur Mac : Diagnostics Apple au redémarrage (touche D).' if IS_MAC else 'Sous Linux : redémarrez et choisissez memtest86+ dans le menu de démarrage (GRUB).'})
        if path == '/api/brightness':
            if IS_MAC:
                return self.j({'supported': False, 'current': None} if method != 'POST' else {'ok': False, 'error': 'Réglage manuel sur Mac (touches F1 / F2)'})
            if method == 'POST':
                return self.j(set_brightness(int(q.get('level', 50))))
            return self.j(get_brightness())
        if path == '/api/bench/start':
            return self.j(start_bench())
        if path == '/api/events':
            return self.j(events_info())
        if path == '/api/panels':
            return self.j(panels_info())
        if path == '/api/special':
            return self.j(special_devices())
        if path == '/api/surface':
            tg = surface_targets()
            if not tg:
                return self.j({'error': 'aucun disque interne trouvé'}, 400)
            return self.j(start_job('surface', lambda job: labo.disk_surface(job, tg, int(q.get('samples', 200)))))
        if path == '/api/stability':
            return self.j(start_job('stab', lambda job: labo.stability(job, max(30, min(1800, int(q.get('seconds', 300)))))))
        if path == '/api/job/cancel':
            j = JOBS.get(q.get('id', ''))
            if j:
                j['cancel'] = True
            return self.j({'ok': bool(j)})
        if path == '/api/usbvolumes':
            if IS_WIN:
                return self.j(WIN.call('Get-RemovableVolumes'))
            if IS_MAC:
                return self.j({'volumes': [{'letter': os.path.join('/Volumes', v), 'label': v} for v in os.listdir('/Volumes') if os.path.ismount(os.path.join('/Volumes', v)) and v != 'Macintosh HD']})
            return self.j({'volumes': [], 'na': True})
        if path == '/api/usbspeed':
            return self.j(start_job('usb', lambda job: usb_speed(job, q.get('target', ''))))
        if path == '/api/cpubench':
            return self.j(start_job('cpu', lambda job: job['res'].update(labo.cpu_bench(4, lambda st: job.__setitem__('stage', st)))))
        if path == '/api/ramtest':
            return self.j(start_job('ram', lambda job: labo.ram_test(job, int(q.get('mb', 2048)))))
        if path == '/api/cooling/start':
            return self.j(cooling_start(int(q.get('seconds', 60))))
        if path == '/api/cooling/stop':
            c = STATE.get('cooling')
            if c:
                c.stop()
            return self.j(c.info() if c else {'state': 'none'})
        if path == '/api/cooling/info':
            c = STATE.get('cooling')
            return self.j(c.info() if c else {'state': 'none'})
        if path == '/api/cooling/stream':
            return self.stream_cooling(int(self.headers.get('Last-Event-ID') or q.get('since') or 0) + (1 if self.headers.get('Last-Event-ID') else 0))
        if path == '/api/power/stream':
            return self.stream_power()
        if path == '/api/job':
            j = JOBS.get(q.get('id', ''))
            if not j:
                return self.j({'done': True, 'ok': False, 'error': 'Tache inconnue (moteur redemarre ?)'}, 404)
            if j['type'] == 'pdf':
                st = pdf_status(j)
            else:
                st = {'done': j['done'], 'elapsed': round(time.time() - j['started']), 'stage': j['stage'], 'progress': j.get('progress')}
                if j['done'] or j['type'] in ('stab', 'surface'):   # suivi en direct
                    st.update(j['res'])
            if st.get('done'):
                JOBS.pop(q['id'], None)
            return self.j(st)
        if path == '/api/diags':
            parts = []
            for dd in (os.path.join(DATA_DIR, 'diagnostics'), os.path.join(DATA_DIR, 'reparations-clients', 'diagnostics'), os.path.join(DATA_DIR, 'tests-diag', 'diagnostics')):
                for f in glob.glob(os.path.join(dd, '*.summary.json')):
                    try:
                        t = open(f, 'r', encoding='utf-8-sig').read().strip()
                        if t.startswith('{'):
                            parts.append(t)
                    except Exception:
                        pass
            return self.send('[' + ','.join(parts) + ']')
        iid = q.get('id', '')
        if path in ('/api/diag', '/api/diag/summary', '/api/diag/delete', '/api/photo', '/api/report') and not SAFE_ID.match(iid):
            return self.j({'error': 'id invalide'}, 400)
        root = kind_root(q)
        if path == '/api/diag':
            f = os.path.join(root, 'diagnostics', iid + '.json')
            if method == 'POST':
                write_file(f, self.body()); return self.j({'ok': True})
            if os.path.exists(f):
                return self.send(open(f, 'rb').read())
            return self.j({'error': 'introuvable'}, 404)
        if path == '/api/diag/summary':
            write_file(os.path.join(root, 'diagnostics', iid + '.summary.json'), self.body()); return self.j({'ok': True})
        if path == '/api/diag/delete':
            for f in (iid + '.json', iid + '.summary.json'):
                p = os.path.join(root, 'diagnostics', f)
                if os.path.exists(p):
                    os.remove(p)
            shutil.rmtree(os.path.join(root, 'photos', iid), ignore_errors=True)
            return self.j({'ok': True})
        if path == '/api/photo':
            d = os.path.join(root, 'photos', iid)
            if q.get('delete') or method == 'DELETE':
                n = safe_name(q.get('name', ''))
                if n and os.path.exists(os.path.join(d, n)):
                    os.remove(os.path.join(d, n))
                return self.j({'ok': True})
            name = time.strftime('%Y%m%d_%H%M%S_') + f'{int(time.time() * 1000) % 1000:03d}.jpg'
            write_file(os.path.join(d, name), self.body())
            return self.j({'ok': True, 'file': name, 'url': f'/data/{kind_prefix(q)}photos/{iid}/{name}'})
        if path == '/api/logo':
            if method == 'POST':
                write_file(os.path.join(DATA_DIR, 'logo.png'), self.body()); return self.j({'ok': True})
            return self.j({'exists': os.path.exists(os.path.join(DATA_DIR, 'logo.png'))})
        if path == '/api/report':
            return self.j(start_report(q, self.body().decode('utf-8', 'replace')))
        if path == '/api/printable':
            f = q.get('f', '')
            if not re.match(r'^izyos_rapport_[0-9a-f]{32}\.html$', f):
                return self.j({'error': 'fichier invalide'}, 400)
            return self.file(report_tmp_dir(find_browser()), f)
        if path == '/api/open':
            what = q.get('what')
            target = None
            if what == 'reports':
                target = os.path.join(root, 'reports')
            elif what == 'data':
                target = DATA_DIR
            elif what == 'file':
                n = safe_name(q.get('name', ''))
                target = os.path.join(root, 'reports', n) if n else None
            elif what in ('sound', 'bluetooth') and IS_MAC:
                pane = 'com.apple.Sound-Settings.extension' if what == 'sound' else 'com.apple.BluetoothSettings'
                subprocess.Popen(as_owner(['open', f'x-apple.systempreferences:{pane}']), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return self.j({'ok': True})
            elif what in ('sound', 'bluetooth'):
                for c in ([['gnome-control-center', what]] + ([['pavucontrol']] if what == 'sound' else [['blueman-manager']])):
                    if shutil.which(c[0]):
                        subprocess.Popen(as_owner(c), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); break
                return self.j({'ok': True})
            opener = 'open' if IS_MAC else 'xdg-open'
            if target and os.path.exists(target) and shutil.which(opener):
                subprocess.Popen(as_owner([opener, target]), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return self.j({'ok': True})
        if path == '/api/shutdown':
            STATE['running'] = False
            return self.j({'ok': True})
        return self.j({'error': f'Route inconnue : {path}'}, 404)

# ------------------------------------------------------------------ profil navigateur (caméra / micro autorisés)

# ------------------------------------------------------------------ 1.7 : chargeur, BIOS & verrouillages, mises à jour

POWER_HIST = []


def with_charge_estimate(p):
    """Certains PC (HP notamment) ne donnent pas la puissance de charge (0 W) : on l'estime d'après la capacité restante
    qui augmente (moyenne glissante sur 2 minutes, disponible après ~30 s de charge)."""
    if not isinstance(p, dict):
        return p
    now = time.time()
    if not p.get('powerOnline') or not p.get('remainingMWh'):
        POWER_HIST.clear()
        return p
    POWER_HIST.append((now, float(p['remainingMWh'])))
    while POWER_HIST and now - POWER_HIST[0][0] > 120:
        POWER_HIST.pop(0)
    if not (p.get('chargeRateW') or 0) > 0 and len(POWER_HIST) >= 2:
        (t0, c0), (t1, c1) = POWER_HIST[0], POWER_HIST[-1]
        if t1 - t0 >= 30 and c1 > c0:
            p['chargeRateW'] = round((c1 - c0) / ((t1 - t0) / 3600) / 1000, 1)
            p['chargeRateEstimated'] = True
    return p


def read_power():
    return with_charge_estimate(WIN.call('Get-PowerState') if IS_WIN else power_state())


def start_job(kind, fn):
    """Tâche de fond du moteur, suivie par /api/job."""
    jid = kind + uuid.uuid4().hex[:10]
    job = {'type': kind, 'started': time.time(), 'stage': '', 'done': False, 'res': {}, 'progress': None}

    def w():
        try:
            fn(job)
        except Exception as e:
            job['res']['error'] = str(e)
            log(f'Tâche {kind} : {e}', 'yellow')
        finally:
            job['done'] = True
    threading.Thread(target=w, daemon=True).start()
    JOBS[jid] = job
    return {'job': jid}


def win_bench_worker(job):
    """Windows : mémoire et disque par winsat (comme en 1.x) ; mesure de secours par le moteur si winsat échoue."""
    res = job['res']
    res.update({'memMBs': None, 'readMBs': None, 'writeMBs': None, 'randomReadMBs': None, 'raw': ''})
    try:
        jid = WIN.call('Start-BenchJob')['job']
        t0 = time.time()
        while time.time() - t0 < 260:
            st = WIN.call('Get-JobStatus', Id=jid)
            job['stage'] = st.get('stage') or job['stage']
            if st.get('done'):
                for k in ('memMBs', 'readMBs', 'writeMBs', 'randomReadMBs', 'raw', 'drive'):
                    if st.get(k) is not None:
                        res[k] = st[k]
                break
            time.sleep(1.5)
    except Exception as e:
        res['raw'] = f'winsat : {e}'
    if res.get('memMBs') is None:
        job['stage'] = 'mem'
        try:
            res['memMBs'] = labo.mem_copy_bench()
        except Exception:
            pass
    if res.get('readMBs') is None:
        log(f"winsat sans résultat ({(res.get('raw') or '')[:80]}) : mesure disque par le moteur.", 'yellow')
        labo.win_file_bench(job, tempfile.gettempdir())


def cooling_start(seconds):
    old = STATE.get('cooling')
    if old and old.state == 'running':
        old.stop()
    if IS_WIN:
        rt, rp = (lambda: WIN.call('Get-Thermal')), read_power
    else:
        rt, rp = (mac_thermal if IS_MAC else thermal), read_power
    seconds = max(10, min(900, seconds))
    c = labo.Cooling(rt, rp, log, charge_s=seconds, rest_s=int(os.environ.get('IZYOS_COOL_REST', 15)),
                     cool_s=int(os.environ.get('IZYOS_COOL_AFTER', 30))).start()
    STATE['cooling'] = c
    log(f"Test de chauffe : repos {c.plan[0][1]} s, charge {seconds} s, refroidissement {c.plan[2][1]} s.")
    return c.info()


# ------------------------------------------------------------------ diagnostic approfondi (2.7)

def events_info():
    if IS_WIN:
        return WIN.call('Get-EventHistory')
    if IS_MAC:
        return {'na': True}
    o = {'days': 30, 'bsod': 0, 'unexpected': 0, 'wheaFatal': 0, 'wheaCorrected': 0, 'diskErrors': 0, 'ntfs': 0, 'gpuResets': 0,
         'appCrashes': 0, 'minidumps': 0, 'items': [], 'error': '', 'platform': 'linux'}
    out = run(['journalctl', '-k', '--since', '30 days ago', '-p', '4', '-o', 'short-iso', '--no-pager'], 30)
    if not out:
        o['error'] = 'journal système non lisible (droits administrateur ?)'
        return o
    for line in out.splitlines():
        kind = None
        if re.search(r'Machine check|mce: \[Hardware Error\]|Hardware Error', line):
            kind = 'whea-c' if re.search(r'corrected', line, re.I) else 'whea'
        elif re.search(r'I/O error|critical medium error|ata\d+.*(failed command|error)|nvme.*(timeout|reset controller)', line, re.I):
            kind = 'disk'
        elif re.search(r'GPU has fallen|ring .* timeout|NVRM: Xid|i915.*GPU HANG', line, re.I):
            kind = 'gpu'
        elif re.search(r'EXT4-fs error|BTRFS error|XFS.*corruption', line, re.I):
            kind = 'ntfs'
        if not kind:
            continue
        key = {'whea': 'wheaFatal', 'whea-c': 'wheaCorrected', 'disk': 'diskErrors', 'gpu': 'gpuResets', 'ntfs': 'ntfs'}[kind]
        o[key] += 1
        if len(o['items']) < 40 and o[key] <= 5:
            o['items'].append({'kind': kind, 'date': line[:19], 'text': line[line.find(': ', 20) + 2:][:160] if ': ' in line[20:] else line[:160]})
    o['items'].sort(key=lambda x: x['date'], reverse=True)
    return o


def panels_info():
    out = []
    if IS_WIN:
        import base64
        for p in (WIN.call('Get-PanelEdid') or {}).get('panels') or []:
            e = labo.parse_edid(base64.b64decode(p['edid'])) if p.get('edid') else None
            if e:
                e['internal'] = bool(p.get('internal'))
                out.append(e)
    elif not IS_MAC:
        for f in sorted(glob.glob(os.path.join(SYS + '/sys/class/drm', '*', 'edid'))):
            try:
                b = open(f, 'rb').read()
            except Exception:
                continue
            e = labo.parse_edid(b)
            if e:
                conn = os.path.basename(os.path.dirname(f))
                e['internal'] = bool(re.search(r'eDP|LVDS|DSI', conn))
                e['connector'] = re.sub(r'^card\d+-', '', conn)
                out.append(e)
    return {'panels': out}


def special_devices():
    if IS_WIN:
        return WIN.call('Get-SpecialDevices')
    devs = []
    if not IS_MAC:
        for line in run(['lsusb']).splitlines():
            m = re.search(r'ID \w{4}:\w{4} (.+)$', line)
            name = m.group(1) if m else line
            for rx, kind in ((r'fingerprint|validity|synaptics.*(FS|fp)|goodix|elan.*(fp|finger)|egis', 'Lecteur d\'empreintes'),
                             (r'smart ?card|ccid|O2 Micro|Alcor.*card', 'Lecteur de cartes à puce'),
                             (r'\bNFC\b', 'NFC'), (r'WWAN|LTE|Mobile Broadband|Sierra Wireless|Quectel|Fibocom', 'Modem 4G / 5G')):
                if re.search(rx, name, re.I):
                    devs.append({'kind': kind, 'name': name.strip(), 'cls': 'USB', 'status': 'OK', 'ok': True})
                    break
    return {'devices': devs}


def surface_targets():
    t = []
    if IS_WIN:
        for d in (WIN.call('Get-StorageHealth') or {}).get('disks') or []:
            if (d.get('bus') or '').upper() not in ('USB', 'SD', 'MMC', 'FILE BACKED VIRTUAL', 'ISCSI') and d.get('id') not in (None, ''):
                t.append({'name': f"{d.get('model') or 'Disque'} ({d.get('sizeGB')} Go)", 'path': rf"\\.\PhysicalDrive{d['id']}", 'type': d.get('mediaType', '')})
    elif IS_MAC:
        try:
            pl = plistlib.loads(run(['diskutil', 'list', '-plist', 'internal', 'physical']).encode())
            for n in pl.get('WholeDisks', []):
                t.append({'name': n, 'path': f'/dev/r{n}', 'type': ''})
        except Exception:
            pass
    else:
        for d in lsblk_disks():
            if not d.get('removable') and d.get('bus') not in ('USB', 'MMC') and (d.get('sizeGB') or 0) >= 1:
                t.append({'name': f"{d.get('model') or d['id']} ({d.get('sizeGB')} Go)", 'path': f"/dev/{d['id']}", 'type': d.get('mediaType', '')})
    return t


def usb_speed(job, target):
    """Vitesse réelle d'un port USB : écriture puis lecture d'un fichier temporaire sur la clé de test (supprimé ensuite)."""
    job['res'].update({'readMBs': None, 'writeMBs': None, 'target': target})
    if IS_WIN:
        labo.win_file_bench(job, target.rstrip('\\') + '\\', max_bytes=256 * 1048576)
    elif IS_MAC:
        file_bench(job, target)


def os_caption():
    if IS_WIN:
        try:
            return WIN.call('Get-OsCaption')
        except Exception:
            return 'Windows'
    if IS_MAC:
        return (run(['sw_vers', '-productName']).strip() + ' ' + run(['sw_vers', '-productVersion']).strip()).strip()
    return os_info()['caption']

def power_state():
    b = mac_battery_info() if IS_MAC else battery_info()
    if not b.get('present'):
        return {'present': False}
    return {'present': True, 'powerOnline': b.get('powerOnline'), 'charging': b.get('charging'),
            'discharging': (b.get('powerOnline') is False) or (b.get('dischargeRateMW') or 0) > 0, 'percent': b.get('chargePercent'),
            'chargeRateW': round((b.get('chargeRateMW') or 0) / 1000, 1), 'dischargeRateW': round((b.get('dischargeRateMW') or 0) / 1000, 1),
            'voltageV': round(b['voltageMV'] / 1000, 2) if b.get('voltageMV') else None,
            'fullChargeMWh': sum(x.get('fullMWh') or 0 for x in b.get('batteries', [])) or None,
            'remainingMWh': round(sum(x.get('fullMWh') or 0 for x in b.get('batteries', [])) * (b.get('chargePercent') or 0) / 100) or None}

def _vendor():
    m = (dmi('sys_vendor') or '').upper()
    return 'HP' if ('HP' in m or 'HEWLETT' in m) else 'Lenovo' if 'LENOVO' in m else 'Dell' if 'DELL' in m else (dmi('sys_vendor') or '')

def security_info():
    o = {'platform': PLATFORM, 'isAdmin': IS_ROOT, 'vendor': 'Apple' if IS_MAC else _vendor(), 'secureBoot': 'unknown', 'uefi': None, 'tpm': '',
         'biosPassword': {'state': 'unknown', 'items': [], 'source': ''}, 'antitheft': {'state': 'unknown', 'items': [], 'source': '', 'agent': False},
         'autopilot': {'assigned': False, 'tenant': ''}, 'mdm': {'enrolled': False, 'providers': []},
         'join': {'azure': False, 'domain': False, 'domainName': '', 'tenant': ''}, 'bitlocker': {'protection': None, 'encryption': None, 'percent': None},
         'encryption': {'name': 'FileVault' if IS_MAC else 'LUKS', 'on': None}, 'extra': []}
    if IS_MAC:
        hw = (sp('SPHardwareDataType') or [{}])[0]
        arm = platform.machine() == 'arm64' or 'chip_type' in hw
        o['uefi'] = True; o['tpm'] = 'Secure Enclave' if arm else ''
        o['secureBoot'] = 'on' if arm else 'unknown'
        fw = run(['firmwarepasswd', '-check'], 8) if IS_ROOT and not arm else ''
        if 'Password Enabled: Yes' in fw:
            o['biosPassword'] = {'state': 'set', 'items': ['Mot de passe du programme interne'], 'source': 'firmwarepasswd'}
        elif 'Password Enabled: No' in fw:
            o['biosPassword'] = {'state': 'none', 'items': [], 'source': 'firmwarepasswd'}
        elif arm:
            o['biosPassword'] = {'state': 'none', 'items': [], 'source': 'Apple Silicon (pas de mot de passe programme interne)'}
        act = mac_activation()
        if act.get('activationLock') is True:
            o['antitheft'] = {'state': 'on', 'items': ['Verrouillage d\'activation (Localiser / iCloud)'], 'source': 'macOS', 'agent': False}
        elif act.get('activationLock') is False:
            o['antitheft'] = {'state': 'off', 'items': ['Verrouillage d\'activation désactivé'], 'source': 'macOS', 'agent': False}
        if act.get('mdm') or act.get('dep'):
            o['mdm'] = {'enrolled': True, 'providers': ['DEP / Apple Business Manager' if act.get('dep') else 'MDM']}
        fv = run(['fdesetup', 'status'], 8)
        o['encryption']['on'] = True if 'is On' in fv else False if 'is Off' in fv else None
        sip = run(['csrutil', 'status'], 5)
        if 'disabled' in sip.lower():
            o['extra'].append('Protection de l\'intégrité du système (SIP) désactivée')
        return o
    uefi = os.path.isdir(SYS + '/sys/firmware/efi')
    o['uefi'] = uefi
    sb = secure_boot(uefi)
    o['secureBoot'] = {'Active': 'on', 'Desactive': 'off', 'Non supporte / BIOS Legacy': 'legacy'}.get(sb, 'unknown')
    o['tpm'] = {'2': '2.0', '1': '1.2'}.get(rd('/sys/class/tpm/tpm0/tpm_version_major') or '', '')
    # chiffrement du disque (LUKS)
    lb = run(['lsblk', '-J', '-o', 'NAME,FSTYPE,MOUNTPOINT'], 8)
    try:
        o['encryption']['on'] = 'crypto_LUKS' in lb
    except Exception:
        pass
    # rattachement à un domaine (realmd / sssd)
    rl = run(['realm', 'list'], 5)
    m = re.search(r'^(\S+)\s*$', rl, re.M)
    if 'configured:' in rl and m:
        o['join'] = {'azure': False, 'domain': True, 'domainName': m.group(1), 'tenant': ''}
    return o

def _supported_mac(ver):
    try:
        major = int(str(ver).split('.')[0])
    except Exception:
        return None
    # macOS 27 (2026), 26 Tahoe (2025) et 15 Sequoia reçoivent encore des correctifs de sécurité
    return major >= 15

MACOS_NAMES = {'27': 'Golden Gate', '26': 'Tahoe', '15': 'Sequoia', '14': 'Sonoma', '13': 'Ventura', '12': 'Monterey',
               '11': 'Big Sur', '10.15': 'Catalina', '10.14': 'Mojave', '10.13': 'High Sierra', '10.12': 'Sierra', '10.11': 'El Capitan'}
# Dernière version officielle de macOS par modèle Intel (identifiant « MacBookPro15,1 ») ; tout Mac Apple Silicon : macOS 27.
# Listes de compatibilité Apple : macOS 26 Tahoe = dernière version pour Intel (MacBook Pro 16" 2019, 13" 2020 4 ports,
# iMac 2020, Mac Pro 2019).
MACOS_MAX_INTEL = {
    'MacBookPro': [((16, 0), '26'), ((15, 0), '15'), ((14, 0), '13'), ((13, 0), '12'),
                   ((12, 0), '12'), ((11, 4), '12'), ((11, 0), '11'), ((9, 0), '10.15'), ((6, 0), '10.13'), ((0, 0), '10.11')],
    'MacBookAir': [((9, 0), '15'), ((8, 0), '14'), ((7, 0), '12'), ((6, 0), '11'), ((5, 0), '10.15'), ((3, 0), '10.13'), ((0, 0), '10.11')],
    'MacBook': [((10, 0), '13'), ((9, 0), '12'), ((8, 0), '11'), ((5, 0), '10.13'), ((0, 0), '10.11')],
    'iMac': [((20, 0), '26'), ((19, 0), '15'), ((18, 0), '13'), ((16, 0), '12'), ((15, 0), '11'), ((14, 4), '11'), ((13, 0), '10.15'),
             ((10, 0), '10.13'), ((0, 0), '10.11')],
    'iMacPro': [((1, 0), '15')],
    'Macmini': [((8, 0), '15'), ((7, 0), '12'), ((6, 0), '10.15'), ((4, 0), '10.13'), ((0, 0), '10.11')],
    'MacPro': [((7, 0), '26'), ((6, 0), '12'), ((5, 0), '10.14'), ((0, 0), '10.11')],
}


MACOS_MAX_EXACT = {'MacBookPro16,3': '15'}       # MacBook Pro 13" 2020 deux ports : pas de Tahoe


def macos_latest_for(ident, arm):
    """Dernière version officielle de macOS que peut recevoir ce Mac."""
    m = re.match(r'([A-Za-z]+)(\d+),(\d+)', ident or '')
    first_as = {'MacBookPro': 17, 'MacBookAir': 10, 'iMac': 21, 'Macmini': 9}      # premiers identifiants Apple Silicon
    if arm or (m and (m.group(1) == 'Mac' or int(m.group(2)) >= first_as.get(m.group(1), 999))):
        v = '27'
    elif ident in MACOS_MAX_EXACT:
        v = MACOS_MAX_EXACT[ident]
    elif m and m.group(1) in MACOS_MAX_INTEL:
        key = (int(m.group(2)), int(m.group(3)))
        v = next((ver for (lim, ver) in MACOS_MAX_INTEL[m.group(1)] if key >= lim), None)
    else:
        v = None
    return {'version': v, 'name': MACOS_NAMES.get(v, ''), 'label': f"macOS {v} {MACOS_NAMES.get(v, '')}".strip()} if v else None


def _ver_key(v):
    return tuple(int(x) for x in re.findall(r'\d+', str(v))[:2]) or (0,)


def updates_info():
    o = {'platform': PLATFORM, 'osName': '', 'caption': '', 'build': 0, 'displayVersion': '', 'win11': None, 'eol': '', 'supported': None,
         'lastUpdate': '', 'lastSearch': '', 'pending': None, 'pendingTitles': [], 'pendingError': '',
         'biosVersion': '', 'biosDate': '', 'biosAgeYears': None, 'supportUrl': '', 'win11Ready': None, 'win11Checks': []}
    if IS_MAC:
        ver = run(['sw_vers', '-productVersion']).strip()
        o['osName'] = ver; o['caption'] = f'macOS {ver}'; o['build'] = run(['sw_vers', '-buildVersion']).strip() or 1
        o['supported'] = _supported_mac(ver)
        hw = (sp('SPHardwareDataType') or [{}])[0]
        ident = hw.get('machine_model', '') or sysctl('hw.model')
        arm = platform.machine() == 'arm64' or 'Apple' in (hw.get('chip_type', '') or '')
        latest = macos_latest_for(ident, arm)
        o['modelId'] = ident
        if latest:
            o['latestOs'] = latest
            maj = '.'.join(ver.split('.')[:2]) if ver.startswith('10.') else ver.split('.')[0]
            o['osLabel'] = f"macOS {maj} {MACOS_NAMES.get(maj, '')}".strip()
            o['upgradable'] = _ver_key(latest['version']) > _ver_key(ver)
        o['biosVersion'] = hw.get('boot_rom_version', '')
        sn = hw.get('serial_number', '')
        if sn:
            o['supportUrl'] = 'https://checkcoverage.apple.com/fr/fr/'
        out = run(['softwareupdate', '-l'], 45)
        if out:
            titles = re.findall(r'^\s*\*\s*Label:\s*(.+)$', out, re.M) or re.findall(r'^\s*\*\s*(.+)$', out, re.M)
            o['pending'] = 0 if 'No new software available' in out else len(titles)
            o['pendingTitles'] = titles[:15]
        else:
            o['pendingError'] = 'Recherche des mises à jour impossible (pas d\'accès internet ?)'
        return o
    rel = {}
    for line in (rd('/etc/os-release') or '').splitlines():
        if '=' in line:
            k, v = line.split('=', 1); rel[k] = v.strip().strip('"')
    o['osName'] = rel.get('PRETTY_NAME', 'Linux'); o['caption'] = o['osName']; o['build'] = platform.release() or 1
    o['biosVersion'] = dmi('bios_version'); bd = dmi('bios_date')
    m = re.match(r'(\d{2})/(\d{2})/(\d{4})', bd or '')
    if m:
        o['biosDate'] = f'{m.group(3)}-{m.group(1)}-{m.group(2)}'
        try:
            o['biosAgeYears'] = round((time.time() - time.mktime(time.strptime(o['biosDate'], '%Y-%m-%d'))) / (365.25 * 86400), 1)
        except Exception:
            pass
    sn = dmi('product_serial'); v = _vendor()
    if sn:
        e = re.sub(r'[^A-Za-z0-9]', '', sn)
        o['supportUrl'] = {'HP': f'https://support.hp.com/fr-fr/drivers?serialnumber={e}', 'Lenovo': f'https://pcsupport.lenovo.com/fr/fr/search?query={e}',
                           'Dell': f'https://www.dell.com/support/home/fr-fr/product-support/servicetag/{e}/drivers'}.get(v, '')
    # mises à jour en attente d'après le cache local du gestionnaire de paquets (sans téléchargement)
    if shutil.which('apt') or FAKECMD:
        out = run(['apt', 'list', '--upgradable'], 30)
        lines = [l for l in out.splitlines() if re.match(r'^[\w.+-]+/\S+\s+\S+\s+\S+\s+\[', l)]
        if out:
            o['pending'] = len(lines); o['pendingTitles'] = [l.split('/')[0] for l in lines[:15]]
        st = None
        for f in ('/var/lib/apt/periodic/update-success-stamp', '/var/lib/apt/lists'):
            try:
                st = os.path.getmtime(SYS + f); break
            except Exception:
                pass
        if st:
            o['lastSearch'] = time.strftime('%Y-%m-%d %H:%M', time.localtime(st))
    elif shutil.which('dnf'):
        out = run(['dnf', '-C', '-q', 'check-update'], 30)
        lines = [l for l in out.splitlines() if re.match(r'^\S+\.\S+\s+\S+\s+\S+', l)]
        o['pending'] = len(lines); o['pendingTitles'] = [l.split()[0] for l in lines[:15]]
    return o

def prep_profile(profile_dir, port):
    """Profil dédié de la fenêtre : caméra et micro autorisés, pas de proposition d'enregistrer le mot de passe."""
    d = os.path.join(profile_dir, 'Default')
    os.makedirs(d, exist_ok=True)
    f = os.path.join(d, 'Preferences')
    j = read_json(f) or {}
    ex = j.setdefault('profile', {}).setdefault('content_settings', {}).setdefault('exceptions', {})
    for k in ('media_stream_camera', 'media_stream_mic'):
        ex.setdefault(k, {})[f'http://localhost:{port},*'] = {'setting': 1}
    j['credentials_enable_service'] = False
    j['profile']['password_manager_enabled'] = False
    j['autofill'] = {'profile_enabled': False, 'credit_card_enabled': False}
    with open(f, 'w', encoding='utf-8') as fh:
        json.dump(j, fh)


def open_window(url, port, fallback=False):
    """Fenêtre de l'application : Edge / Chrome en mode application, sinon navigateur par défaut.
    Appelée par l'utilisateur de la session (jamais en administrateur sur Mac / Linux)."""
    b = None if fallback else find_browser()
    if b:
        prof = os.path.join(paths.user_state_dir(), 'interface' if IS_WIN else 'navigateur')
        try:
            prep_profile(prof, port)
        except Exception as e:
            log(f"Profil navigateur : {e} (l'autorisation caméra / micro sera demandée une fois)")
        cmd = [b, f'--app={url}', f'--user-data-dir={prof}', '--no-first-run', '--no-default-browser-check']
        if not IS_MAC:
            cmd.append('--start-maximized')
        if IS_WIN:
            cmd.append('--disable-features=Translate,msEdgeSidebarV2')
        elif IS_ROOT and not owner_ids():
            cmd.append('--no-sandbox')
        try:
            subprocess.Popen(as_owner(cmd), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            log("Ouverture de la fenêtre de l'application...")
            return
        except Exception as e:
            log(f'Navigateur non lancé : {e}', 'yellow')
    log('Ouverture dans le navigateur par défaut...', 'yellow')
    try:
        if IS_WIN:
            os.startfile(url)
        else:
            subprocess.Popen(as_owner(['open' if IS_MAC else 'xdg-open', url]), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception as e:
        log(f'Ouvrez manuellement : {url} ({e})', 'yellow')

# ------------------------------------------------------------------ démarrage

class Server(ThreadingHTTPServer):
    # Windows : SO_REUSEADDR laisserait deux moteurs écouter le même port ; on veut un port exclusif
    allow_reuse_address = not IS_WIN


def process_mb():
    """Mémoire privée du moteur (Mo)."""
    try:
        if IS_WIN:
            import ctypes
            from ctypes import wintypes

            class PMC(ctypes.Structure):
                _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD), ('PeakWorkingSetSize', ctypes.c_size_t),
                            ('WorkingSetSize', ctypes.c_size_t), ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t),
                            ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t), ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                            ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t), ('PrivateUsage', ctypes.c_size_t)]
            c = PMC(); c.cb = ctypes.sizeof(PMC)
            ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(c), c.cb)
            return round(c.PrivateUsage / 1048576)
        for l in open('/proc/self/status'):
            if l.startswith('VmRSS:'):
                return round(int(l.split()[1]) / 1024)
    except Exception:
        pass
    return None


def thread_dump():
    import traceback
    names = {t.ident: t.name for t in threading.enumerate()}
    out = []
    for tid, fr in sys._current_frames().items():
        st = traceback.extract_stack(fr)[-4:]
        out.append(f"[{names.get(tid, tid)}] " + ' > '.join(f'{os.path.basename(x.filename)}:{x.lineno} {x.name}' for x in st))
    return out


def tree_memory():
    """Mémoire de l'application par programme : moteur, fenêtre (WebView2), collecteurs PowerShell."""
    try:
        import psutil
    except ImportError:
        return None
    me = psutil.Process()
    rows = {}
    for p in [me] + me.children(recursive=True):
        try:
            mi = p.memory_info()
            mb = (getattr(mi, 'private', 0) or mi.rss) / 1048576
            n = 'moteur' if p.pid == me.pid else p.name().replace('.exe', '')
            rows[n] = rows.get(n, 0) + mb
        except Exception:
            pass
    return {k: round(v) for k, v in rows.items()}


def memory_guard():
    """Surveille la mémoire de l'application : relevé dans le journal (toutes les 30 s pendant 10 min, puis toutes les
    2 min) ; au-delà de 3 Go pour le moteur, consigne aussi ce que fait chaque fil."""
    dumped_at, t0, last_log = 0, time.time(), 0
    while STATE['running']:
        time.sleep(15)
        tm = tree_memory()
        every = 30 if time.time() - t0 < 600 else 120
        if tm and time.time() - last_log >= every:
            last_log = time.time()
            log('Mémoire (Mo) : ' + ', '.join(f'{k} {v}' for k, v in sorted(tm.items(), key=lambda x: -x[1])) + f' · total {sum(tm.values())}')
        mb = process_mb()
        if mb and mb > 3000 and mb - dumped_at > 2000:
            dumped_at = mb
            log(f'Mémoire du moteur anormale : {mb} Mo. Fils en cours :', 'red')
            for line in thread_dump():
                log('   ' + line)


def banner():
    d = f'{DATE[8:]}/{DATE[5:7]}/{DATE[:4]}'
    name = {'windows': 'Windows', 'mac': 'macOS', 'linux': 'Linux'}[PLATFORM]
    print('\n  =============================================')
    print(f'   IZYOS Diagnostic v{VERSION} ({name}) du {d}')
    print('   Reparez, Reutilisez, Renouvelez')
    print('  =============================================\n', flush=True)


def serve(port=8765, port_file='', owner='', open_ui=True):
    """Démarre le moteur et reste actif tant que la fenêtre de l'application est ouverte."""
    global OWNER, WIN
    OWNER = owner if owner and owner != 'root' else None
    if IS_WIN:
        from . import windows
        windows.enable_ansi(); windows.raise_priority()
        windows.console_title('IZYOS Diagnostic - moteur (ne pas fermer)')
    banner()
    try:                                                    # plantage brutal : trace dans le journal
        import faulthandler
        STATE['fault_file'] = open(os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-plantage.txt'), 'a')
        faulthandler.enable(STATE['fault_file'])
    except Exception:
        pass
    threading.Thread(target=memory_guard, daemon=True, name='surveillance-memoire').start()
    limits = {'windows': 'tests limites', 'mac': 'températures et MDM non lus',
              'linux': 'SMART, n° de série, RAM détaillée, benchmark disque limités'}[PLATFORM]
    log(f"Droits administrateur : {'oui' if IS_ROOT else 'NON (' + limits + ')'}", '' if IS_ROOT else 'yellow')
    if paths.READONLY_FALLBACK:
        log(f"Dossier de l'application en lecture seule : réglages et données dans {paths.APP_DIR}", 'yellow')
    init_data_dir()
    log(f'Donnees : {DATA_DIR}')
    if IS_WIN:
        from . import windows
        WIN = windows.Collector(log)
        try:
            WIN.start()
            log('Collecteurs Windows prêts.')
        except Exception as e:
            log(f'Collecteur Windows : {e}', 'red')
    srv = None
    for p in list(range(port, port + 10)) + list(range(18765, 18775)) + list(range(28765, 28775)) + list(range(38765, 38775)):
        try:
            srv = Server(('127.0.0.1', p), Handler); STATE['port'] = p; break
        except OSError:
            continue
    if not srv:
        log('Impossible de demarrer le serveur local (aucun port disponible). Redemarrez le poste puis relancez.', 'red')
        return 1
    srv.daemon_threads = True
    url = f"http://localhost:{STATE['port']}/"
    log(f'Interface : {url}')
    if port_file:
        write_file(port_file, str(STATE['port']))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    if os.environ.get('IZYOS_SELFTEST'):                   # contrôle automatique (compilation) : la fenêtre s'ouvre-t-elle ?
        def selftest():
            t0 = time.time()
            while time.time() - t0 < 90 and not (STATE['last_ui'] and STATE.get('ui_config')):
                time.sleep(0.5)
            time.sleep(3)
            write_file(os.environ['IZYOS_SELFTEST'], json.dumps({'native': bool(STATE.get('native')), 'ui': bool(STATE['last_ui']), 'paths': STATE.get('paths', []),
                                                                 'config': bool(STATE.get('ui_config')), 'seconds': round(time.time() - t0, 1)}))
            STATE['running'] = False
        threading.Thread(target=selftest, daemon=True).start()
    from . import native
    if open_ui and native.available():
        # fenêtre propre de l'application : le moteur vit tant qu'elle est ouverte
        STATE['native'] = True
        log("Ouverture de la fenêtre de l'application.")

        def monitor(window):
            while STATE['running']:
                time.sleep(0.5)
            log("Arrêt demandé : fermeture de la fenêtre.")
            native.close(window, lambda: shutdown_engine(srv), log)
        try:
            native.run(url, f'IZYOS Diagnostic {VERSION}', monitor, log)
        except Exception as e:
            log(f'Fenêtre intégrée indisponible ({e}) : ouverture dans Edge.', 'yellow')
            STATE['native'] = False
            watch(url, open_ui)
    else:
        watch(url, open_ui)
    shutdown_engine(srv)
    return 0


def watch(url, open_ui):
    """Mode fenêtre de navigateur : le moteur s'arrête quand la fenêtre se ferme ou ne donne plus signe de vie."""
    if open_ui:
        open_window(url, STATE['port'])
    log("Laissez cette fenêtre ouverte : elle se ferme avec l'application. Si rien ne s'affiche, ouvrez : " + url)
    shown, fallback_done, t0 = False, False, time.time()
    try:
        while STATE['running']:
            time.sleep(1)
            last = STATE['last_ui']
            if last and not shown:
                shown = True; log('Application affichee.', 'green')
                if IS_WIN:
                    from . import windows
                    windows.console_minimize()
            if not last:
                if open_ui and not fallback_done and time.time() - t0 > 40:
                    fallback_done = True; open_window(url, STATE['port'], fallback=True)
                continue
            if STATE['bye_at'] and time.time() - STATE['bye_at'] > 12:
                log("Fenetre fermee : arret du moteur."); break
            if time.time() - last > 180:
                log('Plus de contact avec la fenetre depuis 3 minutes : arret du moteur.'); break
    except KeyboardInterrupt:
        pass


def shutdown_engine(srv):
    if STATE.get('stopped'):
        return
    STATE['stopped'] = True
    STATE['running'] = False
    srv.shutdown()
    if STATE.get('cooling'):
        STATE['cooling'].stop()
    if WIN:
        WIN.stop()
    for j in list(JOBS.values()):
        if j.get('type') == 'pdf':
            pdf_stop(j)
