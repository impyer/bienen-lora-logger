-- SPDX-License-Identifier: GPL-3.0-or-later
-- Beutenaufbau wie in BEEP: Zargen einzeln mit Art, Reihenfolge und Farbe; Farbe und Maße der Beute.
-- Ändert eine bestehende Datenbank, ohne Daten zu löschen; mehrfach ausführbar. schema.sql enthält denselben Stand.
--   psql -v ON_ERROR_STOP=1 -d bienen -f server/datenbank/migrationen/2026-12-23-beutenaufbau.sql   (als Besitzer des Schemas)
BEGIN;
SET search_path = bienen, public;

-- BEEP exportiert die Rähmchen aller Zargen zusammen (22 bei zwei Zargen); hier gilt die Zahl je Zarge.
-- Nur beim ersten Lauf (beute_zarge fehlt noch) und nur, was der BEEP-Import angelegt hat.
DO $$
BEGIN
  IF to_regclass('bienen.beute_zarge') IS NULL THEN
    UPDATE beute_konfiguration k SET rahmen = k.rahmen / (coalesce(k.brutzargen, 0) + coalesce(k.honigzargen, 0))
    WHERE coalesce(k.brutzargen, 0) + coalesce(k.honigzargen, 0) > 1
      AND k.rahmen % (coalesce(k.brutzargen, 0) + coalesce(k.honigzargen, 0)) = 0
      AND EXISTS (SELECT 1 FROM belegung b JOIN extern_ref e ON e.intern_id = b.volk_id AND e.intern_typ = 'volk' AND e.system = 'beep'
                  WHERE b.beute_id = k.beute_id);
  END IF;
END $$;

ALTER TABLE beute ADD COLUMN IF NOT EXISTS farbe text CHECK (farbe ~ '^#[0-9a-f]{6}$');
ALTER TABLE beute ADD COLUMN IF NOT EXISTS zarge_breite_cm numeric(5,1) CHECK (zarge_breite_cm > 0);
ALTER TABLE beute ADD COLUMN IF NOT EXISTS zarge_tiefe_cm numeric(5,1) CHECK (zarge_tiefe_cm > 0);
ALTER TABLE beute ADD COLUMN IF NOT EXISTS zarge_hoehe_cm numeric(5,1) CHECK (zarge_hoehe_cm > 0);
ALTER TABLE beute ADD COLUMN IF NOT EXISTS raehmchen_breite_cm numeric(5,1) CHECK (raehmchen_breite_cm > 0);
ALTER TABLE beute ADD COLUMN IF NOT EXISTS raehmchen_hoehe_cm numeric(5,1) CHECK (raehmchen_hoehe_cm > 0);

CREATE TABLE IF NOT EXISTS beute_zarge (
  id               serial PRIMARY KEY,
  konfiguration_id int NOT NULL REFERENCES beute_konfiguration ON DELETE CASCADE,
  position         smallint NOT NULL CHECK (position >= 1),
  art              text NOT NULL CHECK (art IN ('brut','honig','futter','gitter')),
  farbe            text CHECK (farbe ~ '^#[0-9a-f]{6}$'),
  UNIQUE (konfiguration_id, position)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bienen_lesen') THEN
    GRANT SELECT ON beute_zarge TO bienen_lesen;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bienen_schreiben') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON beute_zarge TO bienen_schreiben;
    GRANT USAGE ON SEQUENCE beute_zarge_id_seq TO bienen_schreiben;
  END IF;
END $$;
COMMIT;
