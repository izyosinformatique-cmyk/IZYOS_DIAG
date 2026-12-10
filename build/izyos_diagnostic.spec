# -*- mode: python ; coding: utf-8 -*-
# Spécification PyInstaller : un exécutable par système, chacun ne contient que ce qui sert à son système.
# Lancer depuis la racine du projet :  pyinstaller build/izyos_diagnostic.spec --noconfirm
import sys
from pathlib import Path

ROOT = Path(SPECPATH).parent
APP = "IZYOS Diagnostic"
sys.path.insert(0, str(ROOT))
from izyos_diag.changelog import CURRENT_VERSION as VERSION  # noqa: E402

PKG = ROOT / "izyos_diag"
datas = [(str(PKG / "www"), "www"), (str(PKG / "changelog_1x.json"), "izyos_diag")]
if sys.platform == "win32":
    datas.append((str(PKG / "collecteur_windows.ps1"), "."))
    _v = tuple(int(x) for x in VERSION.split(".")) + (0,)
    (ROOT / "build" / "version_info.txt").write_text(
        (ROOT / "build" / "version_info.template").read_text(encoding="utf-8")
        .replace("{VTUPLE}", str(_v)).replace("{VERSION}", VERSION), encoding="utf-8")
ICON = {"win32": str(PKG / "assets/icon.ico"), "darwin": str(PKG / "assets/icon.icns")}.get(sys.platform)

a = Analysis(
    [str(ROOT / "run.py")],
    pathex=[str(ROOT)],
    datas=datas,
    hiddenimports=["izyos_diag.engine", "izyos_diag.windows", "izyos_diag.paths", "izyos_diag.changelog"],
    excludes=["tkinter", "unittest", "pydoc", "test"],
    noarchive=False,
)
pyz = PYZ(a.pure)

if sys.platform == "darwin":
    exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name=APP, console=False, icon=ICON,
              argv_emulation=False, target_arch=None)
    coll = COLLECT(exe, a.binaries, a.datas, name=APP)
    app = BUNDLE(
        coll, name=f"{APP}.app", icon=ICON, bundle_identifier="com.izyos.diagnostic",
        info_plist={
            "CFBundleName": "IZYOS Diagnostic",
            "CFBundleDisplayName": "IZYOS Diagnostic",
            "CFBundleShortVersionString": VERSION,
            "CFBundleVersion": VERSION,
            "NSHighResolutionCapable": True,
            "LSMinimumSystemVersion": "11.0",
            "NSDesktopFolderUsageDescription": "Enregistrement des diagnostics et des rapports.",
            "NSDocumentsFolderUsageDescription": "Enregistrement des diagnostics et des rapports.",
            "NSRemovableVolumesUsageDescription": "Application lancée depuis une clé USB.",
            "NSNetworkVolumesUsageDescription": "Application et diagnostics sur le NAS de l'atelier.",
        },
    )
else:
    # Exécutable unique. Windows : fenêtre du moteur (réduite automatiquement) + droits administrateur demandés au lancement
    exe = EXE(
        pyz, a.scripts, a.binaries, a.datas, [],
        name=APP if sys.platform == "win32" else "IZYOS_Diagnostic",
        console=True, icon=ICON, upx=False,
        uac_admin=(sys.platform == "win32"),
        version=str(ROOT / "build/version_info.txt") if sys.platform == "win32" else None,
    )
