-- SPDX-License-Identifier: GPL-3.0-or-later
-- Eigene Checklisten nach dem Vorbild von BEEP: Beschreibung und Quelle je Merkmal, Listen „ohne Öffnen der Beute“,
-- Archiv, neue Eingabearten (Mehrfachauswahl, Smileys); je Eintrag der Eindruck (1 schlecht, 2 mittel, 3 gut) und „braucht Aufmerksamkeit“.
-- Ändert eine bestehende Datenbank, ohne Daten zu löschen; mehrfach ausführbar. schema.sql enthält denselben Stand.
--   psql -v ON_ERROR_STOP=1 -d bienen -f server/datenbank/migrationen/2026-12-23-checklisten.sql   (als Besitzer des Schemas)
BEGIN;
SET search_path = bienen, public;

ALTER TABLE merkmal ADD COLUMN IF NOT EXISTS beschreibung text;
ALTER TABLE merkmal ADD COLUMN IF NOT EXISTS quelle text;
ALTER TABLE merkmal ADD COLUMN IF NOT EXISTS auffaellig boolean NOT NULL DEFAULT false;
ALTER TABLE merkmal DROP CONSTRAINT IF EXISTS merkmal_eingabetyp_check;
ALTER TABLE merkmal ADD CONSTRAINT merkmal_eingabetyp_check CHECK (eingabetyp IN
  ('janein','zahl','ganzzahl','liste','mehrfach','text','datum','bewertung','smileys','gruppe'));
ALTER TABLE checkliste ADD COLUMN IF NOT EXISTS ohne_oeffnen boolean NOT NULL DEFAULT false;
ALTER TABLE checkliste ADD COLUMN IF NOT EXISTS archiviert boolean NOT NULL DEFAULT false;
ALTER TABLE durchsicht ADD COLUMN IF NOT EXISTS eindruck smallint CHECK (eindruck BETWEEN 1 AND 3);
ALTER TABLE durchsicht ADD COLUMN IF NOT EXISTS aufmerksamkeit boolean;

-- Frühere BEEP-Importe haben beide Angaben als Notizzeile abgelegt; die Notiz bleibt unverändert
UPDATE durchsicht SET eindruck = CASE WHEN notiz LIKE '%BEEP: General impression: 8-)%' THEN 3
                                      WHEN notiz LIKE '%BEEP: General impression: 8-|%' THEN 2
                                      WHEN notiz LIKE '%BEEP: General impression: 8-(%' THEN 1 END
WHERE quelle = 'beep_import' AND eindruck IS NULL AND notiz LIKE '%BEEP: General impression: 8-%';
UPDATE durchsicht SET aufmerksamkeit = notiz LIKE '%BEEP: Needs attention: ja%'
WHERE quelle = 'beep_import' AND aufmerksamkeit IS NULL AND notiz LIKE '%BEEP: Needs attention: %';
COMMIT;
