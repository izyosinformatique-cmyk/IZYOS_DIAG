"""Compilation Windows : récupère le module capteurs à intégrer à l'exécutable (dernières versions officielles).

  izyos_diag/capteurs/lhm/           bibliothèque LibreHardwareMonitorLib et ses dépendances (version .NET Framework,
                                     incluse dans Windows), licence MPL-2.0
  izyos_diag/capteurs/PawnIO_setup.exe  installateur signé du pilote PawnIO (pawnio.eu), lancé seulement à la demande
                                     du technicien et retiré à la fermeture de l'application
"""
import io
import json
import os
import shutil
import sys
import urllib.request
import zipfile
from pathlib import Path

DEST = Path(__file__).resolve().parent.parent / 'izyos_diag' / 'capteurs'
HDR = {'User-Agent': 'IZYOS-Diagnostic-build', 'Accept': 'application/vnd.github+json'}
if os.environ.get('GITHUB_TOKEN'):
    HDR['Authorization'] = 'Bearer ' + os.environ['GITHUB_TOKEN']


def get(url, binary=False):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HDR if not binary else {'User-Agent': HDR['User-Agent']}), timeout=120) as r:
        data = r.read()
    return data if binary else json.loads(data)


def latest(repo):
    return get(f'https://api.github.com/repos/{repo}/releases/latest')


def main():
    if DEST.exists():
        shutil.rmtree(DEST)
    (DEST / 'lhm').mkdir(parents=True)
    versions = {}

    rel = latest('LibreHardwareMonitor/LibreHardwareMonitor')
    zips = [a for a in rel['assets'] if a['name'].lower().endswith('.zip')]
    pick = next((a for a in zips if a['name'] == 'LibreHardwareMonitor.zip'), None) \
        or next((a for a in zips if any(k in a['name'].lower() for k in ('net4', 'framework'))), None) \
        or next((a for a in zips if 'net' not in a['name'].lower()), None)
    if not pick:
        sys.exit('LibreHardwareMonitor : aucun zip .NET Framework dans ' + ', '.join(a['name'] for a in zips))
    z = zipfile.ZipFile(io.BytesIO(get(pick['browser_download_url'], True)))
    names = z.namelist()
    lib = next(n for n in names if n.endswith('LibreHardwareMonitorLib.dll'))
    base = lib.rsplit('/', 1)[0] + '/' if '/' in lib else ''
    if any(n.endswith('.runtimeconfig.json') for n in names if n.startswith(base)):
        sys.exit('LibreHardwareMonitor : le zip choisi est la version .NET récente, pas .NET Framework')
    n_dll = 0
    for n in names:
        if n.startswith(base) and '/' not in n[len(base):] and n.lower().endswith(('.dll', 'license', 'license.txt')):
            (DEST / 'lhm' / os.path.basename(n)).write_bytes(z.read(n)); n_dll += 1
    versions['LibreHardwareMonitor'] = f"{rel['tag_name']} ({pick['name']}, {n_dll} fichiers)"

    rel = latest('namazso/PawnIO.Setup')
    exe = next((a for a in rel['assets'] if a['name'].lower().endswith('.exe')), None)
    if not exe:
        sys.exit('PawnIO : aucun installateur dans la dernière version')
    (DEST / 'PawnIO_setup.exe').write_bytes(get(exe['browser_download_url'], True))
    versions['PawnIO'] = f"{rel['tag_name']} ({exe['name']})"

    (DEST / 'versions.json').write_text(json.dumps(versions, ensure_ascii=False, indent=1), encoding='utf-8')
    print('Module capteurs :', versions)


if __name__ == '__main__':
    main()
