# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Philipp Schnabel
"""Beutenaufbau wie in BEEP: Zargen von oben nach unten mit Art und Farbe, dazu Farbe, Typ und Maße der Beute.

* Eine Konfiguration gilt für einen Zeitraum; ihre Zargen stehen in beute_zarge (position 1 = unten).
  brutzargen/honigzargen bleiben als Anzahl erhalten. Konfigurationen ohne beute_zarge (älter oder nur mit Anzahlen
  angelegt) werden daraus gezeichnet: Honig über Brut.
* Farbe, Typ und Maße gehören zur Beute selbst und haben keine Historie.
* Umbau (andere Zargen oder Rähmchenzahl) = neue Konfiguration ab dem Zeitpunkt und eine Maßnahme in der Stockkarte,
  damit der Gewichtssprung als Eingriff gilt (Leitplanke L8). Nur Farben geändert oder „berichtigen“ = Angabe an Ort
  und Stelle ändern, ohne Maßnahme.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone

from .stammdaten import Konflikt, _eins, _gibt_es, offene_beenden

STANDARDFARBE = "#f8b133"          # wie BEEP, wenn weder Zarge noch Beute eine Farbe haben
MAX_ZARGEN = 12
ARTEN = {"brut": ("Brutzarge", "Brutzargen"), "honig": ("Honigzarge", "Honigzargen"), "futter": ("Futterzarge", "Futterzargen"),
         "gitter": ("Absperrgitter", "Absperrgitter")}
MASSE = ("zarge_breite_cm", "zarge_tiefe_cm", "zarge_hoehe_cm", "raehmchen_breite_cm", "raehmchen_hoehe_cm")
# Spalten für Abfragen mit be = beute und k = beute_konfiguration
SPALTEN = ("be.id AS beute_id, be.bezeichnung, be.beutentyp, be.farbe, "
           + ", ".join(f"be.{m}::float8 AS {m}" for m in MASSE)
           + ", k.id AS konfiguration_id, k.brutzargen, k.honigzargen, k.rahmen")


def zargen_ergaenzen(cur, zeilen):
    """Ergänzt jede Zeile (mit konfiguration_id, brutzargen, honigzargen) um 'zargen': [{art, farbe}] von oben nach unten."""
    zeilen = [z for z in zeilen if z]
    ids = [z["konfiguration_id"] for z in zeilen if z.get("konfiguration_id")]
    je = {}
    if ids:
        cur.execute("""SELECT konfiguration_id, art, farbe FROM beute_zarge WHERE konfiguration_id = ANY(%s)
                       ORDER BY konfiguration_id, position DESC""", (ids,))
        for r in cur.fetchall():
            je.setdefault(r["konfiguration_id"], []).append({"art": r["art"], "farbe": r["farbe"]})
    for z in zeilen:
        z["zargen"] = je.get(z.get("konfiguration_id")) or (
            [{"art": "honig", "farbe": None} for _ in range(z.get("honigzargen") or 0)]
            + [{"art": "brut", "farbe": None} for _ in range(z.get("brutzargen") or 0)])
    return zeilen


def aufbau_von_volk(cur, volk_id, zeit):
    """Beute des Volks zum Zeitpunkt mit Aufbau und bisherigem Verlauf (neueste zuerst)."""
    _gibt_es(cur, "volk", volk_id)
    cur.execute(f"""SELECT {SPALTEN}, lower(k.gueltig) AS von FROM belegung b JOIN beute be ON be.id = b.beute_id
                    LEFT JOIN beute_konfiguration k ON k.beute_id = be.id AND k.gueltig @> %(t)s
                    WHERE b.volk_id = %(v)s AND b.gueltig @> %(t)s""", {"v": volk_id, "t": zeit})
    beute = cur.fetchone()
    if beute is None:
        raise Konflikt("Volk hat zu diesem Zeitpunkt keine Beute")
    # auch frühere Beuten des Volks; jeder Stand nur so lange, wie das Volk in dieser Beute saß
    cur.execute(f"""SELECT {SPALTEN}, lower(k.gueltig * b.gueltig) AS von, upper(k.gueltig * b.gueltig) AS bis
                    FROM belegung b JOIN beute be ON be.id = b.beute_id
                    JOIN beute_konfiguration k ON k.beute_id = be.id AND k.gueltig && b.gueltig
                    WHERE b.volk_id = %s ORDER BY lower(k.gueltig * b.gueltig) DESC NULLS LAST""", (volk_id,))
    verlauf = cur.fetchall()
    zargen_ergaenzen(cur, [beute, *verlauf])
    cur.execute("SELECT name FROM volk WHERE id = %s", (volk_id,))
    return {"volk": {"id": volk_id, "name": cur.fetchone()["name"]}, "beute": beute, "verlauf": verlauf}


def aenderungstext(alt, neu, rahmen_alt=None, rahmen_neu=None):
    """(art der Maßnahme, Text) für einen Umbau; alt/neu = Listen der Arten von oben nach unten."""
    a, n = Counter(alt), Counter(neu)
    plus, minus = n - a, a - n

    def text(c, wort):
        return [f"{z} {ARTEN[art][z > 1]} {wort}" for art, z in c.items()]
    teile = text(plus, "aufgesetzt") + text(minus, "abgenommen")
    if not teile and alt != neu:
        teile = ["Zargen umgestellt"]
    if rahmen_alt != rahmen_neu and rahmen_neu:
        teile.append(f"{rahmen_neu} Rähmchen je Zarge")
    kasten = ("brut", "honig", "futter")
    auf, ab = any(plus[x] for x in kasten), any(minus[x] for x in kasten)
    return ("zarge_auf" if auf and not ab else "zarge_ab" if ab and not auf else "sonstiges"), "Beute: " + ", ".join(teile)


def _zargen_schreiben(cur, konfiguration_id, zargen):
    cur.execute("DELETE FROM beute_zarge WHERE konfiguration_id = %s", (konfiguration_id,))
    cur.executemany("INSERT INTO beute_zarge(konfiguration_id, position, art, farbe) VALUES (%s, %s, %s, %s)",
                    [(konfiguration_id, i, z["art"], z["farbe"]) for i, z in enumerate(reversed(zargen), start=1)])


def aufbau_speichern(cur, beute_id, zeit, d):
    """d: bezeichnung, beutentyp, farbe, Maße, rahmen, zargen (von oben nach unten), berichtigen.
    Rückgabe: {'art': 'umbau'|'berichtigt', 'massnahme_id': … oder None}"""
    _gibt_es(cur, "beute", beute_id)
    if zeit > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise Konflikt("Der Zeitpunkt liegt in der Zukunft")
    zargen = [{"art": z["art"], "farbe": (z.get("farbe") or "").lower() or None} for z in d["zargen"]]
    arten = [z["art"] for z in zargen]
    if not any(a in ("brut", "honig") for a in arten):
        raise Konflikt("Eine Beute braucht mindestens eine Brut- oder Honigzarge")
    if "futter" in arten[1:]:
        raise Konflikt("Die Futterzarge sitzt ganz oben, und es gibt höchstens eine")
    cur.execute(f"""UPDATE beute SET bezeichnung = %(bezeichnung)s, beutentyp = %(beutentyp)s, farbe = %(farbe)s,
                      {", ".join(f"{m} = %({m})s" for m in MASSE)} WHERE id = %(id)s""",
                {**{m: d.get(m) for m in MASSE}, "bezeichnung": d["bezeichnung"], "beutentyp": d.get("beutentyp") or None,
                 "farbe": (d.get("farbe") or "").lower() or None, "id": beute_id})
    cur.execute("""SELECT id AS konfiguration_id, lower(gueltig) AS von, brutzargen, honigzargen, rahmen FROM beute_konfiguration
                   WHERE beute_id = %s AND upper_inf(gueltig) FOR UPDATE""", (beute_id,))
    offen = cur.fetchone()
    zargen_ergaenzen(cur, [offen])
    alt = [z["art"] for z in offen["zargen"]] if offen else []
    werte = (arten.count("brut"), arten.count("honig"), d.get("rahmen"))
    if offen and (d.get("berichtigen") or (alt == arten and offen["rahmen"] == d.get("rahmen"))):
        cur.execute("UPDATE beute_konfiguration SET brutzargen = %s, honigzargen = %s, rahmen = %s WHERE id = %s",
                    (*werte, offen["konfiguration_id"]))
        _zargen_schreiben(cur, offen["konfiguration_id"], zargen)
        return {"art": "berichtigt", "massnahme_id": None}
    offene_beenden(cur, "beute_konfiguration", "beute_id", beute_id, zeit)
    k = _eins(cur, """INSERT INTO beute_konfiguration(beute_id, gueltig, brutzargen, honigzargen, rahmen)
                      VALUES (%s, tstzrange(%s, NULL, '[)'), %s, %s, %s) RETURNING id""", (beute_id, zeit, *werte))
    _zargen_schreiben(cur, k, zargen)
    massnahme = None
    cur.execute("SELECT volk_id FROM belegung WHERE beute_id = %s AND gueltig @> %s", (beute_id, zeit))
    volk = cur.fetchone()
    if volk and offen:
        art, text = aenderungstext(alt, arten, offen["rahmen"], d.get("rahmen"))
        massnahme = _eins(cur, """INSERT INTO massnahme(volk_id, art, zeitraum, notiz) VALUES (%s, %s, tstzrange(%s, %s, '[)'), %s)
                                  RETURNING id""", (volk["volk_id"], art, zeit, zeit + timedelta(minutes=1), text))
    return {"art": "umbau", "massnahme_id": massnahme}
