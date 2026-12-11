"""Publie une nouvelle version : incrémente le numéro et ajoute les notes en tête de l'historique.

Usage :
    python tools/bump_version.py correctif "Correction de …"                      # 2.0.0 -> 2.0.1
    python tools/bump_version.py evolution "Ajout de …" "mac:Note propre au Mac"   # 2.0.1 -> 2.1.0
    python tools/bump_version.py majeure "Refonte de …"                           # 2.1.0 -> 3.0.0
Préfixes possibles d'une note : windows: / mac: / linux: (sinon la note apparaît sur les trois systèmes).
Ensuite : git commit + git push (la compilation des 4 exécutables se lance automatiquement).
"""
import datetime as dt
import pprint
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / "izyos_diag" / "changelog.py"
LABELS = {"correctif": "Correctif", "evolution": "Évolution", "évolution": "Évolution", "majeure": "Majeure", "beta": "Bêta"}


def note(n):
    for os_ in ("windows", "mac", "linux"):
        if n.lower().startswith(os_ + ":"):
            return [os_, n[len(os_) + 1:].strip()]
    return n


def main():
    if len(sys.argv) < 3 or sys.argv[1].lower() not in LABELS:
        print(__doc__)
        sys.exit(1)
    kind = sys.argv[1].lower()
    sys.path.insert(0, str(ROOT))
    from izyos_diag.changelog import CHANGELOG

    cur = CHANGELOG[0]["version"]
    base, _, beta = cur.partition("-beta.")
    major, minor, patch = (int(x) for x in base.split("."))
    if kind == "beta":                           # version d'essai : 2.6.0 -> 2.7.0-beta.1 -> 2.7.0-beta.2
        ver = f"{base}-beta.{int(beta) + 1}" if beta else f"{major}.{minor + 1}.0-beta.1"
    elif beta:                                   # sortie de la bêta : 2.7.0-beta.2 -> 2.7.0
        ver = base
    elif kind == "correctif":
        ver = f"{major}.{minor}.{patch + 1}"
    elif kind in ("evolution", "évolution"):
        ver = f"{major}.{minor + 1}.0"
    else:
        ver = f"{major + 1}.0.0"
    new = {"version": ver, "date": dt.date.today().strftime("%d/%m/%Y"),
           "type": LABELS[kind], "notes": [note(n) for n in sys.argv[2:]]}
    src = FILE.read_text(encoding="utf-8")
    head, rest = src.split("CHANGELOG = [", 1)
    tail = rest[rest.index("\nCURRENT_VERSION"):]
    body = pprint.pformat([new] + CHANGELOG, width=110, sort_dicts=False)
    FILE.write_text(head + "CHANGELOG = " + body + "\n" + tail, encoding="utf-8")
    print(f"Nouvelle version : {new['version']} ({new['type']})")


if __name__ == "__main__":
    main()
