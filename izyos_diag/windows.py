# -*- coding: utf-8 -*-
"""Windows : pilotage du collecteur PowerShell et fonctions propres à Windows (Edge, explorateur…).

Les mesures matérielles (WMI/CIM, capteurs constructeurs, LibreHardwareMonitor, Wi-Fi, winsat…) restent
celles de la 1.7.3, regroupées dans collecteur_windows.ps1. Deux collecteurs tournent en permanence :
  « mesures »  : températures, batterie, chargeur, luminosité, module capteurs, ports (réponses rapides)
  « analyses » (×3) : identification, sécurité, mises à jour, SMART, réseau, pilotes… (peuvent durer),
ainsi un relevé de température n'attend jamais la fin d'une recherche de mises à jour, et les tests
automatiques tournent en parallèle.
"""
import json
import os
import queue
import subprocess
import sys
import threading
import time

from . import paths

CREATE_NO_WINDOW = 0x08000000

FAST = {'Get-Thermal', 'Get-PowerState', 'Get-Brightness', 'Set-Brightness', 'Get-LhmStatus',
        'Start-Lhm', 'Stop-Lhm', 'Start-LhmInstall', 'Get-UsbSnapshot', 'Get-Displays', 'Get-EthernetAdapters',
        'Start-BenchJob', 'Get-JobStatus', 'Test-IsAdmin', 'Test-PawnIO', 'Get-PawnIOInfo'}


def powershell_exe():
    root = os.environ.get('SystemRoot', r'C:\Windows')
    for p in (os.path.join(root, 'Sysnative', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
              os.path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')):
        if os.path.exists(p):
            return p
    return 'pwsh' if sys.platform != 'win32' else 'powershell.exe'      # pwsh : tests hors Windows


class Worker:
    def __init__(self, name, log):
        self.name, self.log = name, log
        self.lock = threading.Lock()
        self.proc = None

    def start(self):
        cmd = [powershell_exe(), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
               '-File', paths.COLLECTOR_PS1, '-ToolsDir', paths.TOOLS_DIR, '-SensorsDir', paths.SENSORS_DIR]
        if os.environ.get('IZYOS_COLLECTOR_CMD'):                # tests hors Windows : collecteur simulé
            cmd = os.environ['IZYOS_COLLECTOR_CMD'].split('|')
        kw = {'creationflags': CREATE_NO_WINDOW} if sys.platform == 'win32' else {}
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw)
        threading.Thread(target=self._stderr, daemon=True).start()
        line = self._readline(60)
        if not line or 'ready' not in line:
            raise RuntimeError(f'collecteur Windows « {self.name} » non démarré')

    def _stderr(self):
        colors = {'Yellow': 'yellow', 'Red': 'red', 'Green': 'green', 'Cyan': 'cyan'}
        for raw in iter(self.proc.stderr.readline, b''):
            t = raw.decode('utf-8', 'replace').rstrip()
            if not t:
                continue
            col, _, msg = t.partition('|') if '|' in t[:12] else ('', '', t)
            self.log(msg or t, colors.get(col, ''))

    def _readline(self, timeout):
        res = {}
        th = threading.Thread(target=lambda: res.__setitem__('l', self.proc.stdout.readline()), daemon=True)
        th.start()
        th.join(timeout)
        if th.is_alive():
            return None
        return res.get('l', b'').decode('utf-8-sig', 'replace')

    def call(self, fn, timeout=150, **args):
        with self.lock:
            if not self.proc or self.proc.poll() is not None:
                self.log(f'Collecteur « {self.name} » relancé.', 'yellow')
                self.start()
            self.proc.stdin.write((json.dumps({'fn': fn, 'args': args}) + '\n').encode('utf-8'))
            self.proc.stdin.flush()
            line = self._readline(timeout)
            if line is None:                                   # bloqué : on le remplace au prochain appel
                self.log(f'{fn} : pas de réponse en {timeout} s, collecteur relancé.', 'yellow')
                self.kill()
                raise RuntimeError(f'{fn} : délai dépassé')
        j = json.loads(line)
        if not j.get('ok'):
            raise RuntimeError(j.get('error') or f'{fn} : erreur')
        return j.get('r')

    def kill(self):
        try:
            self.proc.kill()
        except Exception:
            pass
        self.proc = None


class Collector:
    def __init__(self, log):
        self.log = log
        self.fast = Worker('mesures', log)
        self.slow = [Worker(f'analyses {i}', log) for i in (1, 2, 3)]
        self.pool = queue.Queue()

    def start(self):
        errs = []

        def go(w):
            try:
                w.start()
            except Exception as e:
                errs.append(str(e))
        ts = [threading.Thread(target=go, args=(w,)) for w in [self.fast] + self.slow]
        [t.start() for t in ts]
        [t.join() for t in ts]
        for w in self.slow:
            self.pool.put(w)
        if errs:
            raise RuntimeError('; '.join(errs))

    def call(self, fn, **args):
        if fn in FAST:
            return self.fast.call(fn, **args)
        w = self.pool.get()
        try:
            return w.call(fn, **args)
        finally:
            self.pool.put(w)

    def stop(self):
        try:
            self.fast.call('Stop-Lhm', timeout=60)        # retire le pilote PawnIO s'il a été installé par l'application
        except Exception:
            pass
        for w in [self.fast] + self.slow:
            try:
                w.proc.stdin.close()
            except Exception:
                pass
        time.sleep(0.5)
        for w in [self.fast] + self.slow:
            w.kill()


# ---------------------------------------------------------------- navigateur, fenêtres

def find_browser():
    cands = []
    try:
        import winreg
        for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(hive, r'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe') as k:
                    cands.append(winreg.QueryValue(k, None))
            except OSError:
                pass
    except ImportError:
        pass
    pf86 = os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)')
    pf = os.environ.get('ProgramFiles', r'C:\Program Files')
    la = os.environ.get('LOCALAPPDATA', '')
    cands += [os.path.join(pf86, r'Microsoft\Edge\Application\msedge.exe'), os.path.join(pf, r'Microsoft\Edge\Application\msedge.exe'),
              os.path.join(la, r'Microsoft\Edge\Application\msedge.exe'), os.path.join(pf, r'Google\Chrome\Application\chrome.exe'),
              os.path.join(pf86, r'Google\Chrome\Application\chrome.exe'), os.path.join(la, r'Google\Chrome\Application\chrome.exe')]
    return next((c for c in cands if c and os.path.isfile(c)), None)


def kill_tree(proc):
    if proc and proc.poll() is None:
        subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       creationflags=CREATE_NO_WINDOW)


def open_target(what, target=None):
    """Explorateur, rapport, gestionnaire de périphériques, réglages Bluetooth / son."""
    if what in ('reports', 'data', 'file'):
        if target and os.path.exists(target):
            os.startfile(target)
        return
    cmd = {'devmgmt': 'devmgmt.msc', 'bluetooth': 'ms-settings:bluetooth', 'sound': 'mmsys.cpl'}.get(what)
    if cmd:
        os.startfile(cmd)


def schedule_memtest():
    subprocess.Popen([os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32', 'mdsched.exe')])


def console_title(t):
    try:
        import ctypes
        ctypes.windll.kernel32.SetConsoleTitleW(t)
    except Exception:
        pass


def console_minimize():
    try:
        import ctypes
        h = ctypes.windll.kernel32.GetConsoleWindow()
        if h:
            ctypes.windll.user32.ShowWindow(h, 6)
    except Exception:
        pass


def raise_priority():
    try:
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00008000)   # au-dessus de la normale
    except Exception:
        pass


def enable_ansi():
    try:
        import ctypes
        k = ctypes.windll.kernel32
        h = k.GetStdHandle(-11)
        mode = ctypes.c_uint32()
        if k.GetConsoleMode(h, ctypes.byref(mode)):
            k.SetConsoleMode(h, mode.value | 0x0004)
    except Exception:
        pass
