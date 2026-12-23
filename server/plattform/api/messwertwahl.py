# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Philipp Schnabel
"""Freie Auswahl von Messwerten für die Analyseseite (Anforderungen §6, Konzept 0.2 §6 „Kurven frei wählbar“).

Eine Reihe wird über einen Schlüssel gewählt, der für jedes Volk bzw. jeden Stand dasselbe bedeutet:
    volk.<messgroesse>.<zone>[@<tiefe>]     Messwert am Volk,   z. B. volk.temperatur.brutnest
    stand.<messgroesse>.<zone>[@<tiefe>]    Umwelt am Stand,    z. B. stand.temperatur.boden@5
    rechnung.<code>                         berechnete Größe,   siehe BERECHNET
Umweltreihen gehören zu den Ständen, an denen die gewählten Völker im Zeitraum standen.

* auswahl(): was es im Zeitraum gibt (Völker auch dann, wenn sie inzwischen aufgelöst sind; nur Größen mit Werten)
* auswerten(): die gewählten Reihen, verdichtet, mit Kleinst-, Mittel- und Größtwert aus den Einzelwerten
Keine biologische Deutung; Tage mit Eingriff sind in der Tagesbilanz gekennzeichnet (Leitplanke L8).
"""
import re
from datetime import timedelta

from .abfragen import _sql
from .auswertung import FEHLCODES_DS18B20
from .verdichtung import aggregat, mit_luecken, raster

SCHLUESSEL = re.compile(r"(volk|stand)\.([^.,@\s]{1,60})\.([^.,@\s]{0,40})(?:@(\d{1,4}(?:\.\d{1,2})?))?")
MAX_REIHEN = 20            # gewählte Schlüssel
MAX_PUNKTE_AUTO = 1000     # je Reihe bei selbst gewählter Rasterweite
MAX_PUNKTE_FEST = 10000    # je Reihe bei fest gewählter Rasterweite, darüber 400
TAG = timedelta(days=1)
STUNDE = timedelta(hours=1)
VERDICHTUNGEN = {"auto": None, "viertelstunde": timedelta(minutes=15), "stunde": STUNDE, "tag": TAG}
WERTE = {"standard": None, "mittel": "mittel", "min": "min", "max": "max"}
# Zähler, Richtungen und Zustände behalten ihre eigene Verdichtung: ein Mittel aus 350° und 10° ist nicht 180°
NUR_STANDARD = ("zirkulaer", "unbekannte_summe", "zaehler", "status")

# Berechnete Größen: Kennwerte aus den Sichten des Schemas, Regen aus dem Zählerstand der Station
BERECHNET = [
    {"code": "tagesbilanz", "name": "Tagesbilanz Gewicht", "einheit": "kg/Tag", "achse": "tagesbilanz", "darstellung": "balken",
     "bezug": "volk", "quelle": "gewicht"},
    {"code": "nachtmedian", "name": "Gewicht nachts (Median 00–04 Uhr)", "einheit": "kg", "achse": "gewicht", "darstellung": "linie",
     "bezug": "volk", "quelle": "gewicht"},
    {"code": "milbenfall", "name": "Milbenfall (Windel)", "einheit": "Milben/Tag", "achse": "milbenfall", "darstellung": "balken",
     "bezug": "volk", "quelle": None},
    {"code": "regen", "name": "Regenmenge", "einheit": "mm", "achse": "regenmenge", "darstellung": "balken",
     "bezug": "stand", "quelle": "regen_summe"},
]
_BERECHNET = {b["code"]: b for b in BERECHNET}


class Ungueltig(ValueError):
    """Eingabe passt nicht (HTTP 400)."""


def zerlegen(text):
    """'volk.temperatur.brutnest,rechnung.regen' → [(schluessel, bezug, code, zone, tiefe)], ohne Dopplungen."""
    aus = {}
    for s in (x.strip() for x in (text or "").split(",")):
        if not s:
            continue
        if s.startswith("rechnung."):
            code = s[len("rechnung."):]
            if code not in _BERECHNET:
                raise Ungueltig(f"unbekannte berechnete Größe: {code[:40]}")
            aus[s] = (s, "rechnung", code, None, None)
            continue
        m = SCHLUESSEL.fullmatch(s)
        if not m:
            raise Ungueltig(f"Reihe nicht lesbar: {s[:60]}")
        aus[s] = (s, m[1], m[2], m[3] or None, float(m[4]) if m[4] else None)
    if len(aus) > MAX_REIHEN:
        raise Ungueltig(f"höchstens {MAX_REIHEN} Messwerte auf einmal")
    return list(aus.values())


def schluessel(bezug, code, zone, tiefe):
    return f"{bezug}.{code}.{zone or ''}" + (f"@{float(tiefe):g}" if tiefe is not None else "")


def rasterweite(von, bis, verdichtung):
    if verdichtung not in VERDICHTUNGEN:
        raise Ungueltig("verdichtung: " + ", ".join(VERDICHTUNGEN))
    r = VERDICHTUNGEN[verdichtung] or raster(von, bis, MAX_PUNKTE_AUTO)
    if (bis - von) / r > MAX_PUNKTE_FEST:
        raise Ungueltig("Verdichtung zu fein für diesen Zeitraum – Stunde oder Tag wählen")
    return r


# ---------------------------------------------------------------- Auswahl

def voelker_im_zeitraum(cur, von, bis):
    """Völker, die im Zeitraum an einem Stand standen; stand = der letzte davon, stand_ids = alle."""
    cur.execute("""SELECT v.id, v.name, v.aufgeloest_am, a.stand_id, s.name AS stand
                   FROM belegung b JOIN volk v ON v.id = b.volk_id
                   JOIN aufstellung a ON a.beute_id = b.beute_id
                   JOIN stand s ON s.id = a.stand_id
                   WHERE (a.gueltig * b.gueltig) && tstzrange(%s, %s)
                   ORDER BY v.id, lower(a.gueltig * b.gueltig) NULLS FIRST""", (von, bis))
    aus = {}
    for r in cur.fetchall():
        v = aus.setdefault(r["id"], {**r, "stand_ids": []})
        v.update(stand_id=r["stand_id"], stand=r["stand"])
        if r["stand_id"] not in v["stand_ids"]:
            v["stand_ids"].append(r["stand_id"])
    return list(aus.values())


def auswahl(cur, von, bis):
    p = {"von": von, "bis": bis}
    voelker = voelker_im_zeitraum(cur, von, bis)
    # über Kanal und Zuordnung statt über alle Messwerte: bleibt auch bei Jahren von Daten schnell
    cur.execute("""SELECT z.volk_id, z.stand_id, k.messgroesse_code AS code, ms.zone, ms.tiefe_cm
                   FROM kanal k JOIN geraet_zuordnung z ON z.geraet_id = k.geraet_id AND z.gueltig && tstzrange(%(von)s, %(bis)s)
                   LEFT JOIN messstelle ms ON ms.id = k.messstelle_id
                   WHERE EXISTS (SELECT 1 FROM messwert m WHERE m.kanal_id = k.id AND m.qualitaet <> 'ungueltig'
                                   AND m.zeit >= greatest(%(von)s, lower(z.gueltig)) AND m.zeit < least(%(bis)s, upper(z.gueltig)))
                   GROUP BY 1, 2, 3, 4, 5 ORDER BY 3, 4 NULLS FIRST, 5 NULLS FIRST""", p)
    groessen, quellen = {}, {}
    for r in cur.fetchall():
        bezug = "volk" if r["volk_id"] is not None else "stand"
        id_ = r["volk_id"] if bezug == "volk" else r["stand_id"]
        s = schluessel(bezug, r["code"], r["zone"], r["tiefe_cm"])
        g = groessen.setdefault(s, {"schluessel": s, "bezug": bezug, "messgroesse": r["code"], "zone": r["zone"],
                                    "tiefe_cm": r["tiefe_cm"], "ids": []})
        if id_ not in g["ids"]:
            g["ids"].append(id_)
        quellen.setdefault((bezug, r["code"]), set()).add(id_)
    cur.execute("SELECT DISTINCT volk_id FROM varroa_pro_tag WHERE tstzrange(von, bis) && tstzrange(%(von)s, %(bis)s)", p)
    windel = {r["volk_id"] for r in cur.fetchall()}
    for b in BERECHNET:
        ids = windel if b["code"] == "milbenfall" else quellen.get((b["bezug"], b["quelle"]), set())
        if ids:
            s = "rechnung." + b["code"]
            groessen[s] = {"schluessel": s, "bezug": b["bezug"], "messgroesse": b["code"], "zone": None, "tiefe_cm": None,
                           "ids": sorted(ids), "berechnet": True}
    cur.execute("""SELECT max(l.zeit) AS zeit FROM kanal k
                   CROSS JOIN LATERAL (SELECT zeit FROM messwert m WHERE m.kanal_id = k.id ORDER BY zeit DESC LIMIT 1) l""")
    return {"von": von, "bis": bis, "voelker": voelker, "groessen": list(groessen.values()), "berechnet": BERECHNET,
            "letzter_messwert": cur.fetchone()["zeit"]}


# ---------------------------------------------------------------- Reihen

def _messreihen(cur, wahl, ids, von, bis, weite, agg, mit_fehlcodes):
    """Eine gewählte Messgröße für mehrere Völker oder Stände, je Messstelle eine Reihe."""
    s, bezug, code, zone, tiefe = wahl
    sql = _sql()
    tag = weite >= TAG
    gruppe = ("date_trunc('day', m.zeit AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'" if tag
              else "date_bin(%(r)s, m.zeit, TIMESTAMPTZ '2000-01-01 00:00+00')")
    p = {"ids": ids, "g": code, "zone": zone, "tiefe": tiefe, "von": von, "bis": bis, "r": weite, "codes": list(FEHLCODES_DS18B20)}
    # Fehlercodes des Temperatursensors (−127/85 °C) nur auf Wunsch; ihre Anzahl steht immer dabei (keine stille Korrektur)
    ohne = code == "temperatur" and not mit_fehlcodes
    filter_ = sql.SQL("""m.{spalte} = ANY(%(ids)s) AND m.messgroesse_code = %(g)s AND m.qualitaet <> 'ungueltig'
          AND ms.zone IS NOT DISTINCT FROM %(zone)s AND ms.tiefe_cm IS NOT DISTINCT FROM %(tiefe)s
          AND m.zeit >= %(von)s AND m.zeit < %(bis)s""").format(spalte=sql.Identifier(bezug + "_id"))
    cur.execute(sql.SQL("""
        SELECT m.{spalte} AS bezug_id, m.messstelle_id, ms.bezeichnung, {gruppe} AS t, {agg} AS wert,
               count(*) AS n, sum(m.wert) AS summe, min(m.wert) AS klein, max(m.wert) AS gross
        FROM messwert_bezug m LEFT JOIN messstelle ms ON ms.id = m.messstelle_id
        WHERE {filter} {gut}
        GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 4""").format(
            spalte=sql.Identifier(bezug + "_id"), gruppe=sql.SQL(gruppe), agg=sql.SQL(agg), filter=filter_,
            gut=sql.SQL("AND m.wert <> ALL(%(codes)s)" if ohne else "")), p)
    je = {}
    for r in cur.fetchall():
        x = je.setdefault((r["bezug_id"], r["messstelle_id"]), {
            "schluessel": s, "bezug": bezug, "bezug_id": r["bezug_id"], "messgroesse": code, "messstelle_id": r["messstelle_id"],
            "zone": zone, "tiefe_cm": tiefe, "bezeichnung": r["bezeichnung"], "raster_s": int(weite.total_seconds()),
            "punkte": [], "werte": 0, "fehlcodes": 0, "_s": 0.0, "min": r["klein"], "max": r["gross"]})
        x["punkte"].append((r["t"], r["wert"]))
        x["werte"] += r["n"]
        x["_s"] += r["summe"]
        x["min"], x["max"] = min(x["min"], r["klein"]), max(x["max"], r["gross"])
    if code == "temperatur":
        cur.execute(sql.SQL("""SELECT m.{spalte} AS bezug_id, m.messstelle_id, count(*) AS n
                               FROM messwert_bezug m LEFT JOIN messstelle ms ON ms.id = m.messstelle_id
                               WHERE {filter} AND m.wert = ANY(%(codes)s) GROUP BY 1, 2""").format(
                                   spalte=sql.Identifier(bezug + "_id"), filter=filter_), p)
        for r in cur.fetchall():
            if (r["bezug_id"], r["messstelle_id"]) in je:
                je[(r["bezug_id"], r["messstelle_id"])]["fehlcodes"] = r["n"]
    for x in je.values():
        x["mittel"] = x.pop("_s") / x["werte"]
        x["punkte"] = mit_luecken(x["punkte"], weite)
    return list(je.values())


def _reihe(code, bezug_id, punkte, weite, berechnung, **mehr):
    w = [p[1] for p in punkte if p[1] is not None]
    b = _BERECHNET[code]
    return {"schluessel": "rechnung." + code, "bezug": b["bezug"], "bezug_id": bezug_id, "messgroesse": code, "berechnet": True,
            "messstelle_id": None, "zone": None, "tiefe_cm": None, "bezeichnung": None, "raster_s": int(weite.total_seconds()),
            "punkte": punkte, "werte": len(w), "fehlcodes": 0, "min": min(w, default=None), "max": max(w, default=None),
            "mittel": sum(w) / len(w) if w else None, "berechnung": berechnung, **mehr}


def _nach_id(zeilen, spalte="volk_id"):
    je = {}
    for r in zeilen:
        je.setdefault(r[spalte], []).append(r)
    return je


def _gewicht(cur, code, volk_ids, von, bis):
    """Tagesbilanz bzw. Nachtmedian aus den Sichten; Zeitpunkt = Beginn des Ortstags."""
    sicht, spalte, extra = (("gewicht_tagesbilanz", "bilanz_kg", ", mit_eingriff") if code == "tagesbilanz"
                            else ("gewicht_tagesreferenz", "referenz_kg", ", false AS mit_eingriff"))
    cur.execute(f"""SELECT volk_id, (tag::timestamp AT TIME ZONE 'Europe/Berlin') AS t, {spalte} AS wert, berechnung{extra}
                    FROM {sicht} WHERE volk_id = ANY(%(ids)s) AND tag >= (%(von)s AT TIME ZONE 'Europe/Berlin')::date
                      AND tag < (%(bis)s AT TIME ZONE 'Europe/Berlin')::date ORDER BY volk_id, tag""",
                {"ids": volk_ids, "von": von, "bis": bis})
    aus = []
    for id_, zeilen in _nach_id(cur.fetchall()).items():
        # Tage mit Eingriff (Füttern, Tarieren, Zarge …) sind keine Leistung des Volks: getrennt ausweisen, nicht mitrechnen
        punkte = [(z["t"], z["wert"]) for z in zeilen if not z["mit_eingriff"]]
        aus.append(_reihe(code, id_, mit_luecken(punkte, TAG) if code == "nachtmedian" else punkte, TAG, zeilen[0]["berechnung"],
                          eingriffstage=[z["t"] for z in zeilen if z["mit_eingriff"]]))
    return aus


def _milbenfall(cur, volk_ids, von, bis):
    """Milben pro Tag je Ortstag der Liegedauer (12.10. 10 Uhr bis 15.10. 10 Uhr: 12., 13., 14.), mindestens ein Tag."""
    cur.execute("""SELECT volk_id, (d::timestamp AT TIME ZONE 'Europe/Berlin') AS t, avg(milben_pro_tag)::float8 AS wert, max(berechnung) AS berechnung
                   FROM varroa_pro_tag CROSS JOIN LATERAL generate_series((von AT TIME ZONE 'Europe/Berlin')::date::timestamp,
                     greatest((von AT TIME ZONE 'Europe/Berlin')::date, (bis AT TIME ZONE 'Europe/Berlin')::date - 1)::timestamp, interval '1 day') d
                   WHERE volk_id = ANY(%(ids)s) AND (d AT TIME ZONE 'Europe/Berlin') < %(bis)s
                     AND ((d + interval '1 day') AT TIME ZONE 'Europe/Berlin') > %(von)s
                   GROUP BY 1, 2 ORDER BY 1, 2""", {"ids": volk_ids, "von": von, "bis": bis})
    return [_reihe("milbenfall", id_, [(z["t"], z["wert"]) for z in zeilen], TAG, zeilen[0]["berechnung"])
            for id_, zeilen in _nach_id(cur.fetchall()).items()]


def _regen(cur, stand_ids, von, bis, weite):
    """Regenmenge je Stunde oder Ortstag aus dem Zählerstand: Zuwachs je Messung; fällt der Zähler (Neustart der
    Station), zählt der neue Stand ab 0. Abschnitte mit Messungen, aber ohne Zuwachs, sind 0 – ohne Messung fehlen sie."""
    weite = TAG if weite >= TAG or bis - von > timedelta(days=14) and weite > STUNDE else max(STUNDE, weite)
    abschnitt = ("date_trunc('day', (zeit - interval '1 microsecond') AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin'"
                 if weite >= TAG else "date_bin(%(r)s, zeit - interval '1 microsecond', TIMESTAMPTZ '2000-01-01 00:00+00')")
    # 3 h Vorlauf, damit auch der erste Zuwachs im Zeitraum einen Vorgänger hat
    cur.execute(f"""SELECT stand_id, {abschnitt} AS t, sum(CASE WHEN wert >= davor THEN wert - davor ELSE wert END) AS wert
                    FROM (SELECT stand_id, zeit, wert, lag(wert) OVER (PARTITION BY stand_id, kanal_id ORDER BY zeit) AS davor
                          FROM messwert_bezug WHERE stand_id = ANY(%(ids)s) AND messgroesse_code = 'regen_summe'
                            AND qualitaet <> 'ungueltig' AND zeit > %(von)s::timestamptz - interval '3 hours' AND zeit <= %(bis)s) x
                    WHERE davor IS NOT NULL AND zeit > %(von)s GROUP BY 1, 2 ORDER BY 1, 2""",
                {"ids": stand_ids, "von": von, "bis": bis, "r": weite})
    return [_reihe("regen", id_, [(z["t"], round(z["wert"], 2)) for z in zeilen], weite, "regen_zuwachs@1",
                   summe=round(sum(z["wert"] for z in zeilen), 1))
            for id_, zeilen in _nach_id(cur.fetchall(), "stand_id").items()]


def auswerten(cur, volk_ids, reihen, von, bis, verdichtung="auto", wert="standard", mit_fehlcodes=False):
    if wert not in WERTE:
        raise Ungueltig("wert: " + ", ".join(WERTE))
    weite = rasterweite(von, bis, verdichtung)
    wahl = zerlegen(reihen)
    voelker = {v["id"]: v for v in voelker_im_zeitraum(cur, von, bis)}
    ids = [i for i in volk_ids if i in voelker]
    stand_ids = sorted({s for i in ids for s in voelker[i]["stand_ids"]})
    cur.execute("SELECT code, verdichtung, semantik FROM messgroesse")
    katalog = {r["code"]: r for r in cur.fetchall()}
    cur.execute("SELECT id, name FROM stand")
    staende = {r["id"]: r["name"] for r in cur.fetchall()}
    aus = []
    for w in wahl:
        s, bezug, code, _, _ = w
        if bezug == "rechnung":
            if code in ("tagesbilanz", "nachtmedian"):
                neu = _gewicht(cur, code, ids, von, bis)
            elif code == "milbenfall":
                neu = _milbenfall(cur, ids, von, bis)
            else:
                neu = _regen(cur, stand_ids, von, bis, weite)
        else:
            g = katalog.get(code)
            if g is None:
                raise Ungueltig(f"unbekannte Messgröße: {code}")
            fest = g["semantik"] in NUR_STANDARD or g["verdichtung"] in ("vektor", "keine")
            art = g["verdichtung"] if fest else WERTE[wert] or g["verdichtung"]
            neu = _messreihen(cur, w, ids if bezug == "volk" else stand_ids, von, bis, weite, aggregat(art), mit_fehlcodes)
            for x in neu:
                x["verdichtung"] = art
                if fest:                              # Mittel einer Richtung oder eines Zählers wäre falsch
                    x["min"] = x["mittel"] = x["max"] = None
        for x in neu:
            x["name"] = voelker[x["bezug_id"]]["name"] if x["bezug"] == "volk" else staende[x["bezug_id"]]
        reihenfolge = ids if any(x["bezug"] == "volk" for x in neu) else stand_ids
        aus += sorted(neu, key=lambda x: (reihenfolge.index(x["bezug_id"]), x["messstelle_id"] or 0))
    return {"von": von, "bis": bis, "raster_s": int(weite.total_seconds()), "voelker": [voelker[i] for i in ids], "reihen": aus}
