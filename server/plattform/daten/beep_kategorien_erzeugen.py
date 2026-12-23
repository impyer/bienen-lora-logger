#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
# Copyright (C) 2018 BEEP Foundation (Kategorien, Übersetzungen); Copyright (C) 2026 Philipp Schnabel (Auswertung, deutsche Begriffe)
"""Erzeugt beep_kategorien.json aus der Kategorientabelle des BEEP-Quelltexts (AGPL-3.0, siehe LIZENZ.md).

    git clone https://github.com/beepnl/BEEP
    python3 server/plattform/daten/beep_kategorien_erzeugen.py BEEP/storage/app/new_taxonomy_tables.sql

Die Nummern (beep_id) sind die Kategorienummern von BEEP; dieselben stehen im Kontoexport und in der BEEP-API. Umgesetzt wird:
  * Auswahlpunkte (list_item) werden zu Optionen ihrer Frage, bei mehreren Ebenen mit Obergruppe („Viral: Sackbrutvirus“)
  * DE ergänzt fehlende und berichtigt missverständliche deutsche Begriffe; alle übrigen stammen aus BEEP
  * beep_nachtrag_2026.py bringt den Stand der Tabelle (2018) auf den heutigen des Checklisten-Editors
  * ausgelassen: Fotos (noch keine Ablage), BEEP-Interna (App, can_be_removed) und die Punkte, die in jedem Eintrag
    ohnehin stehen (Gesamteindruck, braucht Aufmerksamkeit, Notiz, Erinnerung)
"""
import json
import re
import sys
from pathlib import Path

from beep_nachtrag_2026 import ENTFALLEN, NEU, VERSCHOBEN

AUSLASSEN = {818, 913, 208, 755} | ENTFALLEN      # mit allem darunter
# Schon vorhandene Codes der Plattform behalten: gespeicherte Werte und der BEEP-Import hängen daran
CODES = {264: "brutwaben", 270: "stifte", 276: "offene_brut", 273: "verdeckelte_brut", 399: "koenigin_gesehen", 225: "wabensitz",
         775: "wabengassen", 494: "futterwaben", 911: "milben_windel"}
# Direkt wählbar statt erst nach „ja“ beim übergeordneten Punkt (BEEP: Zählung bzw. Honig)
DIREKT = {911: 830, 494: 493}
EINHEITEN = {"dm2": "dm²", "gr": "g", "ltr": "l", "p/100 B": "Milben je 100 Bienen", "p/rt": "Milben je Wabe", "p/d": "Milben", "bft": "Bft"}
TEXT = {659, 139, 666, 667, 669}      # Name, Reihenfolge, Telefon, E-Mail, Geschlecht: in BEEP ohne passende Eingabe
# Allein nicht verständliche Namen bekommen ihre Frage oder Gruppe vorangestellt („Schwarmzellen: Anzahl“)
ALLGEMEIN = {"Art", "Anmerkung", "Fläche", "Anzahl", "Kennung", "Name", "Ort", "Methode", "Status", "Datum", "Menge", "Menge (Volumen)",
             "Menge (Gewicht)", "Konzentration", "Mittel", "Typ", "Grund", "Nummer", "Bezug", "Farbe", "Aktion", "Zustand", "Ertrag", "Gewicht",
             "Liste", "gekauft", "begattet", "Länge", "Breite", "alle entfernt", "Anzahl entfernt", "Anzahl verblieben", "Anzahl der Rähmchen",
             "Ausrichtung", "Traditionell", "Modern", "Wirkung", "Jahr", "Pollen", "Honig", "Nektar", "Ableger", "Brutwaben", "Startdatum",
             "Enddatum", "in der Drohnenbrut", "Brut entfernt", "Geruch", "Rolle", "Bienenstand", "Puderzuckermethode", "Alkoholmethode",
             "Spülmittelmethode", "Unterart", "Schlupfdatum", "Generation"}
LANG = {595: "Varroabehandlung", 547: "Varroazählung", 794: "Zustand des Futtervorrats", 337: "Königin: Unterart", 335: "Königin: Kennung",
        352: "Königin: Schlupfdatum", 346: "Königin: Generation", 357: "Königin: Bezug", 364: "Königin: Herkunftsort", 368: "Königin: Farbe",
        369: "Königin: Länge", 854: "Königin gezeichnet", 370: "Königin: Zeichenfarbe", 383: "Königin: Nummer", 405: "Königin: Legeleistung",
        379: "Königin: Flügel geschnitten", 343: "Königin: Zuchtlinie", 345: "Mutterkönigin: Kennung", 31: "Beute: Name", 911: "Milbenfall (Windel)", 494: "Futterwaben (Honig)", 264: "Brutwaben", 80: "Leere Rähmchen im Brutraum", 82: "Leere Rähmchen im Honigraum"}

DE = {
    12: "Anzahl der Völker", 13: "Ausrichtung", 24: "verschieden", 26: "aktiv", 743: "nicht aktiv", 933: "fest", 934: "beweglich",
    935: "vorübergehend", 936: "beim Kunden", 937: "anderer", 30: "Kennung", 38: "Strohkorb", 39: "Lehmbeute", 41: "Klotzbeute",
    43: "Spaarkast", 47: "Oberträgerbeute (Top Bar)", 50: "Flow Hive", 55: "Beehaus", 56: "Trogbeute", 60: "Lockbeute", 63: "individuell",
    857: "Ablegerkasten (6 Rähmchen)", 858: "Ablegerkasten (3 Rähmchen)", 954: "Begattungskästchen", 931: "Apidea", 856: "MiniPlus",
    961: "Deutsch Normalmaß", 65: "Breite", 69: "Länge", 84: "Aufbau", 87: "Honigzargen", 89: "Rähmchen je Zarge", 91: "Ausrichtung",
    102: "Bauteil", 103: "Bauteil", 104: "Brutraum", 105: "Honigraum", 106: "Absperrgitter", 107: "Varroaschublade", 108: "Fluglochverschluss",
    109: "Futtereinrichtung", 111: "Fluglochgitter", 112: "leeres Rähmchen", 113: "Rähmchen mit Mittelwand", 114: "Rähmchen mit ausgebauter Wabe",
    115: "Blockrähmchen", 120: "Drohnenwabe", 123: "Boden", 740: "Kennung", 140: "Umstellung", 141: "Zielstand", 143: "Grund", 146: "Bestäubung",
    148: "allgemeine Umstellung", 149: "Bienenvolk", 150: "Herkunft", 151: "Art", 152: "Teilung", 153: "Ableger", 154: "Paketbienen",
    155: "eingefangener Schwarm", 162: "gekauft", 166: "Polleneintrag", 173: "Vorspiel", 180: "Datum des Reinigungsflugs", 185: "Wabenbau",
    188: "Sammelflug", 744: "Heimkehrende Bienen pro Minute", 213: "Eigenschaften", 214: "Temperament", 225: "Wabensitz", 239: "Frühjahrsentwicklung",
    246: "Überwinterungsfähigkeit", 290: "Hygieneverhalten", 297: "Propolisnutzung", 304: "Krankheitsresistenz", 327: "Geruch",
    318: "Nadeltest", 257: "Weiselzellen gebrochen", 258: "Flügel der Königin geschnitten", 259: "Kunstschwarm", 260: "Demaree-Verfahren",
    261: "Queen Includer", 264: "Brutwaben", 265: "Brutstadien", 868: "alle Stadien", 270: "Stifte (Eier)", 276: "Offene Brut (Larven)",
    273: "Verdeckelte Brut (Puppen)", 279: "Geschlossenheit des Brutbilds", 286: "Leere Zellen im Brutfeld", 334: "Eigenschaften", 335: "Kennung",
    337: "Unterart", 920: "Afrikanisch (scutellata)", 921: "Afrikanisiert (Hybrid)", 922: "Asiatisch (Apis cerana)", 923: "Buckfast",
    924: "Carnica", 925: "Kaukasisch (caucasica)", 926: "Dunkle Biene (mellifera)", 928: "Italienisch (ligustica)", 929: "Apis koschevnikovi",
    343: "Zuchtlinie", 345: "Kennung", 346: "Generation", 349: "P1", 350: "F1", 351: "F2", 352: "Schlupfdatum", 356: "Herkunft", 357: "Bezug",
    358: "selbst gezogen", 779: "vom Züchter", 367: "Kennzeichen", 369: "Länge", 370: "Zeichenfarbe", 373: "weiß", 374: "gelb", 375: "rot",
    376: "grün", 377: "blau", 379: "Flügel geschnitten", 854: "gezeichnet", 382: "Nummerierung", 383: "Nummer", 388: "Begattung", 389: "begattet",
    392: "nein", 394: "künstlich", 405: "Legeleistung", 399: "Königin anwesend", 412: "Weiselzellen", 416: "Spielnäpfchen", 914: "Anzahl",
    419: "Nachschaffungszellen", 916: "Anzahl", 807: "Anzahl", 944: "Anzahl", 915: "alle entfernt", 917: "alle entfernt", 918: "alle entfernt",
    945: "alle entfernt", 427: "Anzahl entfernt", 943: "Umweiselungszellen", 446: "Anzahl verblieben", 429: "Königin zugesetzt", 434: "Zusetzkäfig",
    435: "Nummer", 436: "Grund", 439: "alte Königin absichtlich entfernt", 440: "alte Königin fehlte", 441: "bessere Königin", 443: "Drohnen vorhanden",
    946: "Drohnenrahmen (ohne Mittelwand)", 948: "leere Wabe", 951: "keine Wabe", 448: "Volksvereinigung", 449: "vereinigt mit", 32: "Absperrgitter",
    453: "Bienen zugegeben", 458: "Anzahl", 459: "Verluste", 463: "Tote Bienen", 464: "Anzahl", 465: "Fundort", 468: "in der Beute",
    469: "unter der Beute", 470: "vor der Beute", 876: "Art", 769: "Volk verloren", 472: "Entnahme", 771: "Volksstärke", 774: "Waben mit Bienen",
    775: "Besetzte Wabengassen", 865: "Von Bienen besetzte Fläche", 776: "Teilung", 777: "Volk geteilt", 73: "Platz", 80: "im Brutraum",
    82: "im Honigraum", 866: "Platzangebot", 75: "zu wenig", 76: "genau richtig", 77: "geräumig", 78: "zu viel", 867: "Zweck", 196: "Paketbienen",
    197: "Gelée royale", 199: "Ableger", 202: "Bienengift", 203: "Vermietung von Völkern", 204: "Ausbildung", 792: "Königinnenzucht",
    960: "Wabenerneuerung", 134: "erneuerte Waben", 475: "Futter", 476: "Fütterung", 888: "Futtermittel", 486: "Rübenzucker", 855: "Futterteig (Fondant)",
    483: "Nektarwaben", 484: "Pollenersatz", 480: "Invertierter Rübenzuckersirup", 481: "Maissirup (HFCS)", 482: "Honigwaben", 780: "Zuckerlösung",
    832: "Menge (Volumen)", 844: "Menge (Volumen)", 860: "Menge (Volumen)", 890: "Menge (Gewicht)", 848: "Menge (Gewicht)", 861: "Menge (Gewicht)",
    493: "Vorrat", 794: "Zustand", 498: "Bienenbrot", 496: "Nektar", 500: "Tracht", 502: "Haupttracht", 892: "Trachtangebot", 510: "Wasserangebot",
    513: "Störungen", 514: "Art der Störung", 515: "Krankheiten durch Erreger", 516: "Bakteriell", 519: "Viral", 521: "Chronische Bienenparalyse (CBPV)",
    523: "Akute Bienenparalyse (ABPV)", 524: "Israelische Akute Paralyse (IAPV)", 525: "Kaschmir-Bienenvirus", 526: "Schwarze Königinnenzellen (BQCV)",
    527: "Cloudy-Wing-Virus", 530: "Flügeldeformationsvirus (DWV)", 531: "Kakugo-Virus", 533: "Invertebrate Iridescent Virus 6",
    535: "Tobacco-Ringspot-Virus", 536: "Lake-Sinai-Virus", 537: "Pilze", 541: "Nosema apis", 542: "Nosema ceranae", 543: "Einzeller", 544: "Amöbenkrankheit",
    545: "Parasitische Milben", 546: "Tracheenmilben", 550: "Tropilaelaps-Milben", 829: "Varroamilben", 551: "Insekten und andere Tiere",
    553: "Große Wachsmotte", 554: "Kleine Wachsmotte", 561: "Wirbeltiere", 565: "Säugetiere", 567: "Dachse", 568: "Bären", 569: "Andere Störungen",
    570: "unterkühlte Brut", 571: "überhitzte Bienen", 572: "Pestizidschaden", 573: "Weisellosigkeit, legende Arbeiterinnen", 574: "Völkerkollaps (CCD)",
    575: "lückige Brut", 576: "Verhungern", 577: "Schimmel", 578: "Räuberei", 580: "Bienenläuse", 581: "drohnenbrütige Königin", 582: "Schweregrad",
    600: "Mittel", 845: "Mittel", 602: "Wirkung", 608: "Störung behoben", 830: "Varroa", 750: "Chemisch", 751: "Ohne Chemie", 752: "Milchsäure",
    814: "Ameisensäure", 817: "Oxalsäure", 836: "Hiveclean, Bienenwohl oder Beevital", 837: "flumethrinhaltiges Mittel", 838: "amitrazhaltiges Mittel",
    839: "Tau-Fluvalinat-haltiges Mittel", 840: "coumaphoshaltiges Mittel", 841: "thymolhaltiges Mittel", 815: "Puderzucker", 842: "Drohnenbrut entnommen",
    843: "Wärmebehandlung", 835: "ätherisches Öl", 816: "anderes", 725: "in der Drohnenbrut", 727: "Puderzuckermethode", 728: "Alkoholmethode",
    729: "Spülmittelmethode", 911: "natürlicher Milbenfall (Windel)", 320: "Varroasensitive Hygiene (VSH)", 672: "Imkernummer", 683: "ökologisch",
    684: "konventionell", 685: "gewerblich", 686: "biodynamisch", 687: "naturnah", 688: "Rolle", 692: "Rolle bei der Durchsicht", 694: "Liste",
    702: "Wabenhonig", 957: "Menge", 806: "Verbliebene Honigwaben", 852: "Andere Erzeugnisse", 707: "Bienengift", 709: "Ableger", 706: "Gelée royale",
    615: "Außentemperatur", 620: "Luftfeuchte", 629: "Niederschlag", 621: "Bewölkung", 624: "klar", 625: "einige Wolken", 626: "stark bewölkt",
}
FLAECHE = {869, 870, 871, 872, 873, 896, 897, 899, 901}
# Beschreibungen aus der Fachliteratur (eigene Zusammenfassung); EFSA 2016, HEALTHY-B
HEALTHY_B = "https://doi.org/10.2903/j.efsa.2016.4578"
TEXTE = {
    399: "Königin auf den Waben gefunden. Auch 1 bis 3 Tage alte Eier zeigen, dass sie da ist.",
    854: "Nur mit Zeichnung und Aufzeichnung lässt sich ihr Alter verfolgen.",
    868: "Eier, Larven und Puppen zusammen zeigen, ob die Königin der Jahreszeit entsprechend legt.",
    286: "Raute von 10 × 10 cm auf verdeckelte Arbeiterinnenbrut legen und leere Zellen zählen. Mehr als 10 % können auf ein Problem hinweisen.",
    865: "Von Bienen bedeckte Wabenfläche schätzen, möglichst zu zweit und unabhängig voneinander.",
    463: "Unerwartet viele tote Bienen im Stock oder vor dem Flugloch.",
}
# Healthy Colony Checklist (Dick Rogers, Bayer Bee Care), zur freien Verwendung und Anpassung veröffentlicht; eigene Kurzfassung.
# Der jeweilige Punkt heißt in BEEP gleich, dass er daher stammt, ist aus dem Wortlaut geschlossen.
HCC = "https://beeculture.com/?p=28522"
TEXTE_HCC = {
    1349: "Genug Bienen verschiedenen Alters, um die Brut zu pflegen und alle Arbeiten im Stock zu erledigen.",
    1351: "Tracht und Vorräte reichen aus und sind vielseitig genug.",
    1352: "Nichts erkennbar, was Überleben oder Entwicklung beeinträchtigt, z. B. Krankheit, Schädlinge, Umgebung oder Räuberei.",
    1350: "Nicht zu viel und nicht zu wenig Raum, sauber und zu verteidigen, mit Platz für Brut und Futter.",
}


def tabelle(sql, name):
    """Zeilen aller INSERT-Anweisungen einer Tabelle (phpMyAdmin-Dump) als Wörterbücher."""
    aus = []
    for m in re.finditer(rf"INSERT INTO `{name}` \(([^)]*)\) VALUES\n", sql):
        spalten, i = re.findall(r"`(\w+)`", m.group(1)), m.end()
        muster = re.compile(r"\s*(?:'((?:[^'\\]|\\.|'')*)'|([^,')]+))\s*([,)])", re.S)
        while True:
            while sql[i] in " \n,":
                i += 1
            if sql[i] == ";":
                break
            i, zeile, ende = i + 1, [], ","
            while ende == ",":
                w = muster.match(sql, i)
                text, roh, ende = w.groups()
                zeile.append(re.sub(r"\\(.)", lambda x: {"n": "\n", "r": "", "t": " "}.get(x[1], x[1]), text).replace("''", "'")
                             if text is not None else None if roh.strip() == "NULL" else int(float(roh)))
                i = w.end()
            aus.append(dict(zip(spalten, zeile, strict=True)))
    return aus


def main(pfad):
    sql = Path(pfad).read_text(encoding="utf-8")
    eingabe = {i["id"]: i["name"] for i in tabelle(sql, "category_inputs")}
    einheit = {p["id"]: p["abbreviation"] for p in tabelle(sql, "physical_quantities")}
    sprache = {s["id"]: s["twochar"] for s in tabelle(sql, "languages")}
    beep_de = {t["name"]: t["translation"] for t in tabelle(sql, "translations") if t["type"] == "category" and sprache[t["language_id"]] == "de"}
    kat = {k["id"]: k for k in tabelle(sql, "categories")}
    stand_2018 = len(kat)
    for i, eltern in VERSCHOBEN.items():
        kat[i]["parent_id"] = eltern
    hinten = max(k["_lft"] for k in kat.values())
    for r, (i, eltern, name, _) in enumerate(NEU, start=1):          # neue Punkte hinter ihre älteren Geschwister
        kat[i] = {"id": i, "parent_id": eltern, "name": name, "_lft": hinten + r, "physical_quantity_id": None}
    DE.update({i: name for i, _, name, _ in NEU})
    neu = {i for i, *_ in NEU}
    kinder = {}
    for k in sorted(kat.values(), key=lambda k: k["_lft"]):
        kinder.setdefault(k["parent_id"], []).append(k["id"])
    typ = {i: eingabe.get(k.get("category_input_id"), "Label") for i, k in kat.items()} | {i: t for i, _, _, t in NEU}
    typ.update({i: "Dropdown list" for i in VERSCHOBEN})

    def wort(i):
        return DE.get(i) or ("Fläche" if i in FLAECHE else beep_de.get(kat[i]["name"]) or kat[i]["name"].replace("_", " ").capitalize())

    def optionen(i, ober=None):
        """Auswahlpunkte unter einer Frage; Zwischenebenen als Obergruppe der ersten Ebene (Virenfamilien entfallen)."""
        for j in kinder.get(i, []):
            if typ[j] == "List item":
                yield f"{ober}: {wort(j)}" if ober else wort(j)
            else:
                yield from optionen(j, ober or wort(j))

    def art(i):
        t, leer = typ[i], not kinder.get(i)
        if i in TEXT:
            return "text"
        if t == "Image" or kat[i]["name"] == "photo":
            return None
        if t == "Options" or t == "Dropdown list":
            return "liste"
        if t == "List" and not leer and all(typ[j] == "List item" for j in kinder[i]):
            return "mehrfach"
        if t in ("Label", "List"):
            return None if leer else "gruppe"
        if t.startswith("Score severity"):
            return "liste"
        return {"Boolean (yes = green)": "janein", "Boolean (yes = red)": "janein", "Date": "datum", "Smileys (3)": "smileys",
                "Score (0-5)": "bewertung", "Number positive": "ganzzahl", "Number 0 decimals (whole)": "ganzzahl", "Number": "zahl",
                "Number percentage": "zahl", "Number 1 decimal": "zahl", "Number 2 decimal": "zahl"}.get(t, "text")

    aus = []

    def ablegen(i, eltern, frage):
        """frage: Name des nächsten Merkmals darüber (dann ist dieses ein Unterpunkt), sonst None."""
        a = None if i in AUSLASSEN else art(i)
        if a is None:
            return
        code, name = CODES.get(i, f"beep_{i}"), wort(i)
        opt = ["gering", "mittel", "stark", "extrem"] if typ[i].startswith("Score severity") else list(optionen(i)) if a in ("liste", "mehrfach") else None
        gruppe = wort(kat[i]["parent_id"]) if kat[i]["parent_id"] else None
        # Außerhalb des Baums muss der Name allein verständlich sein („Schwarmzellen: Anzahl“)
        ober = frage or (gruppe if gruppe != name else None)
        lang = LANG.get(i) or (name if i in neu else None) or (f"{ober}: {name}" if a != "gruppe" and ober and name in ALLGEMEIN else name)
        if i in CODES:
            lang = LANG.get(i, name)
        aus.append({"code": code, "beep_id": i, "name": lang, "kurz": name, "eingabetyp": a,
                    "einheit": None if a in ("gruppe", "janein") else "%" if typ[i] == "Number percentage" else EINHEITEN.get(u := einheit.get(kat[i]["physical_quantity_id"]), u),
                    "optionen": opt, "auffaellig": typ[i] == "Boolean (yes = red)", "beschreibung": TEXTE.get(i) or TEXTE_HCC.get(i),
                    "quelle": HEALTHY_B if i in TEXTE else HCC if i in TEXTE_HCC else None, "eltern": eltern})
        if a not in ("liste", "mehrfach"):
            for j in kinder.get(i, []):
                if j not in DIREKT:
                    ablegen(j, code, frage if a == "gruppe" else lang)
            for j, ziel in DIREKT.items():
                if ziel == i:
                    ablegen(j, code, None)

    for i in kinder[None]:
        ablegen(i, None, None)
    # Zweige ohne eine einzige Frage entfallen
    while leer := [m for m in aus if m["eingabetyp"] == "gruppe" and not any(k["eltern"] == m["code"] for k in aus)]:
        aus = [m for m in aus if m not in leer]
    # Reihenfolge der Hauptgruppen: was bei einer Durchsicht gebraucht wird, zuerst
    haupt = {m["code"]: r for r, m in enumerate(sorted((m for m in aus if m["eltern"] is None),
                                                       key=lambda m: [149, 475, 513, 698, 612].index(m["beep_id"])))}
    oben = {}
    for m in aus:
        oben[m["code"]] = m["code"] if m["eltern"] is None else oben[m["eltern"]]
    aus.sort(key=lambda m: haupt[oben[m["code"]]])
    da = {m["beep_id"]: m["code"] for m in aus if m["eingabetyp"] != "gruppe"}
    liste = next(c["id"] for c in tabelle(sql, "checklists") if c["type"] == "beep_v2")
    standard = [da[c["category_id"]] for c in sorted((c for c in tabelle(sql, "checklist_category") if c["checklist_id"] == liste),
                                                     key=lambda c: c["order"] or 0) if c["category_id"] in da]
    d = {"quelle": "https://github.com/beepnl/BEEP storage/app/new_taxonomy_tables.sql (Stand 16.07.2018); Nachtrag aus dem Editor auf app.beep.nl, 23.12.2026", "lizenz": "AGPL-3.0-only",
         "kategorien_2018": stand_2018, "nachgetragen": len(NEU), "standardliste": standard, "merkmale": aus}
    ziel = Path(__file__).with_name("beep_kategorien.json")
    kopf = json.dumps({k: w for k, w in d.items() if k != "merkmale"}, ensure_ascii=False)[:-1]
    ziel.write_text(kopf + ', "merkmale": [\n' + ",\n".join(json.dumps(m, ensure_ascii=False) for m in aus) + "\n]}\n", encoding="utf-8")
    print(f"{stand_2018} Kategorien von 2018, {len(NEU)} nachgetragen → {sum(m['eingabetyp'] != 'gruppe' for m in aus)} Merkmale in {sum(m['eingabetyp'] == 'gruppe' for m in aus)} Gruppen, "
          f"{sum(len(m['optionen'] or []) for m in aus)} Auswahlmöglichkeiten; Standardliste {len(standard)}")


if __name__ == "__main__":
    main(sys.argv[1])
