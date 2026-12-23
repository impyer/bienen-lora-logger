# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Philipp Schnabel
"""Völkerkontrolle: ein Rundgang über alle Völker mit einer frei gestaltbaren Checkliste (stockkarte.py), je Volk eigene Werte.

Der Milbenfall (Windel) ist ein Listenpunkt wie jeder andere und führt zu keiner Behandlungsempfehlung. Gespeichert wird:
  * Milben → varroa_messung (Methode windel, Zeitraum = Liegedauer)
  * übrige Angaben → durchsicht. Hat die Checkliste „ohne Öffnen der Beute“, zählt der Eintrag als Kontrolle und nicht
    als Durchsicht.
Eindruck (1 schlecht, 2 mittel, 3 gut) und „braucht Aufmerksamkeit“ wie in BEEP: das Urteil des Imkers, gültig bis zum
nächsten Eintrag, der eines von beiden angibt.
"""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import stockkarte as sk
from .katalog import KONTROLLE_NAME, WINDEL
from .stammdaten import Konflikt

ORTSZEIT = ZoneInfo("Europe/Berlin")
UEBERLAPPUNG = 0.25      # so viel der Liegedauer darf die vorige Zählung hineinragen (tägliche Zählung nicht auf die Minute)
VERLAUF_TAGE = 28

# Durchsichten mit der Angabe, ob es eine Völkerkontrolle war
DURCHSICHT_ART = """(SELECT d.id, d.volk_id, d.zeit, coalesce(c.ohne_oeffnen, false) AS kontrolle
                     FROM durchsicht d LEFT JOIN checkliste_version cv ON cv.id = d.checkliste_version_id
                     LEFT JOIN checkliste c ON c.id = cv.checkliste_id)"""


def letzte(cur, ids, zeit):
    """{volk_id: {durchsicht, kontrolle, eindruck, aufmerksamkeit, urteil_zeit, notiz}}: letzte Durchsicht (Beute
    geöffnet), letzter Eintrag überhaupt (Durchsicht, Kontrolle oder Windelzählung) und das letzte Urteil des Imkers."""
    p = {"ids": ids, "t": zeit}
    aus = {i: {"durchsicht": None, "kontrolle": None, "eindruck": None, "aufmerksamkeit": None, "urteil_zeit": None, "notiz": None}
           for i in ids}
    cur.execute(f"""SELECT volk_id, max(zeit) FILTER (WHERE NOT kontrolle) AS durchsicht, max(zeit) AS eintrag
                    FROM {DURCHSICHT_ART} x WHERE volk_id = ANY(%(ids)s) AND zeit <= %(t)s GROUP BY volk_id""", p)
    for r in cur.fetchall():
        aus[r["volk_id"]].update(durchsicht=r["durchsicht"], kontrolle=r["eintrag"])
    cur.execute("""SELECT volk_id, max(upper(zeitraum)) AS bis FROM varroa_messung
                   WHERE volk_id = ANY(%(ids)s) AND upper(zeitraum) <= %(t)s GROUP BY volk_id""", p)
    for r in cur.fetchall():
        a = aus[r["volk_id"]]
        a["kontrolle"] = max(filter(None, (a["kontrolle"], r["bis"])))
    cur.execute("""SELECT DISTINCT ON (volk_id) volk_id, zeit AS urteil_zeit, notiz, eindruck, aufmerksamkeit FROM durchsicht
                   WHERE volk_id = ANY(%(ids)s) AND zeit <= %(t)s AND (eindruck IS NOT NULL OR aufmerksamkeit IS NOT NULL)
                   ORDER BY volk_id, zeit DESC, id DESC""", p)
    for r in cur.fetchall():
        aus[r.pop("volk_id")].update(r)
    return aus


def verlauf(cur, ids, zeit):
    """{volk_id: {milben: [...], milben_7, milben_vorher, tage_7, gewicht_7, gewicht_tage, letzte_werte}}.
    Milbenfall je Tag als Summe der Milben durch Summe der Liegetage (nicht Mittel der Tageswerte), 7 Tage und die
    7 Tage davor. Gewicht: Summe der Tagesbilanzen ohne Tage mit Eingriff (Leitplanke L8)."""
    aus = {i: {"milben": [], "milben_7": None, "milben_vorher": None, "tage_7": 0, "gewicht_7": None, "gewicht_tage": 0,
               "letzte_werte": {}} for i in ids}
    if not ids:
        return aus
    p = {"ids": ids, "t": zeit, "ab": zeit - timedelta(days=VERLAUF_TAGE)}
    cur.execute("""SELECT volk_id, id, von, bis, milben, milben_pro_tag::float8 AS milben_pro_tag FROM varroa_pro_tag
                   WHERE volk_id = ANY(%(ids)s) AND bis > %(ab)s AND bis <= %(t)s ORDER BY bis""", p)
    for r in cur.fetchall():
        aus[r.pop("volk_id")]["milben"].append(r)
    for a in aus.values():
        for feld, beginn, ende in (("milben_7", 7, 0), ("milben_vorher", 14, 7)):
            teil = [m for m in a["milben"] if zeit - timedelta(days=beginn) < m["bis"] <= zeit - timedelta(days=ende)]
            tage = sum((m["bis"] - m["von"]).total_seconds() for m in teil) / 86400
            if tage:
                a[feld] = round(sum(m["milben"] for m in teil) / tage, 2)
            if feld == "milben_7":
                a["tage_7"] = round(tage, 1)
    cur.execute("""SELECT volk_id, sum(bilanz_kg) AS summe, count(*) AS n FROM gewicht_tagesbilanz
                   WHERE volk_id = ANY(%(ids)s) AND NOT mit_eingriff AND tag <= (%(t)s AT TIME ZONE 'Europe/Berlin')::date
                     AND tag > (%(t)s AT TIME ZONE 'Europe/Berlin')::date - 7 GROUP BY volk_id""", p)
    for r in cur.fetchall():
        aus[r["volk_id"]].update(gewicht_7=float(r["summe"]), gewicht_tage=r["n"])
    # zuletzt erfasster Wert je Merkmal (aus Kontrolle oder Durchsicht) als Anhalt neben den Eingaben
    cur.execute("""SELECT DISTINCT ON (d.volk_id, m.code) d.volk_id, m.code, d.zeit,
                          coalesce(to_jsonb(w.wert_bool), to_jsonb(w.wert_zahl), to_jsonb(w.wert_text)) AS wert
                   FROM durchsicht d JOIN durchsicht_wert w ON w.durchsicht_id = d.id JOIN merkmal m ON m.id = w.merkmal_id
                   WHERE d.volk_id = ANY(%(ids)s) AND d.zeit <= %(t)s AND m.eingabetyp <> 'text'
                   ORDER BY d.volk_id, m.code, d.zeit DESC, d.id DESC""", p)
    for r in cur.fetchall():
        aus[r["volk_id"]]["letzte_werte"][r["code"]] = {"wert": r["wert"], "zeit": r["zeit"]}
    return aus


def blatt(cur, zeit):
    """Stände mit Völkern (wie das Dashboard), je Volk ergänzt um den Verlauf der letzten Wochen."""
    from .abfragen import staende
    s = staende(cur, zeit)
    v = verlauf(cur, [x["id"] for st in s for x in st["voelker"]], zeit)
    return [{"id": st["id"], "name": st["name"], "voelker": [{**x, "verlauf": v[x["id"]]} for x in st["voelker"]]}
            for st in s if st["voelker"]]


def _windel_beginn(cur, volk_id, zeit, tage):
    """Beginn der Liegedauer. Ragt die vorige Zählung nur wenig hinein (heute etwas früher gezählt als gestern),
    beginnt die neue an ihrem Ende; sonst wäre derselbe Zeitraum doppelt gezählt."""
    von = zeit - timedelta(days=tage)
    cur.execute("""SELECT max(upper(m.zeitraum)) AS bis, max(v.name) AS name FROM varroa_messung m JOIN volk v ON v.id = m.volk_id
                   WHERE m.volk_id = %s AND m.methode = 'windel' AND m.zeitraum && tstzrange(%s, %s)""", (volk_id, von, zeit))
    r = cur.fetchone()
    if r["bis"] is None:
        return von
    if r["bis"] <= von + (zeit - von) * UEBERLAPPUNG:
        return r["bis"]
    raise Konflikt(f"{r['name']}: Milbenfall für diese Zeit ist schon erfasst (Zählung bis "
                   f"{r['bis'].astimezone(ORTSZEIT):%d.%m. %H:%M}). In der Stockkarte berichtigen")


def eintrag_anlegen(cur, volk_ids, zeit, zeitgenauigkeit, version_id, notiz, werte, eindruck=None, aufmerksamkeit=None,
                    windel_tage=1, leer_erlaubt=True):
    """Eintrag mit Checkliste für ein oder mehrere Völker; der Milbenfall wird als Windelzählung abgelegt.
    Rückgabe (ids der Durchsichten, ids der Zählungen). leer_erlaubt: Durchsicht auch ohne jede Angabe anlegen."""
    werte = {k: w for k, w in (werte or {}).items() if w is not None and w != ""}
    notiz = (notiz or "").strip() or None
    milben, zaehlungen = werte.pop(WINDEL, None), []
    if milben is not None:
        if isinstance(milben, bool) or not isinstance(milben, (int, float)) or milben < 0 or int(milben) != milben:
            raise Konflikt("Milbenfall: ganze Zahl ab 0 erwartet")
        if len(volk_ids) != 1:
            raise Konflikt("Milbenfall: nur für ein einzelnes Volk; mehrere Völker im Rundgang „Kontrolle“ erfassen")
        sk.volk_pruefen(cur, volk_ids[0], zeit)
        zaehlungen = sk.varroa_anlegen(cur, volk_ids, "windel", _windel_beginn(cur, volk_ids[0], zeit, windel_tage), zeit,
                                       int(milben), None, zeitgenauigkeit)
    angaben = werte or notiz or eindruck is not None or aufmerksamkeit is not None
    if not angaben and (milben is not None or not leer_erlaubt):
        return [], zaehlungen
    return sk.durchsicht_anlegen(cur, volk_ids, zeit, zeitgenauigkeit, version_id, notiz, werte, eindruck, aufmerksamkeit), zaehlungen


def speichern(cur, zeit, windel_tage, eintraege, version_id=None):
    """Rundgang speichern, alles oder nichts. eintraege: [{volk_id, werte, eindruck, aufmerksamkeit, notiz}]; leere werden
    übergangen. Ohne version_id gilt die Vorlage „Völkerkontrolle“ (wird beim ersten Mal angelegt).
    Rückgabe {zaehlungen, kontrollen}: Zahl der angelegten Einträge."""
    if zeit > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise Konflikt("Zeitpunkt liegt in der Zukunft")
    ids = [e["volk_id"] for e in eintraege]
    if len(ids) != len(set(ids)):
        raise Konflikt("Volk doppelt im Rundgang")
    if version_id is None:
        version_id = sk.checkliste_uebernehmen(cur, zeit, KONTROLLE_NAME)
    n = {"zaehlungen": 0, "kontrollen": 0}
    for e in eintraege:
        d, z = eintrag_anlegen(cur, [e["volk_id"]], zeit, "exakt", version_id, e.get("notiz"), e.get("werte"), e.get("eindruck"),
                               e.get("aufmerksamkeit"), windel_tage, leer_erlaubt=False)
        n["kontrollen"] += len(d)
        n["zaehlungen"] += len(z)
    if not sum(n.values()):
        raise Konflikt("nichts eingetragen")
    return n
