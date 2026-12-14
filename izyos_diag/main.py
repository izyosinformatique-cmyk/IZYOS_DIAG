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


def _on_network(p):
    """Vrai si le fichier est sur un partage réseau (\\\\NAS\\... ou lecteur réseau Z:)."""
    p = os.path.abspath(p)
    if p.startswith('\\\\'):
        return True
    try:
        import ctypes
        return ctypes.windll.kernel32.GetDriveTypeW(p[:3]) == 4          # DRIVE_REMOTE
    except Exception:
        return False


def _relaunch_local():
    """Windows : lancée depuis le NAS, l'application se copie sur le PC testé et repart de cette copie.
    Le programme ne dépend alors plus du réseau (câble débranché pour tester le Wi-Fi) ; les données
    restent enregistrées à côté de l'exécutable d'origine, sur le NAS."""
    if not (paths.FROZEN and sys.platform == 'win32') or os.environ.get('IZYOS_LOCALCOPY') or not _on_network(sys.executable):
        return
    import shutil
    try:
        from .changelog import CURRENT_VERSION as ver
    except Exception:
        ver = 'x'
    dest_dir = os.path.join(paths.user_state_dir(), 'programme')
    dest = os.path.join(dest_dir, f'IZYOS Diagnostic {ver}.exe')
    try:
        os.makedirs(dest_dir, exist_ok=True)
        if not os.path.exists(dest) or os.path.getsize(dest) != os.path.getsize(sys.executable):
            tmp = dest + '.copie'
            shutil.copyfile(sys.executable, tmp)
            os.replace(tmp, dest)
        for old in os.listdir(dest_dir):                                  # anciennes versions copiées
            if old.lower().endswith('.exe') and os.path.join(dest_dir, old) != dest:
                try:
                    os.remove(os.path.join(dest_dir, old))
                except OSError:
                    pass
        env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT='1', IZYOS_LOCALCOPY='1', IZYOS_APPDIR=paths.APP_DIR, IZYOS_ORIGIN=sys.executable)
        env.pop('_MEIPASS2', None); env.pop('_PYI_APPLICATION_HOME_DIR', None); env.pop('_PYI_ARCHIVE_FILE', None); env.pop('_PYI_PARENT_PROCESS_LEVEL', None)
        subprocess.Popen([dest] + sys.argv[1:], env=env, cwd=dest_dir, close_fds=True)
    except Exception as e:                                                # copie impossible : on continue depuis le NAS
        try:
            with open(os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-journal.txt'), 'a', encoding='utf-8') as fh:
                fh.write(f'Copie locale impossible ({e}) : lancement depuis le réseau.\n')
        except Exception:
            pass
        return
    sys.exit(0)


def main():
    ap = argparse.ArgumentParser(description='IZYOS Diagnostic')
    ap.add_argument('--engine', action='store_true', help='moteur seul (lancé en administrateur par le lanceur)')
    ap.add_argument('--port', type=int, default=8765)
    ap.add_argument('--port-file', default='')
    ap.add_argument('--owner', default='')
    ap.add_argument('--no-window', action='store_true', help='ne pas ouvrir la fenêtre (tests)')
    ap.add_argument('--limited', action='store_true', help='sans demander les droits administrateur')
    a, _ = ap.parse_known_args()

    if not a.no_window and not a.engine:
        _relaunch_local()
    if sys.platform == 'win32':
        try:                                                              # dossier de travail local : jamais le NAS
            os.makedirs(paths.user_state_dir(), exist_ok=True)
            os.chdir(paths.user_state_dir())
        except OSError:
            pass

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
