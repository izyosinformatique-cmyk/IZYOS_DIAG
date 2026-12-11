# -*- coding: utf-8 -*-
"""Lanceur de l'application (point d'entrée des exécutables).

Windows : l'exécutable demande lui-même les droits administrateur (manifeste) puis démarre le moteur
          et ouvre la fenêtre Edge.
macOS   : le moteur est relancé en administrateur par une fenêtre macOS (mot de passe de la session) ;
          la fenêtre de l'application s'ouvre au nom de l'utilisateur. Refus = mode limité.
Linux   : même principe avec pkexec (fenêtre d'authentification du bureau).
"""
import argparse
import getpass
import os
import shlex
import subprocess
import sys
import tempfile
import time
import urllib.request

from . import paths


def _self_cmd():
    """Commande qui relance cette application (compilée ou non)."""
    if paths.FROZEN:
        return [os.environ.get('APPIMAGE') or sys.executable]
    return [sys.executable, '-m', 'izyos_diag']


def _ping(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/ping', timeout=3) as r:
            return r.status == 200
    except Exception:
        return False


def _wait_port(port_file, proc=None, seconds=90):
    t0 = time.time()
    while time.time() - t0 < seconds:
        try:
            p = open(port_file).read().strip()
            if p:
                return int(p)
        except Exception:
            pass
        if proc is not None and proc.poll() is not None:
            return None
        time.sleep(0.4)
    return None


def _engine_args(port_file):
    return ['--engine', '--port-file', port_file, '--owner', getpass.getuser()]


def _elevated_mac(port_file):
    env = f'IZYOS_APPDIR={shlex.quote(paths.APP_DIR)}'
    if not paths.FROZEN:
        env += f' PYTHONPATH={shlex.quote(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))}'
    log = os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-moteur.txt')
    sh = f"{env} nohup {' '.join(shlex.quote(c) for c in _self_cmd() + _engine_args(port_file))} > {shlex.quote(log)} 2>&1 &"
    script = ('do shell script "' + sh.replace('\\', '\\\\').replace('"', '\\"') + '" with administrator privileges '
              'with prompt "IZYOS Diagnostic : mot de passe administrateur du Mac pour lire les températures, '
              'les ventilateurs et l\'inscription MDM."')
    r = subprocess.run(['osascript', '-e', script], capture_output=True, text=True)
    return r.returncode == 0


def _elevated_linux(port_file):
    if not shutil_which('pkexec') or not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
        return None
    keep = ['DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'XAUTHORITY']
    env = [f'{k}={os.environ[k]}' for k in keep if os.environ.get(k)] + [f'IZYOS_APPDIR={paths.APP_DIR}']
    if not paths.FROZEN:
        env.append('PYTHONPATH=' + os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    cmd = ['pkexec', 'env'] + env + _self_cmd() + _engine_args(port_file)
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def shutil_which(c):
    import shutil
    return shutil.which(c)


def main():
    ap = argparse.ArgumentParser(description='IZYOS Diagnostic')
    ap.add_argument('--engine', action='store_true', help='moteur seul (lancé en administrateur par le lanceur)')
    ap.add_argument('--port', type=int, default=8765)
    ap.add_argument('--port-file', default='')
    ap.add_argument('--owner', default='')
    ap.add_argument('--no-window', action='store_true', help='ne pas ouvrir la fenêtre (tests)')
    ap.add_argument('--limited', action='store_true', help='sans demander les droits administrateur')
    a, _ = ap.parse_known_args()

    if paths.PLATFORM == 'windows' and not a.no_window and sys.platform == 'win32':
        # une seule application ouverte à la fois sur le PC
        import ctypes
        _mutex = ctypes.windll.kernel32.CreateMutexW(None, False, 'Local\\IzyosDiagnostic')
        if ctypes.windll.kernel32.GetLastError() == 183:
            ctypes.windll.user32.MessageBoxW(None, "IZYOS Diagnostic est déjà ouvert sur ce PC.\n\nSi sa fenêtre n'apparaît pas, fermez « IZYOS Diagnostic » "
                                             "dans le Gestionnaire des tâches (Ctrl+Maj+Échap) puis relancez.", 'IZYOS Diagnostic', 0x40)
            sys.exit(0)
    from . import engine
    if a.engine or paths.PLATFORM == 'windows' or paths.is_admin() or a.limited or a.no_window:
        owner = a.owner or os.environ.get('SUDO_USER') or ''
        if not owner and os.environ.get('PKEXEC_UID'):
            try:
                import pwd
                owner = pwd.getpwuid(int(os.environ['PKEXEC_UID'])).pw_name
            except Exception:
                pass
        code = engine.serve(a.port, a.port_file, owner, open_ui=not (a.engine or a.no_window))
        if code and paths.PLATFORM == 'windows' and not a.no_window:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(None, "IZYOS Diagnostic n'a pas pu démarrer. Redémarrez le PC puis relancez l'application.\n"
                                                 "Journal : %TEMP%\\izyos-diagnostic-journal.txt", 'IZYOS Diagnostic', 0x10)
            except Exception:
                pass
        sys.exit(code)

    # macOS / Linux, session utilisateur : moteur en administrateur, fenêtre au nom de l'utilisateur
    port_file = os.path.join(tempfile.gettempdir(), f'izyos-port-{os.getpid()}')
    try:
        os.remove(port_file)
    except OSError:
        pass
    proc, port = None, None
    if paths.PLATFORM == 'mac':
        if _elevated_mac(port_file):
            port = _wait_port(port_file)
    else:
        proc = _elevated_linux(port_file)
        if proc is not None:
            port = _wait_port(port_file, proc, seconds=180)      # le temps de saisir le mot de passe
    if not port:
        engine.log('Droits administrateur refusés ou indisponibles : mode limité.', 'yellow')
        sys.exit(engine.serve(a.port, '', getpass.getuser(), open_ui=True))
    url = f'http://localhost:{port}/'
    engine.open_window(url, port)
    misses = 0
    while misses < 3:                                            # la fenêtre fermée arrête le moteur, puis ce lanceur
        time.sleep(3)
        if proc is not None and proc.poll() is not None:
            break
        misses = 0 if _ping(port) else misses + 1
    try:
        os.remove(port_file)
    except OSError:
        pass


if __name__ == '__main__':
    main()
