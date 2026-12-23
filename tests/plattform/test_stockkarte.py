# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests der Stockkarte (server/plattform/api/stockkarte.py, stockkarte_api.py; Phase C, Teil 2).

Aufruf:
    pip install -r server/plattform/requirements.txt
    BIENEN_TEST_DSN="host=… dbname=bienen_test user=…" python3 tests/plattform/test_stockkarte.py

Teil 1 (ohne Datenbank): Werteprüfung je Eingabetyp, Schutz der schreibenden Endpunkte (auch DELETE), Eingaben.
Teil 2 (PostgreSQL ab 16): Checkliste mit Version (K-10), Durchsicht für mehrere Völker mit Werten, Korrektur der
Uhrzeit (K-03), Maßnahme als Zeitpunkt und Zeitraum (K-04), Varroa Windel und Puderzucker, Aufgaben mit Fälligkeit,
Löschen, Konflikte. Schema 'bienen' der Testdatenbank wird gelöscht. Ohne Datenbank: Teil 2 NICHT GELAUFEN, Rückgabe 2.
"""
import os
import pathlib
import sys
import traceback
from datetime import datetime, timedelta, timezone

WURZEL = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WURZEL / "server" / "plattform"))
from api import katalog  # noqa: E402
from api.anmeldung import passwort_hash  # noqa: E402
from api.stammdaten import Konflikt  # noqa: E402
from api.stockkarte import _wert_spalten  # noqa: E402

DSN = os.environ.get("BIENEN_TEST_DSN", "")
PASSWORT = "test-passwort-1234"
SCHLUESSEL = "s" * 40
TESTS, Z = [], {}
T0 = datetime(2026, 10, 1, tzinfo=timezone.utc)


def test(name, db=False):
    def deko(fn):
        fn.testname, fn.db = name, db
        TESTS.append(fn)
        return fn
    return deko


def konflikt(fn, *a):
    try:
        fn(*a)
    except Konflikt as e:
        return str(e)
    raise AssertionError(f"kein Konflikt für {a}")


# ================================================================ Teil 1: ohne Datenbank

@test("Werte je Eingabetyp: ja/nein, Zahl, ganze Zahl, Bewertung 1–5, Liste, Datum, Text")
def _():
    m = lambda typ, optionen=None: {"eingabetyp": typ, "name": typ, "optionen": optionen}  # noqa: E731
    assert _wert_spalten(m("janein"), True) == (None, None, True)
    assert "ja oder nein" in konflikt(_wert_spalten, m("janein"), 1)
    assert _wert_spalten(m("zahl"), 2.5) == (2.5, None, None)
    assert "ganze Zahl" in konflikt(_wert_spalten, m("ganzzahl"), 2.5)
    assert "nicht negativ" in konflikt(_wert_spalten, m("ganzzahl"), -1)
    assert "Zahl erwartet" in konflikt(_wert_spalten, m("zahl"), True)
    assert _wert_spalten(m("bewertung"), 5) == (5, None, None)
    assert "1 bis 5" in konflikt(_wert_spalten, m("bewertung"), 6)
    assert _wert_spalten(m("liste", ["knapp", "reichlich"]), "knapp") == (None, "knapp", None)
    assert "unbekannte Auswahl" in konflikt(_wert_spalten, m("liste", ["knapp"]), "viel")
    assert _wert_spalten(m("datum"), "2026-10-20") == (None, "2026-10-20", None)
    assert "Datum" in konflikt(_wert_spalten, m("datum"), "20.10.2026")
    assert "keinen Wert" in konflikt(_wert_spalten, m("gruppe"), "x")
    assert _wert_spalten(m("smileys"), 3) == (3, None, None) and "1 (schlecht)" in konflikt(_wert_spalten, m("smileys"), 0)
    prozent = {**m("zahl"), "einheit": "%"}
    assert _wert_spalten(prozent, 12.5) == (12.5, None, None) and "0 bis 100" in konflikt(_wert_spalten, prozent, 101)
    orte = m("mehrfach", ["in der Beute", "unter der Beute", "vor der Beute"])
    assert _wert_spalten(orte, ["vor der Beute", "in der Beute"]) == (None, "in der Beute; vor der Beute", None)
    assert _wert_spalten(orte, "in der Beute; vor der Beute")[1] == "in der Beute; vor der Beute"
    assert "unbekannte Auswahl" in konflikt(_wert_spalten, orte, ["im Honig"]) and "unbekannte Auswahl" in konflikt(_wert_spalten, orte, [])


@test("Katalog: BEEP-Liste vollständig und mit ihren Nummern, Baum geschlossen, Vorlagen nur mit bekannten Merkmalen")
def _():
    from api import stockkarte as sk
    k = {x["code"]: x for x in katalog.KATALOG}
    assert len(k) == len(katalog.KATALOG), "Code doppelt"
    beep = {m["beep_id"]: m for m in katalog.BEEP["merkmale"]}
    # Tabelle von 2018 plus Nachtrag aus dem heutigen Editor (abgelesen am 23.12.2026), ohne Liebefelder Einzelfelder
    assert (katalog.BEEP["kategorien_2018"], katalog.BEEP["nachgetragen"], len(beep)) == (551, 89, 268)
    assert all(m["code"] in k for m in beep.values())
    assert {beep[m["beep_id"]]["code"] for m in beep.values() if m["eltern"] is None} == {f"beep_{i}" for i in (149, 475, 513, 698, 612)}
    assert not {1, 29, 658, 150, 334, 867, 972} & set(beep), "steht heute nicht mehr im Editor"
    assert beep[1349]["name"] == "Genügend Bienen" and "Ohne Chemie: Raubmilben" in beep[845]["optionen"] and beep[561]["eltern"] == "beep_514"
    # Nummern, die im BEEP-Konto benutzt werden (Projektdokument beep-stockkarte-setup)
    soll = {264: "Brutwaben", 494: "Futterwaben (Honig)", 955: "Honigwaben", 399: "Königin anwesend", 911: "Milbenfall (Windel)",
            727: "Varroazählung: Puderzuckermethode", 595: "Varroabehandlung", 845: "Varroabehandlung: Mittel", 885: "Volk vereinigt"}
    assert {i: beep[i]["name"] for i in soll} == soll
    assert "Chemisch: Ameisensäure" in beep[845]["optionen"] and "Pilze: Kalkbrut" in beep[515]["optionen"]
    for x in katalog.KATALOG:
        assert x["eltern"] is None or list(k).index(x["eltern"]) < list(k).index(x["code"]), x["code"]
        assert (x["eingabetyp"] in ("liste", "mehrfach")) == bool(x["optionen"]), x["code"]
        assert not any("; " in o for o in x["optionen"] or []), "Trennzeichen der Mehrfachauswahl"
    namen = [x["name"] for x in k.values() if x["eingabetyp"] != "gruppe"]
    assert len(namen) == len(set(namen)), [n for n in set(namen) if namen.count(n) > 1]
    baum = {x["code"]: x for x in sk.merkmalskatalog()["merkmale"]}
    assert (baum["beep_807"]["hauptgruppe"], baum["beep_807"]["gruppe"], baum["beep_807"]["eltern"]) == ("Bienenvolk", "Königin", "beep_417")
    assert (baum["beep_1428"]["gruppe"], baum["beep_1428"]["eltern"]) == ("Labortest › Laborbericht › Amerikanische Faulbrut (AFB)", None)
    for name, _, _, codes in katalog.VORLAGEN_LISTEN:
        assert len(codes) == len(set(codes)) and all(c in k and k[c]["eingabetyp"] != "gruppe" for c in codes), name
    # Unterpunkt bringt die Fragen darüber mit
    assert sk._mit_eltern(["beep_807", "brutwaben"]) == ["beep_412", "beep_417", "beep_807", "brutwaben"]


class Keine:
    def __call__(self):
        return self

    def cursor(self):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, *a, **k):
        raise AssertionError("Datenbank angesprochen, obwohl die Anfrage abgelehnt werden musste")

    def commit(self):
        raise AssertionError("Commit bei abgelehnter Anfrage")

    def rollback(self):
        pass

    def close(self):
        pass


@test("Schreiben: CSRF auch bei DELETE und PUT, Eingaben geprüft (422) ohne Datenbankzugriff")
def _():
    from fastapi.testclient import TestClient

    from api import app as app_modul
    k = {"dsn": "-", "passwort_hash": passwort_hash(PASSWORT), "sitzungsschluessel": SCHLUESSEL, "cookie_sicher": False}
    c = TestClient(app_modul.erstellen(k, verbinden=Keine(), verbinden_schreiben=Keine()))
    assert c.delete("/api/stockkarte/durchsichten/1").status_code == 401
    c.post("/api/anmelden", json={"passwort": PASSWORT})
    t = {"X-CSRF-Token": c.get("/api/sitzung").json()["csrf"]}
    assert c.delete("/api/stockkarte/durchsichten/1").status_code == 403
    assert c.put("/api/stockkarte/massnahmen/1", json={}).status_code == 403
    assert c.post("/api/stockkarte/durchsichten", json={"volk_ids": [], "zeit": "2026-10-01T10:00:00Z"}, headers=t).status_code == 422
    assert c.post("/api/stockkarte/durchsichten", json={"volk_ids": [1], "zeit": "2026-10-01T10:00:00"}, headers=t).status_code == 422
    assert c.post("/api/stockkarte/massnahmen", json={"volk_ids": [1], "art": "baden", "von": "2026-10-01T10:00:00Z"}, headers=t).status_code == 422
    assert c.post("/api/stockkarte/varroa", json={"volk_ids": [1], "methode": "windel", "von": "2026-10-01T10:00:00Z",
                                                  "bis": "2026-10-02T10:00:00Z", "milben": -1}, headers=t).status_code == 422
    assert c.post("/api/stockkarte/aufgaben", json={"faellig_am": "morgen", "text": "x"}, headers=t).status_code == 422


# ================================================================ Teil 2: mit Datenbank

def post(pfad, daten, soll=200, methode="post"):
    r = getattr(Z["c"], methode)("/api/" + pfad, json=daten, headers={"X-CSRF-Token": Z["csrf"]})
    assert r.status_code == soll, (pfad, r.status_code, r.text)
    return r.json()


def entfernen(pfad, soll=200):
    r = Z["c"].delete("/api/" + pfad, headers={"X-CSRF-Token": Z["csrf"]})
    assert r.status_code == soll, (pfad, r.status_code, r.text)
    return r.json()


def holen(pfad, **p):
    r = Z["c"].get("/api/" + pfad, params=p)
    assert r.status_code == 200, (pfad, r.status_code, r.text)
    return r.json()


def ereignisse(volk):
    return holen(f"voelker/{volk}/ereignisse", von="2026-09-01T00:00:00Z", bis="2026-12-01T00:00:00Z")


@test("Löschen nur aus Stockkarten-Tabellen (Weißliste), auch ohne Datenbank")
def _():
    from api import stockkarte as sk
    for tabelle in ("volk", "messwert", "massnahme; DROP TABLE volk"):
        try:
            sk.loeschen(None, tabelle, 1)
            raise AssertionError(f"{tabelle} nicht abgelehnt")
        except ValueError:
            pass


@test("Vorbereitung: zwei Völker am Stand, drittes aufgelöst; Standard-Checkliste, zweimal dieselbe Version", db=True)
def _():
    import psycopg
    from fastapi.testclient import TestClient

    from api import app as app_modul
    with psycopg.connect(DSN, autocommit=True) as con:
        con.execute((WURZEL / "server" / "datenbank" / "schema.sql").read_text(encoding="utf-8"))
    k = {"dsn": DSN, "passwort_hash": passwort_hash(PASSWORT), "sitzungsschluessel": SCHLUESSEL, "cookie_sicher": False}
    c = TestClient(app_modul.erstellen(k))
    c.post("/api/anmelden", json={"passwort": PASSWORT})
    Z.update(c=c, csrf=c.get("/api/sitzung").json()["csrf"])
    assert holen("stockkarte/checklisten") == []
    stand = post("verwaltung/staende", {"name": "Hauptstand"})["id"]
    for i in (1, 2, 3):
        Z[f"v{i}"] = post("verwaltung/voelker", {"name": f"Volk {i}", "zeit": T0.isoformat(), "stand_id": stand, "platz": i,
                                                 "beute": {"bezeichnung": f"Beute {i}"}})["id"]
    post(f"verwaltung/voelker/{Z['v3']}/aufloesen", {"zeit": "2026-10-10T00:00:00Z"})
    v1 = post("stockkarte/checkliste/standard", {"zeit": T0.isoformat()})["version_id"]
    assert post("stockkarte/checkliste/standard", {"zeit": T0.isoformat()})["version_id"] == v1
    liste = holen("stockkarte/checklisten")
    assert len(liste) == 1 and liste[0]["version"] == 1 and len(liste[0]["merkmale"]) == len(katalog.CHECKLISTE)
    m = liste[0]["merkmale"][0]
    assert (m["code"], m["hauptgruppe"], m["gruppe"]) == ("koenigin_gesehen", "Bienenvolk", "Königin") and "efsa" in m["quelle"], m
    Z["version"] = v1


@test("Durchsicht für zwei Völker mit Werten; Werte in Reihenfolge der Checkliste im Cockpit", db=True)
def _():
    werte = {"koenigin_gesehen": True, "brutwaben": 6, "sanftmut": 4, "futtervorrat": "ausreichend", "krankheitszeichen": "",
             "schwarmstimmung": False}
    r = post("stockkarte/durchsichten", {"volk_ids": [Z["v1"], Z["v2"]], "zeit": "2026-10-05T14:30:00+02:00",
                                         "checkliste_version_id": Z["version"], "notiz": "ruhig", "werte": werte})
    assert len(r["ids"]) == 2
    Z["d1"] = r["ids"][0]
    d = ereignisse(Z["v1"])["durchsichten"]
    assert len(d) == 1 and d[0]["zeit"].startswith("2026-10-05T12:30") and d[0]["notiz"] == "ruhig"
    assert [w["code"] for w in d[0]["werte"]] == ["koenigin_gesehen", "brutwaben", "sanftmut", "schwarmstimmung", "futtervorrat"]
    assert d[0]["werte"][0]["wert"] is True and d[0]["werte"][1]["wert"] == 6 and d[0]["werte"][4]["wert"] == "ausreichend"
    assert len(ereignisse(Z["v2"])["durchsichten"]) == 1


@test("Durchsicht: falscher Wert, fremdes Merkmal, aufgelöstes Volk → 409 ohne Teilanlage", db=True)
def _():
    p = {"volk_ids": [Z["v1"]], "zeit": "2026-10-06T10:00:00Z", "checkliste_version_id": Z["version"]}
    assert "1 bis 5" in post("stockkarte/durchsichten", {**p, "werte": {"sanftmut": 9}}, 409)["detail"]
    assert "gehört nicht" in post("stockkarte/durchsichten", {**p, "werte": {"kaffee": 1}}, 409)["detail"]
    r = post("stockkarte/durchsichten", {**p, "volk_ids": [Z["v1"], Z["v3"]], "zeit": "2026-10-12T10:00:00Z"}, 409)
    assert "aufgelöst" in r["detail"]
    assert len(ereignisse(Z["v1"])["durchsichten"]) == 1, "Volk 1 darf keinen Teileintrag bekommen"
    assert "noch nicht entstanden" in post("stockkarte/durchsichten", {**p, "zeit": "2026-09-01T10:00:00Z"}, 409)["detail"]


@test("Korrektur: übernommene Uhrzeit (nur_datum) wird mit neuer Zeit exakt (K-03); Werte ersetzt", db=True)
def _():
    d = post("stockkarte/durchsichten", {"volk_ids": [Z["v2"]], "zeit": "2026-10-07T10:00:00Z", "zeitgenauigkeit": "nur_datum",
                                         "checkliste_version_id": Z["version"]})["ids"][0]
    r = post(f"stockkarte/durchsichten/{d}", {"zeit": "2026-10-07T14:00:00Z", "werte": {"brutwaben": 5}}, methode="put")
    assert r["zeitgenauigkeit"] == "exakt"
    e = holen(f"stockkarte/eintrag/durchsicht/{d}")
    assert e["zeit"].startswith("2026-10-07T14:00") and [w["code"] for w in e["werte"]] == ["brutwaben"]
    r = post(f"stockkarte/durchsichten/{d}", {"zeit": "2026-10-07T14:00:00Z", "zeitgenauigkeit": "geschaetzt"}, methode="put")
    assert r["zeitgenauigkeit"] == "geschaetzt"
    Z["d2"] = d


@test("Maßnahme: Zeitpunkt als 1-Minuten-Zeitraum, Behandlung als Band (K-04), Ende vor Beginn → 409", db=True)
def _():
    ids = post("stockkarte/massnahmen", {"volk_ids": [Z["v1"], Z["v2"]], "art": "behandlung", "von": "2026-10-01T08:00:00Z",
                                         "bis": "2026-10-11T08:00:00Z", "mittel": "Ameisensäure 60 %", "menge": 60, "einheit": "ml"})["ids"]
    f = post("stockkarte/massnahmen", {"volk_ids": [Z["v1"]], "art": "fuetterung", "von": "2026-10-03T15:00:00Z", "menge": 10,
                                       "einheit": "kg", "durchsicht_id": Z["d1"]})["ids"][0]
    m = {x["art"]: x for x in ereignisse(Z["v1"])["massnahmen"]}
    assert (m["behandlung"]["von"][:16], m["behandlung"]["bis"][:16]) == ("2026-10-01T08:00", "2026-10-11T08:00")
    assert m["fuetterung"]["bis"][:16] == "2026-10-03T15:01"
    assert "nach dem Beginn" in post("stockkarte/massnahmen", {"volk_ids": [Z["v1"]], "art": "ernte", "von": "2026-10-05T10:00:00Z",
                                                               "bis": "2026-10-05T09:00:00Z"}, 409)["detail"]
    post(f"stockkarte/massnahmen/{ids[1]}", {"art": "behandlung", "von": "2026-10-01T08:00:00Z", "bis": "2026-10-12T08:00:00Z",
                                             "mittel": "Ameisensäure 60 %"}, methode="put")
    assert ereignisse(Z["v2"])["massnahmen"][0]["bis"][:10] == "2026-10-12"
    Z["fuetterung"] = f


@test("Varroa: Windel mit Milben pro Tag, Puderzucker ohne; Ende vor Beginn → 409", db=True)
def _():
    post("stockkarte/varroa", {"volk_ids": [Z["v1"]], "methode": "windel", "von": "2026-10-12T10:00:00Z",
                               "bis": "2026-10-15T10:00:00Z", "milben": 45})
    post("stockkarte/varroa", {"volk_ids": [Z["v1"]], "methode": "puderzucker", "von": "2026-10-16T10:00:00Z",
                               "bis": "2026-10-16T10:20:00Z", "milben": 3, "anmerkung": "50 g Bienen"})
    v = {x["methode"]: x for x in ereignisse(Z["v1"])["varroa"]}
    assert float(v["windel"]["milben_pro_tag"]) == 15.0 and v["windel"]["berechnung"] == "varroa_pro_tag@1"
    assert v["puderzucker"]["milben_pro_tag"] is None and v["puderzucker"]["milben"] == 3
    assert "nach dem Beginn" in post("stockkarte/varroa", {"volk_ids": [Z["v1"]], "methode": "windel", "von": "2026-10-15T10:00:00Z",
                                                           "bis": "2026-10-12T10:00:00Z", "milben": 1}, 409)["detail"]
    Z["puder"] = v["puderzucker"]["id"]


@test("Ändern: Varroa (Milben, Ende), Maßnahme (Ende eines Bands); Eintrag zum Bearbeiten liest die neuen Werte", db=True)
def _():
    w = [v for v in ereignisse(Z["v1"])["varroa"] if v["methode"] == "windel"][0]
    post(f"stockkarte/varroa/{w['id']}", {"methode": "windel", "von": "2026-10-12T10:00:00Z", "bis": "2026-10-16T10:00:00Z",
                                           "milben": 60}, methode="put")
    n = holen(f"stockkarte/eintrag/varroa/{w['id']}")
    assert n["milben"] == 60 and n["bis"].startswith("2026-10-16T10:00"), n
    w2 = [v for v in ereignisse(Z["v1"])["varroa"] if v["id"] == w["id"]][0]
    assert float(w2["milben_pro_tag"]) == 15.0, w2               # 60 Milben in 4 Tagen
    b = [m for m in ereignisse(Z["v1"])["massnahmen"] if m["art"] == "behandlung"][0]
    post(f"stockkarte/massnahmen/{b['id']}", {"art": "behandlung", "von": b["von"], "bis": "2026-10-30T08:00:00Z",
                                                "mittel": "Oxalsäure"}, methode="put")
    m = holen(f"stockkarte/eintrag/massnahme/{b['id']}")
    assert m["bis"].startswith("2026-10-30T08:00") and m["mittel"] == "Oxalsäure", m
    post(f"stockkarte/varroa/{w['id']}", {"methode": "windel", "von": "2026-10-16T10:00:00Z", "bis": "2026-10-12T10:00:00Z",
                                           "milben": 1}, 409, methode="put")


@test("Aufgaben: fällig in der Übersicht, erledigt, Stand-Aufgabe; Völker und Stand zugleich → 409", db=True)
def _():
    a = post("stockkarte/aufgaben", {"faellig_am": "2026-10-20", "text": "Windel auszählen", "volk_ids": [Z["v1"]]})["ids"][0]
    post("stockkarte/aufgaben", {"faellig_am": "2026-11-20", "text": "Gitter einlegen", "volk_ids": [Z["v1"]]})
    s = holen("staende", zeit="2026-10-21T08:00:00Z")[0]
    v1 = [v for v in s["voelker"] if v["id"] == Z["v1"]][0]
    assert v1["aufgaben_faellig"] == 1 and v1["letzte_durchsicht"].startswith("2026-10-05T12:30"), v1
    assert len(holen("stockkarte/aufgaben")) == 2
    post(f"stockkarte/aufgaben/{a}/erledigt", {"zeit": "2026-10-21T09:00:00Z"})
    assert [x["text"] for x in holen("stockkarte/aufgaben")] == ["Gitter einlegen"]
    assert len(holen("stockkarte/aufgaben", alle="true")) == 2
    assert "Völker oder" in post("stockkarte/aufgaben", {"faellig_am": "2026-10-20", "text": "x", "volk_ids": [Z["v1"]], "stand_id": 1}, 409)["detail"]
    post("stockkarte/aufgaben", {"faellig_am": "2026-10-25", "text": "Mäusegitter", "stand_id": 1})
    assert "Mäusegitter" in {x["text"] for x in holen("stockkarte/aufgaben")}
    assert [x["text"] for x in ereignisse(Z["v1"])["aufgaben"]] == ["Gitter einlegen", "Windel auszählen"]


@test("Löschen: Durchsicht mit verknüpfter Maßnahme (Maßnahme bleibt), Varroa; unbekannt → 404", db=True)
def _():
    entfernen(f"stockkarte/durchsichten/{Z['d1']}")
    e = ereignisse(Z["v1"])
    assert e["durchsichten"] == [] and "fuetterung" in {m["art"] for m in e["massnahmen"]}
    entfernen(f"stockkarte/varroa/{Z['puder']}")
    assert {v["methode"] for v in ereignisse(Z["v1"])["varroa"]} == {"windel"}
    entfernen(f"stockkarte/varroa/{Z['puder']}", 404)
    entfernen("stockkarte/durchsichten/99999", 404)


@test("Checkliste geändert: neue Version, alte Durchsichten behalten ihre Fassung (K-10); unbenutzte Fassung wird ersetzt", db=True)
def _():
    import psycopg
    alt = Z["version"]
    liste = holen("stockkarte/checklisten")[0]
    codes = [m["code"] for m in liste["merkmale"]]
    daten = {"name": "Durchsicht", "ohne_oeffnen": False, "merkmale": codes}
    pfad = f"stockkarte/checklisten/{liste['checkliste_id']}"
    assert liste["eintraege"] >= 1 and post(pfad, daten, methode="put")["version_id"] == alt, "unverändert: dieselbe Version"
    neu = post(pfad, {**daten, "merkmale": codes[1:] + ["beep_807"]}, methode="put")["version_id"]
    assert neu != alt
    liste = holen("stockkarte/checklisten")[0]
    assert liste["version"] == 2 and [m["code"] for m in liste["merkmale"]] == codes[1:] + ["beep_412", "beep_417", "beep_807"]
    assert post(pfad, {**daten, "merkmale": codes[1:]}, methode="put")["version_id"] == neu, "noch unbenutzt: keine dritte Version"
    e = holen(f"stockkarte/eintrag/durchsicht/{Z['d2']}")
    assert e["checkliste_version_id"] == alt and [m["code"] for m in e["merkmale"]] == codes, "Bearbeiten zeigt die Fassung von damals"
    with psycopg.connect(DSN) as con:
        assert con.execute("SELECT checkliste_version_id FROM bienen.durchsicht WHERE id = %s", (Z["d2"],)).fetchone()[0] == alt
    # „Standard übernehmen“ setzt die gestaltete Liste nicht zurück
    assert post("stockkarte/checkliste/standard", {"zeit": "2027-03-01T00:00:00Z"})["version_id"] == neu
    post(pfad, daten, methode="put")


@test("Checklisten: eigene anlegen, umbenennen, duplizieren, löschen bzw. archivieren; falsche Angaben → 409/422", db=True)
def _():
    k = holen("stockkarte/merkmale")
    assert len([m for m in k["merkmale"] if m["eingabetyp"] != "gruppe"]) > 220 and "BEEP-Standard" in [v["name"] for v in k["vorlagen"]]
    beep = next(v for v in k["vorlagen"] if v["name"] == "BEEP-Standard")
    a = post("stockkarte/checklisten", {"name": "Mein BEEP", "merkmale": beep["merkmale"]})
    da = {x["name"]: x for x in holen("stockkarte/checklisten")}
    assert [m["code"] for m in da["Mein BEEP"]["merkmale"]] == beep["merkmale"] and da["Mein BEEP"]["eintraege"] == 0
    assert "gibt es schon" in post("stockkarte/checklisten", {"name": "mein beep", "merkmale": ["brutwaben"]}, 409)["detail"]
    assert "unbekannt" in post("stockkarte/checklisten", {"name": "X", "merkmale": ["kaffee"]}, 409)["detail"]
    assert "Gruppe" in post("stockkarte/checklisten", {"name": "X", "merkmale": ["beep_149"]}, 409)["detail"]
    post("stockkarte/checklisten", {"name": "X", "merkmale": []}, 422)
    assert "X" not in {x["name"] for x in holen("stockkarte/checklisten")}, "keine Teilanlage"
    post(f"stockkarte/checklisten/{a['id']}", {"name": "Winter kurz", "ohne_oeffnen": True, "merkmale": ["kotspuren", "beep_463"]}, methode="put")
    w = {x["name"]: x for x in holen("stockkarte/checklisten")}["Winter kurz"]
    assert w["checkliste_id"] == a["id"] and w["ohne_oeffnen"] and [m["code"] for m in w["merkmale"]] == ["kotspuren", "beep_463"]
    assert w["merkmale"][0]["auffaellig"] is True
    # benutzt → archiviert, der Eintrag bleibt lesbar
    d = post("stockkarte/durchsichten", {"volk_ids": [Z["v2"]], "zeit": "2026-10-20T10:00:00Z", "checkliste_version_id": w["version_id"],
                                         "werte": {"kotspuren": True}, "eindruck": 2, "aufmerksamkeit": True,
                                         "erinnerung": {"faellig_am": "2026-10-27", "text": "Boden ansehen"}})["ids"][0]
    assert any(x["text"] == "Boden ansehen" and x["volk_id"] == Z["v2"] for x in holen("stockkarte/aufgaben", volk_id=Z["v2"]))
    assert entfernen(f"stockkarte/checklisten/{a['id']}")["ergebnis"] == "archiviert"
    assert "Winter kurz" not in {x["name"] for x in holen("stockkarte/checklisten")}
    e = holen(f"stockkarte/eintrag/durchsicht/{d}")
    assert (e["eindruck"], e["aufmerksamkeit"], e["werte"][0]["code"], len(e["merkmale"])) == (2, True, "kotspuren", 2), e
    entfernen(f"stockkarte/checklisten/{a['id']}", 404)
    b = post("stockkarte/checklisten", {"name": "Winter kurz", "merkmale": ["brutwaben"]})
    assert entfernen(f"stockkarte/checklisten/{b['id']}")["ergebnis"] == "geloescht"
    entfernen(f"stockkarte/durchsichten/{d}")


# ---------------------------------------------------------------- Völkerkontrolle

def kontrolle(zeit, eintraege, code=200, **mehr):
    return post("stockkarte/kontrolle", {"zeit": zeit, "eintraege": eintraege, **mehr}, code)


def milben(volk, n):
    return {"volk_id": Z[volk], "werte": {"milben_windel": n}}


def blatt(zeit):
    return {v["name"]: v for s in holen("stockkarte/kontrolle", zeit=zeit) for v in s["voelker"]}


@test("Kontrolle: ein Rundgang, je Volk eigene Werte und eigenes Urteil; keine Durchsicht, leere Zeilen übergangen", db=True)
def _():
    vorher = len(ereignisse(Z["v1"])["durchsichten"])
    letzte = blatt("2026-10-25T10:00:00Z")["Volk 1"]["letzte_durchsicht"]
    r = kontrolle("2026-10-25T11:00:00Z", [
        {"volk_id": Z["v1"], "werte": {"milben_windel": 3, "wabengassen": 7, "flugbetrieb": "", "beep_463": False}, "eindruck": 3, "aufmerksamkeit": False},
        milben("v2", 0)])
    assert r == {"zaehlungen": 2, "kontrollen": 1}, r
    d = ereignisse(Z["v1"])["durchsichten"]
    neu = [x for x in d if x["kontrolle"]]
    assert len(d) == vorher + 1 and len(neu) == 1 and [w["code"] for w in neu[0]["werte"]] == ["wabengassen", "beep_463"], d
    assert (neu[0]["eindruck"], neu[0]["aufmerksamkeit"]) == (3, False) and not any(x["kontrolle"] for x in ereignisse(Z["v2"])["durchsichten"])
    b = blatt("2026-10-25T12:00:00Z")
    v1, v2 = b["Volk 1"], b["Volk 2"]
    assert v1["kontrolle"]["eindruck"] == 3 and v1["kontrolle"]["zeit"].startswith("2026-10-25T11:00")
    assert v1["letzte_durchsicht"] == letzte, "Kontrolle ist keine Durchsicht"
    assert v2["kontrolle"]["zeit"].startswith("2026-10-25T11:00"), "Zählung allein zählt als Kontrolle"
    assert v2["varroa"]["milben_pro_tag"] == 0 and v1["verlauf"]["letzte_werte"]["wabengassen"]["wert"] == 7
    assert v1["verlauf"]["letzte_werte"]["beep_463"]["wert"] is False
    k = {x["name"]: x for x in holen("stockkarte/checklisten")}["Völkerkontrolle"]
    assert k["ohne_oeffnen"] and k["merkmale"][0]["code"] == "milben_windel" and k["eintraege"] == 1


@test("Kontrolle: tägliche Zählung schließt an die vorige an; derselbe Tag noch einmal → 409, nichts gespeichert", db=True)
def _():
    # am 26. um 10:30 statt 11:00: Windel lag 23,5 h, nicht 24 h mit Überlappung
    kontrolle("2026-10-26T10:30:00Z", [milben("v1", 5)])
    w = max(ereignisse(Z["v1"])["varroa"], key=lambda x: x["bis"])
    assert (w["von"][:16], w["bis"][:16]) == ("2026-10-25T11:00", "2026-10-26T10:30") and float(w["milben_pro_tag"]) == 5.1, w
    n = len(ereignisse(Z["v2"])["varroa"])
    f = kontrolle("2026-10-26T14:00:00Z", [milben("v2", 1), milben("v1", 5)], 409)["detail"]
    assert "Volk 1" in f and "schon erfasst" in f and "26.10. 11:30" in f, f
    assert len(ereignisse(Z["v2"])["varroa"]) == n, "alles oder nichts"
    kontrolle("2026-10-24T11:00:00Z", [milben("v1", 2)])      # Nachtrag davor grenzt an, überlappt nicht


@test("Kontrolle: Milbenfall 7 Tage = Milben durch Liegetage, Woche davor getrennt; mehrtägige Windel", db=True)
def _():
    kontrolle("2026-10-30T10:30:00Z", [milben("v2", 20)], windel_tage=4)
    v = blatt("2026-10-31T00:00:00Z")["Volk 2"]["verlauf"]
    # 20 Milben in 4 Tagen und 0 in 1 Tag: 20 / 5 = 4,0 (nicht Mittel aus 5 und 0 = 2,5)
    assert (v["milben_7"], v["tage_7"], v["milben_vorher"]) == (4.0, 5.0, None), v
    v = blatt("2026-11-04T00:00:00Z")["Volk 2"]["verlauf"]
    assert v["milben_7"] == 5.0 and v["milben_vorher"] == 0.0, v


@test("Milbenfall als Punkt einer Durchsicht: landet in der Varroa-Messung, nur für ein einzelnes Volk", db=True)
def _():
    k = {x["name"]: x for x in holen("stockkarte/checklisten")}["Völkerkontrolle"]["version_id"]
    p = {"zeit": "2026-10-15T09:00:00Z", "checkliste_version_id": k, "windel_tage": 2}
    r = post("stockkarte/durchsichten", {**p, "volk_ids": [Z["v2"]], "werte": {"milben_windel": 7}})
    assert r["ids"] == [] and len(r["zaehlungen"]) == 1, "nur gezählt: keine Durchsicht"
    v = next(x for x in ereignisse(Z["v2"])["varroa"] if x["id"] == r["zaehlungen"][0])
    assert (v["von"][:10], v["milben"], float(v["milben_pro_tag"])) == ("2026-10-13", 7, 3.5)
    assert "einzelnes Volk" in post("stockkarte/durchsichten", {**p, "zeit": "2026-10-18T09:00:00Z", "volk_ids": [Z["v1"], Z["v2"]], "werte": {"milben_windel": 7}}, 409)["detail"]
    assert "ganze Zahl" in post("stockkarte/durchsichten", {**p, "zeit": "2026-10-18T09:00:00Z", "volk_ids": [Z["v2"]], "werte": {"milben_windel": 1.5}}, 409)["detail"]
    entfernen(f"stockkarte/varroa/{v['id']}")


@test("Kontrolle: Urteil gilt bis zum nächsten; falsche Angaben, Zukunft, doppeltes Volk, leeres Blatt → 409/422", db=True)
def _():
    kontrolle("2026-10-27T11:00:00Z", [{"volk_id": Z["v1"], "aufmerksamkeit": True, "notiz": "unruhig"}])
    kontrolle("2026-10-28T11:00:00Z", [{"volk_id": Z["v1"], "werte": {"wabengassen": 6}}])
    k = blatt("2026-10-29T00:00:00Z")["Volk 1"]["kontrolle"]
    assert (k["aufmerksamkeit"], k["eindruck"], k["notiz"], k["urteil_zeit"][:10], k["zeit"][:10]) == (True, None, "unruhig", "2026-10-27", "2026-10-28"), k
    v, t = Z["v1"], "2026-10-29T11:00:00Z"
    assert "unbekannte Auswahl" in kontrolle(t, [{"volk_id": v, "werte": {"flugbetrieb": "wild"}}], 409)["detail"]
    assert "gehört nicht" in kontrolle(t, [{"volk_id": v, "werte": {"brutwaben": 3}}], 409)["detail"]
    assert "Zukunft" in kontrolle("2099-01-01T11:00:00Z", [milben("v1", 1)], 409)["detail"]
    assert "doppelt" in kontrolle(t, [milben("v1", 1)] * 2, 409)["detail"]
    assert "nichts" in kontrolle(t, [{"volk_id": v, "notiz": "  "}], 409)["detail"]
    assert "aufgelöst" in kontrolle(t, [milben("v3", 1)], 409)["detail"]
    assert "ab 0" in kontrolle(t, [milben("v1", -1)], 409)["detail"]
    kontrolle(t, [{"volk_id": v, "eindruck": 4}], 422)
    kontrolle(t, [], 422)
    r = Z["c"].get("/api/stockkarte/kontrolle", params={"zeit": "2026-10-29T11:00:00"})
    assert r.status_code == 422, "ohne Zeitzone"


# ================================================================ Ablauf

def melden(name, fehler):
    print(f"FEHLER     {name}: {fehler}")
    if os.environ.get("GITHUB_ACTIONS"):
        text = f"{name}: {fehler}".replace("%", "%25").replace("\r", "").replace("\n", "%0A")[:900]
        print(f"::error title=test_stockkarte::{text}")


def main():
    fehler, gelaufen, db_ok = 0, 0, False
    if DSN:
        try:
            import psycopg
            psycopg.connect(DSN, connect_timeout=5).close()
            db_ok = True
        except Exception as e:  # noqa: BLE001
            print(f"Datenbank nicht erreichbar: {e}")
    for fn in TESTS:
        if fn.db and not db_ok:
            print(f"NICHT GELAUFEN {fn.testname}")
            continue
        gelaufen += 1
        try:
            fn()
            print(f"bestanden  {fn.testname}")
        except Exception as e:  # noqa: BLE001
            fehler += 1
            melden(fn.testname, f"{type(e).__name__}: {e}")
            traceback.print_exc()
    print(f"\n{gelaufen - fehler} von {gelaufen} bestanden" + ("" if db_ok else " (Datenbankteil NICHT GELAUFEN)"))
    if fehler:
        return 1
    return 0 if db_ok else 2


if __name__ == "__main__":
    sys.exit(main())
