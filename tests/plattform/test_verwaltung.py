# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests der Stammdaten-Pflege (server/plattform/api/verwaltung.py, stammdaten.py) und des Nachtragens im Importer.

Aufruf:
    pip install -r server/plattform/requirements.txt
    BIENEN_TEST_DSN="host=… dbname=bienen_test user=…" python3 tests/plattform/test_verwaltung.py

Teil 1 (ohne Datenbank): CSRF-Token, Schutz der schreibenden Endpunkte, Eingabeprüfung, Ortszeit.
Teil 2 (PostgreSQL ab 16): leerer Start wie im Betrieb – Katalog, Stand, Volk, ein Logger sendet, bevor er
zugeordnet ist (Importer legt ihn an), Zuordnung und Vorlage, Nachtragen, Zargen, Umsetzen, Vereinigung,
Konflikte (409) ohne Teiländerungen. Schema 'bienen' der Testdatenbank wird gelöscht.
Ohne Datenbank: Teil 2 NICHT GELAUFEN, Rückgabe 2.
"""
import os
import pathlib
import sys
import tempfile
import traceback
from datetime import datetime, timedelta, timezone

WURZEL = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WURZEL / "server" / "plattform"))
sys.path.insert(0, str(WURZEL / "server" / "datenbank"))
import synthetisch as syn  # noqa: E402
from api.anmeldung import csrf_gueltig, csrf_token, passwort_hash, sitzung_erzeugen  # noqa: E402

DSN = os.environ.get("BIENEN_TEST_DSN", "")
PASSWORT = "test-passwort-1234"
SCHLUESSEL = "k" * 40
TESTS, ZUSTAND = [], {}
T0 = datetime(2026, 10, 1, tzinfo=timezone.utc)


def test(name, db=False):
    def deko(fn):
        fn.testname, fn.db = name, db
        TESTS.append(fn)
        return fn
    return deko


def iso(t):
    return t.isoformat()


# ================================================================ Teil 1: ohne Datenbank

@test("CSRF-Token an die Sitzung gebunden")
def _():
    s1, s2 = sitzung_erzeugen(SCHLUESSEL, 60), sitzung_erzeugen(SCHLUESSEL, 60)
    t = csrf_token(SCHLUESSEL, s1)
    assert csrf_gueltig(SCHLUESSEL, s1, t) and not csrf_gueltig(SCHLUESSEL, s2, t)
    assert not csrf_gueltig(SCHLUESSEL, s1, "") and not csrf_gueltig(SCHLUESSEL, s1, None)


class Keine:
    """Verbindung, über die nie eine Abfrage laufen darf: Schutz- und Eingabeprüfungen müssen vorher greifen.
    (FastAPI öffnet die Abhängigkeit vor der Prüfung des Inhalts; ausgeführt werden darf aber nichts.)"""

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


@test("Schreiben: ohne Sitzung 401, ohne/mit falschem CSRF-Token 403, fremde Herkunft 403, ohne Zeitzone 422")
def _():
    from fastapi.testclient import TestClient

    from api import app as app_modul
    k = {"dsn": "-", "passwort_hash": passwort_hash(PASSWORT), "sitzungsschluessel": SCHLUESSEL, "cookie_sicher": False}
    c = TestClient(app_modul.erstellen(k, verbinden=Keine(), verbinden_schreiben=Keine()))
    u = "/api/verwaltung/staende"
    assert c.post(u, json={"name": "A"}).status_code == 401
    assert c.post("/api/anmelden", json={"passwort": PASSWORT}).status_code == 200
    token = c.get("/api/sitzung").json()["csrf"]
    assert c.post(u, json={"name": "A"}).status_code == 403
    assert c.post(u, json={"name": "A"}, headers={"X-CSRF-Token": "falsch"}).status_code == 403
    assert c.post(u, json={"name": "A"}, headers={"X-CSRF-Token": token, "Origin": "https://boese.example"}).status_code == 403
    r = c.post("/api/verwaltung/voelker/1/aufloesen", json={"zeit": "2026-10-01T00:00:00"}, headers={"X-CSRF-Token": token})
    assert r.status_code == 422, r.text
    assert c.post(u, json={"name": ""}, headers={"X-CSRF-Token": token}).status_code == 422


# ================================================================ Teil 2: mit Datenbank

def cl():
    return ZUSTAND["c"]


def post(pfad, daten, soll=200, methode="post"):
    r = getattr(cl(), methode)("/api/verwaltung/" + pfad, json=daten, headers={"X-CSRF-Token": ZUSTAND["csrf"]})
    assert r.status_code == soll, (pfad, r.status_code, r.text)
    return r.json()


def uebersicht():
    return cl().get("/api/verwaltung", params={"zeit": "2026-11-15T00:00:00Z"}).json()


def protokoll_schreiben(verz, geraet, von, anzahl, start_fcnt=0):
    """Uplinks eines beelogger alle 30 min, wie sie der LoRa-Eingang protokolliert"""
    d = pathlib.Path(verz) / "bienen_log"
    d.mkdir(parents=True, exist_ok=True)
    zeilen = []
    for i in range(anzahl):
        t = von + timedelta(minutes=30 * i)
        daten = {"Format": 2, "Gewicht": 30 + i / 100, "TempIn": 33.0, "TempOut": 10.0, "FeuchteOut": 80, "FeuchteIn": 61,
                 "VBatt": 3.9, "Status": {"zeit_ok": True}, "Messzeit_unix": int(t.timestamp())}
        msg = syn.uplink(geraet, 2, start_fcnt + i, syn.ttn_text(t + timedelta(seconds=5)), daten)
        zeilen.append(syn.protokollzeile("geraet", geraet, msg, syn.ttn_text(t)[:19] + "Z"))
    with open(d / "2026-10.jsonl", "a", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(zeilen) + "\n")


def importieren():
    import importer
    import psycopg
    with psycopg.connect(DSN) as con:
        return importer.importieren(con, {"bienen_log": pathlib.Path(ZUSTAND["verz"]) / "bienen_log"})


@test("Leerer Start: Katalog, Stand, Volk (409 bei doppeltem Stand)", db=True)
def _():
    import psycopg
    from fastapi.testclient import TestClient

    from api import app as app_modul
    with psycopg.connect(DSN, autocommit=True) as con:
        con.execute((WURZEL / "server" / "datenbank" / "schema.sql").read_text(encoding="utf-8"))
    verz = tempfile.mkdtemp(prefix="bienen_verw_")
    k = {"dsn": DSN, "passwort_hash": passwort_hash(PASSWORT), "sitzungsschluessel": SCHLUESSEL, "cookie_sicher": False,
         "protokolle": {"bienen_log": str(pathlib.Path(verz) / "bienen_log")}}
    c = TestClient(app_modul.erstellen(k))
    assert c.post("/api/anmelden", json={"passwort": PASSWORT}).status_code == 200
    ZUSTAND.update(c=c, csrf=c.get("/api/sitzung").json()["csrf"], verz=verz)
    assert post("katalog/standard", {})["neu"] == 12
    assert post("katalog/standard", {})["neu"] == 0
    ZUSTAND["stand"] = post("staende", {"name": "Hauptstand", "ort_oeffentlich": "Radeberg"})["id"]
    assert "schon vergeben" in post("staende", {"name": "Hauptstand"}, 409)["detail"]
    for i in (1, 2):
        r = post("voelker", {"name": f"Volk {i}", "zeit": iso(T0), "stand_id": ZUSTAND["stand"], "platz": i,
                             "beute": {"bezeichnung": f"Beute {i}", "beutentyp": "Segeberger 1,5", "brutzargen": 1, "honigzargen": 0}})
        ZUSTAND[f"volk{i}"], ZUSTAND[f"beute{i}"] = r["id"], r["beute_id"]
    s = cl().get("/api/staende", params={"zeit": "2026-10-02T00:00:00Z"}).json()
    assert [v["name"] for v in s[0]["voelker"]] == ["Volk 1", "Volk 2"], s


@test("Umbenennen von Stand und Volk; eigene Messgröße mit Verdichtung min; ungültige Verdichtung 422", db=True)
def _():
    post(f"staende/{ZUSTAND['stand']}", {"name": "Hauptstand Nord", "ort_oeffentlich": "Radeberg"}, methode="put")
    post(f"voelker/{ZUSTAND['volk1']}", {"name": "Volk Eins", "notiz": "ruhig"}, methode="put")
    s = cl().get("/api/staende", params={"zeit": "2026-10-02T00:00:00Z"}).json()
    assert s[0]["name"] == "Hauptstand Nord" and s[0]["voelker"][0]["name"] == "Volk Eins", s
    post(f"staende/{ZUSTAND['stand']}", {"name": "Hauptstand", "ort_oeffentlich": "Radeberg"}, methode="put")
    post(f"voelker/{ZUSTAND['volk1']}", {"name": "Volk 1"}, methode="put")
    post("staende/99999", {"name": "x"}, 404, methode="put")
    post("messgroessen", {"code": "bodenfrost", "name": "Bodenfrost", "einheit": "°C", "semantik": "momentan",
                          "verdichtung": "min", "achse": "temperatur"})
    g = {m["code"]: m for m in cl().get("/api/messgroessen").json()}
    assert g["bodenfrost"]["verdichtung"] == "min" and g["bodenfrost"]["name"] == "Bodenfrost"
    post("messgroessen", {"code": "x", "name": "x", "einheit": "", "semantik": "momentan", "verdichtung": "avg", "achse": "x"}, 422)


@test("Logger sendet vor der Zuordnung: Importer legt ihn an, Werte nur als unbenannte Felder", db=True)
def _():
    protokoll_schreiben(ZUSTAND["verz"], "beelogger-01", T0, 96)
    b = importieren()
    assert b.neu == 96 and b.messwerte == 0 and b.geraete_neu == ["beelogger-01"], b.text()
    g = {x["name"]: x for x in uebersicht()["geraete"]}["beelogger-01"]
    assert g["art"] == "sonstiges" and g["volk_id"] is None
    assert {u["quellfeld"] for u in g["unbenannt"]} >= {"Gewicht", "TempIn", "FeuchteIn"}
    ZUSTAND["geraet1"] = g["id"]


@test("Zuordnen und Vorlage: Kanäle ab Beginn, Art wird Stockwaage; Vorlage passt nicht zu Stand → 409", db=True)
def _():
    g = ZUSTAND["geraet1"]
    post(f"geraete/{g}/zuordnen", {"zeit": iso(T0), "volk_id": ZUSTAND["volk1"]})
    assert "Stand" in post(f"geraete/{g}/vorlage", {"zeit": iso(T0), "vorlage": "s2120"}, 409)["detail"]
    assert len(post(f"geraete/{g}/vorlage", {"zeit": iso(T0), "vorlage": "beelogger"})["kanaele"]) == 5
    assert post(f"geraete/{g}/vorlage", {"zeit": iso(T0), "vorlage": "beelogger"})["kanaele"] == []    # schon vorhanden
    gg = {x["name"]: x for x in uebersicht()["geraete"]}["beelogger-01"]
    assert gg["art"] == "stockwaage" and len(gg["kanaele"]) == 5
    assert {u["quellfeld"] for u in gg["unbenannt"]} >= {"FeuchteIn"} and "Gewicht" not in {u["quellfeld"] for u in gg["unbenannt"]}


@test("Nachtragen: ältere Nachrichten werden nach dem Anlegen der Kanäle zu Messwerten, zweimal gleich", db=True)
def _():
    u = f"/api/voelker/{ZUSTAND['volk1']}/messreihen"
    p = {"von": "2026-10-01T00:00:00Z", "bis": "2026-10-03T00:00:00Z", "groessen": "gewicht"}
    assert cl().get(u, params=p).json()["reihen"] == []
    r = post(f"geraete/{ZUSTAND['geraet1']}/nachtragen", {})
    assert r["messwerte"] == 96 * 5 and not r["fehler"], r
    assert post(f"geraete/{ZUSTAND['geraet1']}/nachtragen", {})["messwerte"] == 0
    punkte = [x for x in cl().get(u, params=p).json()["reihen"][0]["punkte"] if x[1] is not None]
    assert len(punkte) == 96 and abs(punkte[0][1] - 30) < 1e-6
    unb = {(x["geraet"], x["quellfeld"]) for x in cl().get("/api/pruefungen").json()["unbenannt"]}
    assert ("beelogger-01", "FeuchteIn") in unb and ("beelogger-01", "Gewicht") not in unb


@test("Nachtragen erkennt veränderte Protokollzeilen (Prüfsumme)", db=True)
def _():
    import importer
    import psycopg
    datei = pathlib.Path(ZUSTAND["verz"]) / "bienen_log" / "2026-10.jsonl"
    original = datei.read_bytes()
    zeilen = original.split(b"\n")
    zeilen[0] = zeilen[0].replace(b'"Gewicht":30.0', b'"Gewicht":99.0')
    datei.write_bytes(b"\n".join(zeilen))
    try:
        with psycopg.connect(DSN) as con:
            b = importer.Importer(con).nachtragen({"bienen_log": datei.parent}, "beelogger-01")
        assert len(b.fehler) == 1 and "Prüfsumme" in b.fehler[0], b.fehler
    finally:
        datei.write_bytes(original)


@test("Zargen ändern: neue Konfiguration ab Zeitpunkt, alte bleibt; Änderung vor dem Beginn → 409", db=True)
def _():
    b = ZUSTAND["beute1"]
    post(f"beuten/{b}/konfiguration", {"zeit": "2026-10-05T10:00:00Z", "brutzargen": 1, "honigzargen": 1})
    v = ZUSTAND["volk1"]
    alt = cl().get(f"/api/voelker/{v}", params={"zeit": "2026-10-04T00:00:00Z"}).json()["beute"]
    neu = cl().get(f"/api/voelker/{v}", params={"zeit": "2026-10-06T00:00:00Z"}).json()["beute"]
    assert (alt["honigzargen"], neu["honigzargen"]) == (0, 1)
    assert "Historie" in post(f"beuten/{b}/konfiguration", {"zeit": "2026-10-05T09:00:00Z", "brutzargen": 2}, 409)["detail"]


def put(pfad, daten, soll=200):
    return post(pfad, daten, soll, "put")


@test("Beute gestalten: Umbau mit Maßnahme und Verlauf, Farbe ohne Historie, Berichtigen, Regeln (wie BEEP)", db=True)
def _():
    s = post("staende", {"name": "Stand Aufbau"})["id"]
    v = post("voelker", {"zeit": "2026-09-01T08:00:00Z", "name": "Volk Aufbau", "stand_id": s,
                         "beute": {"bezeichnung": "B-Aufbau", "brutzargen": 2, "honigzargen": 1, "farbe": "#ABCDEF"}})
    b, volk = v["beute_id"], v["id"]

    def lesen(zeit="2026-12-01T00:00:00Z"):
        return cl().get(f"/api/verwaltung/voelker/{volk}/beute", params={"zeit": zeit}).json()

    def massnahmen():
        e = cl().get(f"/api/voelker/{volk}/ereignisse", params={"von": "2026-09-01T00:00:00Z", "bis": "2026-12-01T00:00:00Z"}).json()
        return [(m["art"], m["notiz"], m["von"][:16]) for m in e["massnahmen"]]

    def arten(d):
        return [z["art"] for z in d["zargen"]]

    # nur Anzahlen bekannt: Honig über Brut, ohne eigene Farbe
    a = lesen()
    assert arten(a["beute"]) == ["honig", "brut", "brut"] and a["beute"]["farbe"] == "#abcdef" and len(a["verlauf"]) == 1, a
    grund = {"bezeichnung": "B-Aufbau", "beutentyp": "Segeberger 1,5", "farbe": "#094DA0", "rahmen": 11, "zarge_hoehe_cm": 33.8, "raehmchen_breite_cm": 37}
    z = [{"art": "honig", "farbe": "#EAD49E"}, {"art": "brut"}, {"art": "brut", "farbe": ""}]
    # Rähmchen berichtigt und Farben gesetzt: keine neue Konfiguration, keine Maßnahme
    r = put(f"beuten/{b}/aufbau", {**grund, "zeit": "2026-09-05T08:00:00Z", "berichtigen": True, "zargen": z})
    assert r == {"art": "berichtigt", "massnahme_id": None}, r
    a = lesen("2026-09-02T00:00:00Z")
    assert a["beute"]["zargen"] == [{"art": "honig", "farbe": "#ead49e"}, {"art": "brut", "farbe": None}, {"art": "brut", "farbe": None}], a
    assert (a["beute"]["farbe"], a["beute"]["rahmen"], a["beute"]["zarge_hoehe_cm"], a["beute"]["zarge_breite_cm"]) == ("#094da0", 11, 33.8, None)
    assert massnahmen() == [] and len(lesen()["verlauf"]) == 1
    # Umbau: Gitter und zweite Honigzarge ab Zeitpunkt, davor bleibt der alte Aufbau
    z2 = [{"art": "honig"}, z[0], {"art": "gitter"}, *z[1:]]
    r = put(f"beuten/{b}/aufbau", {**grund, "zeit": "2026-09-10T08:00:00Z", "zargen": z2})
    assert r["art"] == "umbau" and r["massnahme_id"]
    assert massnahmen() == [("zarge_auf", "Beute: 1 Honigzarge aufgesetzt, 1 Absperrgitter aufgesetzt", "2026-09-10T08:00")], massnahmen()
    assert arten(lesen("2026-09-10T07:59:00Z")["beute"]) == ["honig", "brut", "brut"]
    assert arten(lesen("2026-09-10T08:00:00Z")["beute"]) == ["honig", "honig", "gitter", "brut", "brut"]
    # nur eine Farbe geändert: an Ort und Stelle, kein zweiter Eintrag
    z2[1] = {"art": "honig", "farbe": "#d80d0d"}
    assert put(f"beuten/{b}/aufbau", {**grund, "zeit": "2026-09-11T08:00:00Z", "zargen": z2})["art"] == "berichtigt"
    assert len(lesen()["verlauf"]) == 2 and len(massnahmen()) == 1 and lesen()["beute"]["zargen"][1]["farbe"] == "#d80d0d"
    # abnehmen, umstellen, Rähmchenzahl
    put(f"beuten/{b}/aufbau", {**grund, "zeit": "2026-09-12T08:00:00Z", "zargen": [{"art": "brut"}]})
    assert massnahmen()[-1][:2] == ("zarge_ab", "Beute: 2 Honigzargen abgenommen, 1 Absperrgitter abgenommen, 1 Brutzarge abgenommen"), massnahmen()[-1]
    put(f"beuten/{b}/aufbau", {**grund, "rahmen": 10, "zeit": "2026-09-13T08:00:00Z", "zargen": [{"art": "gitter"}, {"art": "brut"}]})
    assert massnahmen()[-1][:2] == ("sonstiges", "Beute: 1 Absperrgitter aufgesetzt, 10 Rähmchen je Zarge"), massnahmen()[-1]
    put(f"beuten/{b}/aufbau", {**grund, "rahmen": 10, "zeit": "2026-09-14T08:00:00Z", "zargen": [{"art": "brut"}, {"art": "gitter"}]})
    assert massnahmen()[-1][:2] == ("sonstiges", "Beute: Zargen umgestellt")
    # Bienenstand und Volk zeigen denselben Aufbau
    for d in (cl().get(f"/api/voelker/{volk}").json()["beute"],
              next(x for st in cl().get("/api/staende").json() for x in st["voelker"] if x["id"] == volk)["beute"]):
        assert arten(d) == ["brut", "gitter"] and d["farbe"] == "#094da0" and d["brutzargen"] == 1 and d["honigzargen"] == 0, d
    # abgelehnt, und zwar ohne Teiländerung
    vorher, n = lesen(), len(massnahmen())
    for zargen, soll in (([{"art": "gitter"}], 409), ([{"art": "brut"}, {"art": "futter"}], 409), ([{"art": "futter"}, {"art": "futter"}, {"art": "brut"}], 409),
                         ([], 422), ([{"art": "dach"}], 422), ([{"art": "brut", "farbe": "rot"}], 422), ([{"art": "brut"}] * 13, 422)):
        put(f"beuten/{b}/aufbau", {**grund, "farbe": "#ffe900", "zeit": "2026-09-20T08:00:00Z", "zargen": zargen}, soll)
    assert "Historie" in put(f"beuten/{b}/aufbau", {**grund, "farbe": "#ffe900", "zeit": "2026-09-02T08:00:00Z", "zargen": [{"art": "honig"}, {"art": "brut"}]}, 409)["detail"]
    put(f"beuten/{b}/aufbau", {**grund, "zarge_hoehe_cm": -1, "zeit": "2026-09-20T08:00:00Z", "zargen": z}, 422)
    put(f"beuten/{b}/aufbau", {**grund, "zeit": "2026-09-20T08:00:00", "zargen": z}, 422)          # ohne Zeitzone
    assert "Zukunft" in put(f"beuten/{b}/aufbau", {**grund, "farbe": "#ffe900", "zeit": "2099-01-01T00:00:00Z", "zargen": z}, 409)["detail"]
    put("beuten/99999/aufbau", {**grund, "zeit": "2026-09-20T08:00:00Z", "zargen": z}, 404)
    assert lesen() == vorher and len(massnahmen()) == n
    r = cl().put(f"/api/verwaltung/beuten/{b}/aufbau", json={**grund, "zeit": "2026-09-20T08:00:00Z", "zargen": z})
    assert r.status_code == 403, "ohne CSRF-Token"
    assert cl().get("/api/verwaltung/voelker/99999/beute").status_code == 404


@test("Migration Beutenaufbau: alter Stand wird zum neuen Schema, Daten bleiben, zweiter Lauf ändert nichts", db=True)
def _():
    import psycopg
    mig = (WURZEL / "server" / "datenbank" / "migrationen" / "2026-12-23-beutenaufbau.sql").read_text(encoding="utf-8")

    def aufbau(con):
        return con.execute("""SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable FROM information_schema.columns
                              WHERE table_schema = 'bienen' AND table_name IN ('beute', 'beute_zarge') ORDER BY table_name, column_name""").fetchall(), \
            con.execute("""SELECT conrelid::regclass::text, contype, pg_get_constraintdef(oid) FROM pg_constraint
                           WHERE conrelid IN ('bienen.beute'::regclass, 'bienen.beute_zarge'::regclass) ORDER BY 1, 2, 3""").fetchall()
    with psycopg.connect(DSN, autocommit=True) as con:
        con.execute("SET search_path = bienen, public")
        soll = aufbau(con)
        beuten = con.execute("SELECT id, bezeichnung FROM beute ORDER BY id").fetchall()
        # alten Stand herstellen: Tabelle und Spalten von 2026-10 fehlen, BEEP-Import mit Rähmchen über alle Zargen
        con.execute("DROP TABLE beute_zarge")
        for s in ("farbe", "zarge_breite_cm", "zarge_tiefe_cm", "zarge_hoehe_cm", "raehmchen_breite_cm", "raehmchen_hoehe_cm"):
            con.execute(f"ALTER TABLE beute DROP COLUMN {s}")
        k, volk = con.execute("""SELECT k.id, b.volk_id FROM beute_konfiguration k JOIN belegung b ON b.beute_id = k.beute_id
                                 WHERE upper_inf(b.gueltig) AND upper_inf(k.gueltig) ORDER BY k.id LIMIT 1""").fetchone()
        con.execute("UPDATE beute_konfiguration SET rahmen = NULL")
        con.execute("UPDATE beute_konfiguration SET brutzargen = 2, honigzargen = 0, rahmen = 22 WHERE id = %s", (k,))
        con.execute("INSERT INTO extern_ref VALUES ('beep', 'hive', 'mig-test', 'volk', %s)", (volk,))
        # altes Schema: verständliche Meldung statt „Internal Server Error“
        r = cl().get("/api/staende")
        assert r.status_code == 503 and "Migrationen" in r.json()["detail"], (r.status_code, r.text[:200])
        for _ in range(2):
            con.execute(mig)
            assert aufbau(con) == soll
            assert con.execute("SELECT rahmen FROM beute_konfiguration WHERE id = %s", (k,)).fetchone() == (11,)
        assert con.execute("SELECT id, bezeichnung FROM beute ORDER BY id").fetchall() == beuten
        assert cl().get("/api/staende").status_code == 200


@test("Konflikte: zweite Waage am selben Volk, belegte Beute – 409 ohne Teiländerung", db=True)
def _():
    g2 = post("geraete", {"name": "beelogger-02", "art": "stockwaage"})["id"]
    ZUSTAND["geraet2"] = g2
    r = post(f"geraete/{g2}/zuordnen", {"zeit": iso(T0 + timedelta(days=1)), "volk_id": ZUSTAND["volk1"]}, 409)
    assert "überschneidet" in r["detail"], r
    post(f"geraete/{g2}/zuordnen", {"zeit": iso(T0 + timedelta(days=1)), "volk_id": ZUSTAND["volk2"]})
    # Volk 1 in die belegte Beute 2 setzen: abgelehnt, die alte Belegung von Volk 1 bleibt offen
    post(f"voelker/{ZUSTAND['volk1']}/umsetzen", {"zeit": "2026-10-10T08:00:00Z", "beute_id": ZUSTAND["beute2"]}, 409)
    v = cl().get(f"/api/voelker/{ZUSTAND['volk1']}", params={"zeit": "2026-10-11T00:00:00Z"}).json()
    assert v["beute"]["bezeichnung"] == "Beute 1", v["beute"]
    assert "entweder" in post(f"voelker/{ZUSTAND['volk1']}/umsetzen", {"zeit": "2026-10-10T08:00:00Z"}, 422)["detail"]


@test("Umsetzen in neue Beute: gleicher Stand und Platz, Maßnahme 'umsetzen' erklärt den Sprung", db=True)
def _():
    z = "2026-10-12T08:00:00+02:00"
    post(f"voelker/{ZUSTAND['volk1']}/umsetzen", {"zeit": z, "beute": {"bezeichnung": "Beute 1b", "brutzargen": 1, "honigzargen": 1}})
    s = cl().get("/api/staende", params={"zeit": "2026-10-13T00:00:00Z"}).json()[0]
    v1 = [v for v in s["voelker"] if v["id"] == ZUSTAND["volk1"]][0]
    assert v1["platz"] == 1
    assert cl().get(f"/api/voelker/{ZUSTAND['volk1']}", params={"zeit": "2026-10-13T00:00:00Z"}).json()["beute"]["bezeichnung"] == "Beute 1b"
    e = cl().get(f"/api/voelker/{ZUSTAND['volk1']}/ereignisse", params={"von": "2026-10-12T00:00:00Z", "bis": "2026-10-13T00:00:00Z"}).json()
    assert [m["art"] for m in e["massnahmen"]] == ["umsetzen"]


@test("Kanal neu ab Zeitpunkt (Sensortausch mit Versatz): alter Kanal endet dort; Kanal beenden", db=True)
def _():
    g = ZUSTAND["geraet1"]
    w = "2026-10-01T20:00:00Z"
    neu = post(f"geraete/{g}/kanaele", {"zeit": w, "quellfeld": "TempIn", "messgroesse": "temperatur", "zone": "brutnest",
                                        "versatz": -0.5, "kalibrierung": "Referenzthermometer"})["id"]
    k = [x for x in {y["name"]: y for y in uebersicht()["geraete"]}["beelogger-01"]["kanaele"] if x["quellfeld"] == "TempIn"]
    assert len(k) == 2 and k[0]["bis"] is not None and k[1]["id"] == neu and k[1]["versatz"] == -0.5
    post(f"kanaele/{neu}/beenden", {"zeit": "2026-10-20T00:00:00Z"})
    assert "keine offene" in post(f"kanaele/{neu}/beenden", {"zeit": "2026-10-21T00:00:00Z"}, 409)["detail"]
    assert "Katalog" in post(f"geraete/{g}/kanaele", {"zeit": w, "quellfeld": "Aux1", "messgroesse": "kaffee", "zone": "aussen"}, 409)["detail"]


@test("Vereinigung: Belegung und Waagenzuordnung enden, keine HB-09-Meldung, Gerät ohne Ziel gemeldet", db=True)
def _():
    z = "2026-10-15T12:00:00Z"
    r = post(f"voelker/{ZUSTAND['volk2']}/aufloesen", {"zeit": z, "art": "vereinigung", "ziel_volk_id": ZUSTAND["volk1"]})
    assert r["zuordnungen_beendet"] == 1
    p = cl().get("/api/pruefungen").json()
    assert p["zuordnung"] == [], p["zuordnung"]
    assert "beelogger-02" in {g["name"] for g in p["geraete_ohne_ziel"]}
    assert "bereits aufgelöst" in post(f"voelker/{ZUSTAND['volk2']}/aufloesen", {"zeit": z}, 409)["detail"]
    assert "aufgelöst" in post(f"geraete/{ZUSTAND['geraet2']}/zuordnen", {"zeit": "2026-10-16T00:00:00Z", "volk_id": ZUSTAND["volk2"]}, 409)["detail"]
    s = cl().get("/api/staende", params={"zeit": "2026-10-16T00:00:00Z"}).json()[0]
    assert [v["name"] for v in s["voelker"]] == ["Volk 1"]


@test("Wetterstation am Stand mit Vorlage s2120; Umwelt-Messgrößen im Katalog vorhanden", db=True)
def _():
    w = post("geraete", {"name": "wetterstation-01", "art": "wetter", "modell": "SenseCAP S2120"})["id"]
    post(f"geraete/{w}/zuordnen", {"zeit": iso(T0), "stand_id": ZUSTAND["stand"]})
    assert len(post(f"geraete/{w}/vorlage", {"zeit": iso(T0), "vorlage": "s2120"})["kanaele"]) == 10
    assert post(f"geraete/{w}/zuordnen", {"zeit": "2026-10-20T00:00:00Z"}) == {"beendet": 1}


@test("Bodensonde: Zone Boden nur mit Tiefe (409 mit Klartext), drei Tiefen = drei Messstellen, Tiefe in der Übersicht", db=True)
def _():
    b = post("geraete", {"name": "erdboden-test", "art": "boden", "modell": "Dragino LSN50v2-D23"})["id"]
    post(f"geraete/{b}/zuordnen", {"zeit": iso(T0), "stand_id": ZUSTAND["stand"]})
    ohne = post(f"geraete/{b}/kanaele", {"zeit": iso(T0), "quellfeld": "Temp_White", "messgroesse": "temperatur", "zone": "boden"}, 409)
    assert "Tiefe" in ohne["detail"], ohne
    assert "1000" in post(f"geraete/{b}/kanaele", {"zeit": iso(T0), "quellfeld": "Temp_White", "messgroesse": "temperatur",
                                                   "zone": "boden", "tiefe_cm": -5}, 409)["detail"]
    for feld, tiefe in (("Temp_White", 5), ("Temp_Red", 20), ("Temp_Black", 50)):
        post(f"geraete/{b}/kanaele", {"zeit": iso(T0), "quellfeld": feld, "messgroesse": "temperatur", "zone": "boden",
                                      "tiefe_cm": tiefe, "bezeichnung": f"{tiefe} cm"})
    k = {x["quellfeld"]: x for x in {y["name"]: y for y in uebersicht()["geraete"]}["erdboden-test"]["kanaele"]}
    assert {f: (x["zone"], float(x["tiefe_cm"])) for f, x in k.items()} == \
        {"Temp_White": ("boden", 5.0), "Temp_Red": ("boden", 20.0), "Temp_Black": ("boden", 50.0)}, k
    import psycopg
    with psycopg.connect(DSN) as con:
        n = con.execute("""SELECT count(DISTINCT k.messstelle_id) FROM bienen.kanal k JOIN bienen.geraet g ON g.id = k.geraet_id
                           WHERE g.name = 'erdboden-test'""").fetchone()[0]
    assert n == 3, n


@test("Migration Checklisten: alter Stand wird zum neuen Schema, Urteile aus BEEP-Notizen, zweiter Lauf ändert nichts", db=True)
def _():
    import psycopg
    mig = (WURZEL / "server" / "datenbank" / "migrationen" / "2026-12-23-checklisten.sql").read_text(encoding="utf-8")
    tabellen = "('merkmal', 'checkliste', 'durchsicht')"

    def aufbau(con):
        return con.execute(f"""SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
                               WHERE table_schema = 'bienen' AND table_name IN {tabellen} ORDER BY 1, 2""").fetchall(), \
            con.execute(f"""SELECT conrelid::regclass::text, contype, pg_get_constraintdef(oid) FROM pg_constraint
                            WHERE conrelid::regclass::text IN {tabellen} ORDER BY 1, 2, 3""").fetchall()
    with psycopg.connect(DSN, autocommit=True) as con:
        con.execute("SET search_path = bienen, public")
        soll = aufbau(con)
        volk = con.execute("SELECT min(id) FROM volk").fetchone()[0]
        for tab, sp in (("merkmal", "beschreibung"), ("merkmal", "quelle"), ("merkmal", "auffaellig"), ("checkliste", "ohne_oeffnen"),
                        ("checkliste", "archiviert"), ("durchsicht", "eindruck"), ("durchsicht", "aufmerksamkeit")):
            con.execute(f"ALTER TABLE {tab} DROP COLUMN {sp}")
        con.execute("ALTER TABLE merkmal DROP CONSTRAINT merkmal_eingabetyp_check")
        con.execute("ALTER TABLE merkmal ADD CONSTRAINT merkmal_eingabetyp_check CHECK (eingabetyp IN ('janein','zahl','ganzzahl','liste','text','datum','bewertung','gruppe'))")
        ids = [con.execute("INSERT INTO durchsicht(volk_id, zeit, notiz, quelle) VALUES (%s, '2026-10-05Z', %s, %s) RETURNING id", (volk, n, q)).fetchone()[0]
               for n, q in (("ruhig\nBEEP: General impression: 8-)", "beep_import"), ("BEEP: General impression: 8-|\nBEEP: Needs attention: ja", "beep_import"),
                            ("BEEP: General impression: 8-(", "beep_import"), ("nur Notiz", "beep_import"), ("BEEP: Needs attention: ja", "eigen"))]
        r = cl().get("/api/staende")
        assert r.status_code == 503 and "Migrationen" in r.json()["detail"], (r.status_code, r.text[:200])
        for lauf in (1, 2):
            con.execute(mig)
            assert aufbau(con) == soll, f"Lauf {lauf}: Migration und schema.sql unterscheiden sich"
            assert con.execute("SELECT eindruck, aufmerksamkeit FROM durchsicht WHERE id = ANY(%s) ORDER BY id", (ids,)).fetchall() == \
                [(3, None), (2, True), (1, None), (None, None), (None, None)]
            assert con.execute("SELECT notiz FROM durchsicht WHERE id = %s", (ids[0],)).fetchone()[0].startswith("ruhig"), "Notiz bleibt"
        con.execute("DELETE FROM durchsicht WHERE id = ANY(%s)", (ids,))
    assert cl().get("/api/staende").status_code == 200


# ================================================================ Ablauf

def melden(name, fehler):
    print(f"FEHLER     {name}: {fehler}")
    if os.environ.get("GITHUB_ACTIONS"):
        text = f"{name}: {fehler}".replace("%", "%25").replace("\r", "").replace("\n", "%0A")[:900]
        print(f"::error title=test_verwaltung::{text}")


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
