# SPDX-License-Identifier: AGPL-3.0-only
# Copyright (C) 2018–2026 BEEP Foundation (Kategorien); Copyright (C) 2026 Philipp Schnabel (deutsche Begriffe)
"""Kategorien, die BEEP seit der Tabelle von 2018 ergänzt oder aus dem Checklisten-Editor genommen hat.

Quelle: Merkmalsbaum des Editors auf app.beep.nl/checklists, abgelesen am 23.12.2026 (791 Punkte, 5 Hauptgruppen; Nummern
bis 1499). Gegenüber 2018: 487 neu (davon 395 Einzelfelder der Liebefelder Methode, hier nicht übernommen), 85 entfallen,
einer verschoben. Die Eingabearten sind aus den Symbolen des Editors abgelesen; bei PCR-Wert (Zahl mit Komma) und PCR-Stufe ist die Art angenommen.
"""

# Heute nicht mehr im Editor, jeweils mit allem darunter: Bienenstand, Beute, Imker (Stammdaten); Herkunft des Volks, Zweck,
# Eigenschaften der Königin (in BEEP jetzt an der Königin selbst). Fotos lässt der Generator ohnehin aus.
ENTFALLEN = {1, 29, 658, 150, 867, 334}
VERSCHOBEN = {561: 514}                       # Wirbeltiere: eigene Frage statt unter Insekten
LIEBEFELD = 972

JA, WARN, ZAHL, KOMMA, TEXT, DATUM, WAHL, PUNKT, GRUPPE, PROZENT, STUFE = (
    "Boolean (yes = green)", "Boolean (yes = red)", "Number positive", "Number", "Text", "Date", "Dropdown list", "List item", "Label",
    "Number percentage", "Score severity (low-extreme)")


def _labor(gruppe, name, positiv, pcr, stufe=None, weitere=()):
    yield gruppe, 1424, name, GRUPPE
    yield positiv, gruppe, f"{name}: nachgewiesen", WARN
    yield pcr, gruppe, f"{name}: PCR-Wert", KOMMA
    if stufe:
        yield stufe, gruppe, f"{name}: PCR-Stufe", STUFE
    for i, text in weitere:
        yield i, gruppe, f"{name}: {text}", ZAHL


# (Nummer, unter Nummer, deutscher Name, Eingabeart wie in der Tabelle von 2018) in der Reihenfolge des Editors
NEU = [
    (1350, 73, "Platz passend", JA),
    (1491, 213, "Aggressionstest", GRUPPE), (1492, 1491, "Flaggentest (Aggression)", ZAHL), (1493, 1491, "Aggressionstest: Anmerkung", TEXT),
    (1348, 149, "Bienenmasse", GRUPPE), (1349, 1348, "Genügend Bienen", JA),
    (971, 771, "Foto von oben (Top Photo Analysis)", GRUPPE), (974, 971, "Bildpunkte Beute von oben", ZAHL),
    (975, 971, "Bildpunkte mit Bienen", ZAHL), (983, 971, "Volksgröße aus dem Foto", ZAHL),
    (969, 263, "Brut vorhanden", JA), (1490, 265, "Brutstadien: Anmerkung", TEXT),
    (1375, 430, "Wabenkäfig", PUNKT), (1413, 430, "stille Umweiselung", PUNKT),
    (1351, 475, "Genügend Nahrung", JA),
    (1371, 589, "Probennummer", TEXT),
    (1424, 589, "Laborbericht", GRUPPE), (1425, 1424, "Name des Labors", TEXT), (1426, 1424, "Datum der Untersuchung", DATUM),
    *_labor(1427, "Amerikanische Faulbrut (AFB)", 1428, 1429, 1430, [(1431, "koloniebildende Einheiten")]),
    *_labor(1432, "Europäische Faulbrut (EFB)", 1433, 1434, 1435),
    *_labor(1436, "Nosema apis", 1437, 1438, None, [(1440, "Sporenzahl")]),
    *_labor(1441, "Nosema ceranae", 1442, 1443, None, [(1445, "Sporenzahl")]),
    *_labor(1446, "Flügeldeformationsvirus A (DWV-A)", 1447, 1448, 1449),
    *_labor(1472, "Flügeldeformationsvirus B (DWV-B)", 1473, 1474, 1475),
    *_labor(1450, "Akute Bienenparalyse (ABPV)", 1451, 1452, 1453),
    *_labor(1454, "Chronische Bienenparalyse (CBPV)", 1455, 1456, 1457),
    *_labor(1458, "Schwarze Königinnenzellen (BQCV)", 1459, 1460, 1461),
    *_labor(1462, "Sackbrutvirus (SBV)", 1463, 1464, 1465),
    *_labor(1476, "Malpighamoeba (Amöbenruhr)", 1477, 1478),
    (1466, 1424, "Varroa im Labor", GRUPPE), (1467, 1466, "Milbenzahl im Labor", GRUPPE), (1468, 1467, "Labor: Ethanolmethode", ZAHL),
    (1469, 1467, "Labor: Mikroskop", ZAHL), (1470, 1467, "Labor: mindestens 100 Bienen", JA),
    (1471, 1424, "Laborbericht: Anmerkung", TEXT),
    (1352, 513, "Keine Stressfaktoren", JA),
    (1479, 513, "Pestizid-Schnelltest (LFD)", GRUPPE), (1480, 1479, "Schnelltest: Datum der Probe", DATUM),
    (1481, 1479, "Imidacloprid nachgewiesen", WARN), (1488, 1479, "Acetamiprid nachgewiesen", WARN),
    (1489, 1479, "Thiamethoxam nachgewiesen", WARN), (1484, 1479, "Schnelltest: Herkunft der Probe", WAHL),
    (1485, 1484, "Honigwabe", PUNKT), (1486, 1484, "Honigglas aus mehreren Völkern", PUNKT), (1487, 1484, "Honigglas aus diesem Volk", PUNKT),
    (1482, 1479, "Schnelltest: Anmerkung", TEXT),
    (1346, 514, "Auffälliges Verhalten", WARN), (1347, 1346, "Auffälliges Verhalten: Anmerkung", TEXT),
    (1419, 547, "Automatische Zählung", PROZENT), (1412, 751, "Raubmilben", PUNKT),
    (1495, 612, "Sonne auf der Beute", WAHL), (1496, 1495, "volle Sonne", PUNKT), (1497, 1495, "Halbschatten", PUNKT), (1498, 1495, "Schatten", PUNKT),
    (1499, 612, "Wetter: Anmerkung", TEXT),
]
FOTOS = {970, 973, 1483}                      # neue Fotofelder, noch keine Ablage
