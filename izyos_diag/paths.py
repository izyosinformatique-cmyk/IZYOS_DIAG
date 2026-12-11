# -*- coding: utf-8 -*-
"""Emplacements de l'application, identiques en développement et une fois compilée.

Le dossier « utilisateur » (APP_DIR) est celui qui contient l'exécutable : clé USB, partage du NAS…
On y trouve, comme en 1.x : donnees/ (diagnostics, photos, rapports), config.json et outils/.
  Windows : dossier de « IZYOS Diagnostic.exe »
  macOS   : dossier qui contient « IZYOS Diagnostic.app »
  Linux   : dossier de l'AppImage
Si ce dossier n'est pas modifiable (image disque .dmg, partage en lecture seule), repli dans le dossier
personnel : Documents/IZYOS Diagnostic.
"""
import os
import sys

FROZEN = bool(getattr(sys, 'frozen', False))
PLATFORM = os.environ.get('IZYOS_PLATFORM') or ('windows' if sys.platform == 'win32' else 'mac' if sys.platform == 'darwin' else 'linux')

# ressources embarquées (interface web, collecteur Windows)
RES = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(RES, 'www')
COLLECTOR_PS1 = os.path.join(RES, 'collecteur_windows.ps1')
SENSORS_DIR = os.path.join(RES, 'capteurs')            # LibreHardwareMonitorLib + installateur PawnIO (Windows)


def _exe_dir():
    if os.environ.get('IZYOS_APPDIR'):
        return os.environ['IZYOS_APPDIR']
    if not FROZEN:
        return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))     # racine du dépôt
    if os.environ.get('APPIMAGE'):
        return os.path.dirname(os.environ['APPIMAGE'])
    exe = os.path.abspath(sys.executable)
    if sys.platform == 'darwin' and '.app/Contents/MacOS' in exe:
        return os.path.dirname(exe.split('.app/Contents/MacOS')[0] + '.app')
    return os.path.dirname(exe)


def _writable(d):
    try:
        os.makedirs(d, exist_ok=True)
        probe = os.path.join(d, '.izyos_ecriture')
        with open(probe, 'w') as f:
            f.write('ok')
        os.remove(probe)
        return True
    except Exception:
        return False


EXE_DIR = _exe_dir()
if _writable(EXE_DIR) or os.environ.get('IZYOS_APPDIR'):
    APP_DIR = EXE_DIR
    READONLY_FALLBACK = False
else:
    APP_DIR = os.path.join(os.path.expanduser('~'), 'Documents', 'IZYOS Diagnostic')
    READONLY_FALLBACK = True

CONFIG_FILE = os.path.join(APP_DIR, 'config.json')
LEGACY_CONFIG = os.path.join(APP_DIR, 'app', 'config.json')     # dossier d'une version 1.x posée au même endroit
LOCAL_DATA = os.path.join(APP_DIR, 'donnees')
TOOLS_DIR = os.path.join(APP_DIR, 'outils')


def user_state_dir():
    """Profil du navigateur de l'application, journal : sur le poste testé, jamais sur la clé."""
    if sys.platform == 'win32':
        base = os.environ.get('LOCALAPPDATA') or os.path.expanduser('~')
        return os.path.join(base, 'IzyosDiag')
    if sys.platform == 'darwin':
        return os.path.join(os.path.expanduser('~'), 'Library', 'Application Support', 'IzyosDiag')
    return os.path.join(os.environ.get('XDG_CONFIG_HOME') or os.path.join(os.path.expanduser('~'), '.config'), 'izyos-diagnostic')


def is_admin():
    if sys.platform == 'win32':
        try:
            import ctypes
            return bool(ctypes.windll.shell32.IsUserAnAdmin())
        except Exception:
            return False
    return hasattr(os, 'geteuid') and os.geteuid() == 0
