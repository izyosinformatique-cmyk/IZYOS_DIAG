# -*- coding: utf-8 -*-
"""Fenêtre propre de l'application (2.2, Windows) : l'interface s'affiche dans une fenêtre IZYOS Diagnostic
(composant d'affichage WebView2 de Windows), sans navigateur ni console. Le moteur tourne dans le même
programme ; fermer la fenêtre arrête tout.

Si le composant WebView2 manque (rare : Windows 10 LTSC non mis à jour), l'application revient à la fenêtre
Edge des versions précédentes.
"""
import os
import sys
import threading
import time

from . import paths

WEBVIEW2_KEYS = [
    r'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    r'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
]


def webview2_installed():
    try:
        import winreg
    except ImportError:
        return False
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for k in WEBVIEW2_KEYS:
            try:
                with winreg.OpenKey(hive, k) as h:
                    v, _ = winreg.QueryValueEx(h, 'pv')
                    if v and v != '0.0.0.0':
                        return True
            except OSError:
                pass
    return False


def available():
    if os.environ.get('IZYOS_NO_NATIVE') or sys.platform != 'win32':
        return False
    try:
        import webview  # noqa: F401
    except Exception:
        return False
    return webview2_installed()


def _patch_edge(log):
    """Réglages WebView2 que pywebview n'expose pas : caméra et micro autorisés sans question (tests webcam /
    micro), pas d'enregistrement de mot de passe ni de saisie automatique."""
    from webview.platforms import edgechromium as ec
    orig = ec.EdgeChrome.on_webview_ready

    def ready(self, sender, args):
        orig(self, sender, args)
        if not args.IsSuccess:
            return
        try:
            from Microsoft.Web.WebView2.Core import CoreWebView2PermissionState, CoreWebView2WebResourceContext
            core = sender.CoreWebView2
            # pywebview examine chaque requête en Python : inutile ici, et cela ralentit la fenêtre
            try:
                core.RemoveWebResourceRequestedFilter('*', CoreWebView2WebResourceContext.All)
            except Exception:
                pass

            def allow(_s, a):
                a.State = CoreWebView2PermissionState.Allow
            core.PermissionRequested += allow
            st = core.Settings
            for name in ('IsPasswordAutosaveEnabled', 'IsGeneralAutofillEnabled'):
                try:
                    setattr(st, name, False)
                except Exception:
                    pass
        except Exception as e:
            log(f'Réglages de la fenêtre : {e}', 'yellow')
    ec.EdgeChrome.on_webview_ready = ready


class Api:
    """Fonctions appelables par l'interface (window.pywebview.api)."""

    # Attributs privés (« _ ») : pywebview n'explore que les attributs publics de l'API. Exposer la fenêtre lui
    # faisait parcourir sans fin les objets Windows de la fenêtre (Bounds.Empty.Empty…) : mémoire et processeur
    # consommés au démarrage (2.2.0 : jusqu'à 24 Go).
    def __init__(self):
        self._window = None
        self._full = False

    def fullscreen(self, on=None):
        on = (not self._full) if on is None else bool(on)
        if on != self._full and self._window:
            self._window.toggle_fullscreen()
            self._full = on
        return self._full

    def quit(self):
        threading.Timer(0.3, lambda: close(self._window)).start()
        return True


def close(window, cleanup=None, log=None):
    """Ferme la fenêtre ; si elle ne se ferme pas en 10 s, arrêt forcé (moteur nettoyé d'abord)."""
    def watchdog():
        time.sleep(10)
        if log:
            log('La fenêtre ne se ferme pas : arrêt forcé.', 'yellow')
        try:
            if cleanup:
                cleanup()
        finally:
            os._exit(0)
    threading.Thread(target=watchdog, daemon=True).start()
    try:
        window.destroy()
    except Exception:
        pass


def run(url, title, monitor, log):
    """Ouvre la fenêtre (bloquant, fil principal) ; monitor(window) tourne à côté et ferme la fenêtre si le
    moteur s'arrête (bouton Quitter)."""
    import logging
    import tempfile
    h = logging.FileHandler(os.path.join(tempfile.gettempdir(), 'izyos-diagnostic-journal.txt'), encoding='utf-8')
    h.setFormatter(logging.Formatter('%(asctime)s  fenêtre %(levelname)s : %(message)s', '%Y-%m-%d %H:%M:%S'))
    logging.getLogger('pywebview').addHandler(h)
    import webview
    from webview import settings as wvs
    wvs['OPEN_EXTERNAL_LINKS_IN_BROWSER'] = False
    _patch_edge(log)
    api = Api()
    w = webview.create_window(title, url, js_api=api, width=1440, height=900, min_size=(1024, 680),
                              maximized=True, background_color='#002060', text_select=True)
    api._window = w
    storage = os.path.join(paths.user_state_dir(), 'fenetre')
    os.makedirs(storage, exist_ok=True)
    t0 = time.time()
    webview.start(lambda: monitor(w), gui='edgechromium', private_mode=False, storage_path=storage,
                  icon=os.path.join(paths.RES, 'icon.ico'))
    log(f'Fenêtre fermée après {round(time.time() - t0)} s.')
