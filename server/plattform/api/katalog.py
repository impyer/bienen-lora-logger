# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Philipp Schnabel
"""Standardkatalog der Messgrößen, Kanalvorlagen für bekannte Geräte, Merkmale und Vorlagen der Checklisten.

Der Betrieb startet leer. Diese Listen übernimmt die Verwaltung erst auf Knopfdruck. Die Bedeutung der Quellfelder
folgt dem Kanalinventar (docs/architektur/messgroessen-kanalinventar.csv): Ein Feld wird nur dort vorgeschlagen, wo
seine Bedeutung belegt ist. FeuchteIn und Aux1–3 fehlen deshalb bewusst (Kanalinventar „OFFEN“).
"""
import json
from pathlib import Path

# code, name, einheit, semantik, verdichtung, achse, darstellung, farbe, öffentlich
MESSGROESSEN = [
    ("gewicht", "Gewicht", "kg", "momentan", "mittel", "gewicht", "linie", "#8a5a00", True),
    ("temperatur", "Temperatur", "°C", "momentan", "mittel", "temperatur", "linie", "#c0392b", True),
    ("feuchte", "Relative Feuchte", "%", "momentan", "mittel", "feuchte", "linie", "#2471a3", False),
    ("spannung", "Spannung", "V", "momentan", "letzter", "spannung", "stufe", "#7f8c8d", False),
    ("licht", "Helligkeit", "lx", "momentan", "max", "licht", "linie", "#d4ac0d", False),
    ("luftdruck", "Luftdruck", "hPa", "momentan", "mittel", "druck", "linie", "#5d6d7e", True),
    ("wind", "Windgeschwindigkeit", "m/s", "momentan", "mittel", "wind", "linie", "#17a589", True),
    ("windboe", "Windböe", "m/s", "spitze", "max", "wind", "punkte", "#0e6655", False),
    ("windrichtung", "Windrichtung", "°", "zirkulaer", "vektor", "richtung", "pfeile", "#117864", False),
    ("regen_summe", "Niederschlag (Zähler)", "mm", "unbekannte_summe", "keine", "regen", "balken", "#1f618d", False),
    ("regen_rate", "Regenrate", "mm/h", "momentan", "max", "regenrate", "balken", "#2e86c1", True),
    ("uv", "UV-Index", "", "momentan", "max", "uv", "linie", "#8e44ad", False),
]
MESSGROESSEN_FELDER = ("code", "name", "einheit", "semantik", "verdichtung", "achse", "darstellung", "farbe", "oeffentlich")

# Vorlage → Ziel der Zuordnung (volk/stand), Geräteart und Kanäle (Quellfeld, Messgröße, Zone der Messstelle)
VORLAGEN = {
    "beelogger": {
        "name": "beelogger LoRa (Funkformat 1/2, Formatter formatter/formatter.js)",
        "ziel": "volk", "art": "stockwaage",
        "kanaele": [("Gewicht", "gewicht", "waage"), ("TempIn", "temperatur", "brutnest"),
                    ("TempOut", "temperatur", "aussen"), ("FeuchteOut", "feuchte", "aussen"),
                    ("VBatt", "spannung", "elektronik")],
    },
    "s2120": {
        "name": "SenseCAP S2120 Wetterstation (Formatter formatter/s2120_beep_formatter.js)",
        "ziel": "stand", "art": "wetter",
        "kanaele": [("t", "temperatur", "luft_stand"), ("h", "feuchte", "luft_stand"), ("p_hpa", "luftdruck", "luft_stand"),
                    ("wind_ms", "wind", "luft_stand"), ("gust_ms", "windboe", "luft_stand"),
                    ("wind_dir_deg", "windrichtung", "luft_stand"), ("rain_mm", "regen_summe", "luft_stand"),
                    ("rain_mmh", "regen_rate", "luft_stand"), ("uv", "uv", "luft_stand"), ("l", "licht", "luft_stand")],
    },
}

# Steuerfelder des Funkformats (formatter/formatter.js, FPort 2): Formatkennung, Gerätezeit und Zustandsbits. Der
# Importer zählt sie wie jedes Feld ohne Kanal (K-06); als Messwert sind sie nicht gedacht und deshalb kein Hinweis
# „unbenanntes Feld“ (sonst gehen echte Hinweise in Dutzenden Meldungen unter, M-05).
STEUERFELDER = ("Format", "Messzeit_unix")
STEUERFELD_PRAEFIXE = ("Status.",)


def ist_steuerfeld(quellfeld):
    return quellfeld in STEUERFELDER or quellfeld.startswith(STEUERFELD_PRAEFIXE)


# ---------------------------------------------------------------- Merkmale und Checklisten (Vorbild BEEP)
#
# Alle Merkmale stammen aus der Kategorienliste von BEEP (daten/beep_kategorien.json, AGPL-3.0, Herkunft in
# daten/LIZENZ.md); aus ihnen stellt der Imker eigene Checklisten zusammen. EIGENE ergänzt, was BEEP nicht kennt.
WINDEL = "milben_windel"     # Sonderfall: Der Wert steht in varroa_messung (mit Liegedauer), nicht in durchsicht_wert
BEEP = json.loads((Path(__file__).resolve().parents[1] / "daten" / "beep_kategorien.json").read_text(encoding="utf-8"))

# (Code, Name, Eingabetyp, Einheit, Optionen, unter Gruppe/Merkmal, „ja“ ist auffällig, Beschreibung)
EIGENE = [
    ("weiselzellen", "Weiselzellen (Stadium)", "liste", None, ["keine", "Spielnäpfchen", "bestiftet", "verdeckelt"], "beep_333", False, None),
    ("weiselunruhe", "Weiselunruhe", "janein", None, None, "beep_333", True, None),
    ("volksstaerke", "Volksstärke", "bewertung", None, None, "beep_771", False, None),
    ("bienenseiten", "Dicht besetzte Wabenseiten", "zahl", "Seiten", None, "beep_771", False, "Zu vollen Wabenseiten zusammengezählt."),
    ("sanftmut", "Sanftmut", "bewertung", None, None, "beep_213", False, None),
    ("schwarmstimmung", "Schwarmstimmung", "janein", None, None, "beep_181", False, None),
    ("flugbetrieb", "Flugbetrieb", "liste", None, ["keiner", "wenig", "normal", "stark"], "beep_165", False, None),
    ("kotspuren", "Kotspuren", "janein", None, None, "beep_513", True, None),
    ("flugunfaehig", "Krabbelnde, flugunfähige Bienen", "janein", None, None, "beep_513", True, None),
    ("krankheitszeichen", "Auffälligkeiten / Krankheitszeichen", "text", None, None, "beep_513", False,
     "Amerikanische Faulbrut und Kleiner Beutenkäfer sind anzeigepflichtig: bei Verdacht das Veterinäramt informieren."),
    ("futtervorrat", "Futtervorrat", "liste", None, ["knapp", "ausreichend", "reichlich"], "beep_493", False, None),
    ("raum", "Platz im Volk", "liste", None, ["eng", "passend", "viel"], "beep_73", False, None),
    ("boden_gereinigt", "Boden gereinigt", "janein", None, None, "beep_73", False, None),
    ("maeuseschutz", "Mäuseschutz angebracht", "janein", None, None, "beep_73", False, None),
    ("co2_milben", "CO₂-Probe: Milben", "ganzzahl", "Milben", None, "beep_830", False, "Bienenprobe mit CO₂, Bienen gehen lebend zurück."),
    ("co2_bienen", "CO₂-Probe: Bienen", "ganzzahl", "Bienen", None, "beep_830", False, "Zahl der Bienen in der Probe, z. B. aus dem Gewicht."),
]


def _katalog():
    """BEEP-Merkmale und eigene Ergänzungen in Baumreihenfolge (Eltern vor Kindern, Ergänzungen am Ende ihrer Gruppe)."""
    felder = ("code", "name", "kurz", "eingabetyp", "einheit", "optionen", "beschreibung", "quelle", "auffaellig", "eltern")
    alle = [{**{f: m[f] for f in felder}, "eigen": False} for m in BEEP["merkmale"]]
    alle += [dict(zip(felder, (c, n, n, t, e, o, b, None, a, g))) | {"eigen": True} for c, n, t, e, o, g, a, b in EIGENE]
    kinder = {}
    for m in alle:
        kinder.setdefault(m["eltern"], []).append(m)

    def folge(eltern):
        for m in kinder.get(eltern, []):
            yield m
            yield from folge(m["code"])
    return list(folge(None))


KATALOG = _katalog()


# Vorlagen für Checklisten: (Name, ohne Öffnen der Beute, Beschreibung, Merkmale). Die EFSA-Arbeit HEALTHY-B (2016) empfiehlt
# Erhebungen mindestens nach der Auswinterung, in der Saison und vor der Einwinterung.
CHECKLISTE_NAME = "Durchsicht"
CHECKLISTE = ["koenigin_gesehen", "stifte", "offene_brut", "verdeckelte_brut", "brutwaben", "weiselzellen", "wabengassen",
              "volksstaerke", "sanftmut", "wabensitz", "schwarmstimmung", "futtervorrat", "futterwaben", "raum", "krankheitszeichen"]
KONTROLLE_NAME = "Völkerkontrolle"
VORLAGEN_LISTEN = [
    (CHECKLISTE_NAME, False, "Allgemeine Durchsicht", CHECKLISTE),
    (KONTROLLE_NAME, True, "Rundgang ohne Öffnen der Beute, auch im Winter",
     [WINDEL, "wabengassen", "futtervorrat", "flugbetrieb", "beep_463"]),
    ("BEEP-Standard", False, "Standard-Checkliste von BEEP (Beep v2)", BEEP["standardliste"]),
    ("Frühjahr", False, "Auswinterung: Königin, Brut, Futter, Boden",
     ["koenigin_gesehen", "stifte", "offene_brut", "verdeckelte_brut", "brutwaben", "beep_279", "wabengassen", "beep_166", "kotspuren",
      "futtervorrat", "futterwaben", "beep_866", "boden_gereinigt", "krankheitszeichen"]),
    ("Sommer", False, "Saison: Schwarmkontrolle, Platz, Honig, Milbenfall",
     ["koenigin_gesehen", "stifte", "brutwaben", "beep_279", "beep_412", "beep_417", "beep_807", "beep_918", "beep_943", "beep_944",
      "wabengassen", "sanftmut", "wabensitz", "beep_232", "beep_866", WINDEL, "krankheitszeichen", "beep_955", "beep_831"]),
    ("Herbst", False, "Einwinterung: Stärke, Futter, Gesundheit",
     ["koenigin_gesehen", "verdeckelte_brut", "brutwaben", "bienenseiten", "futtervorrat", "futterwaben", "maeuseschutz", WINDEL,
      "beep_515", "krankheitszeichen"]),
    ("Gesundes Volk (HCC)", False, "Sechs Bedingungen nach der Healthy Colony Checklist von Dick Rogers",
     ["beep_868", "beep_1349", "koenigin_gesehen", "beep_1351", "beep_1352", "beep_1350"]),
    ("Gesundheit", False, "Bei Auffälligkeiten: Brutbild, Krankheiten, Schädlinge",
     ["beep_279", "beep_286", "beep_463", "beep_464", "beep_465", "flugunfaehig", "kotspuren", WINDEL, "beep_515", "beep_545", "beep_551",
      "beep_569", "beep_582", "krankheitszeichen"]),
]
