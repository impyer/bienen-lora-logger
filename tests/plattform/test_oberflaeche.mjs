// SPDX-License-Identifier: GPL-3.0-or-later
// Oberfläche der Plattform im echten Browser (Chromium über Playwright) gegen die laufende Lese-API.
// Aufruf: node tests/plattform/test_oberflaeche.mjs <basis-url> <passwort> leer|verwaltung|voll [volk-id] [stand-id]
//   leer: Datenbank ohne Stammdaten → Leerzustände, keine Fehler
//   verwaltung: leerer Start, alles über die Oberfläche anlegen (Katalog, Stand, Volk, Gerät, Zuordnung, Vorlage)
//   voll: synthetischer Oktober 2026 (server/plattform/synthetisch.py) → Kacheln, Diagramme, Bänder, Lücken
// Braucht: npm install --no-save playwright@1.56.1 && npx playwright install chromium
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [basis, passwort, art, volk = '2', stand = '1'] = process.argv.slice(2);

let anz = 0, fehler = 0;
function pruefe(name, ok, info = '') {
  anz++;
  if (ok) { console.log('bestanden  ' + name); return; }
  fehler++;
  console.log(`FEHLER     ${name} ${info}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error title=test_oberflaeche::${name} ${String(info).slice(0, 400)}`);
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const seite = await browser.newPage({ timezoneId: 'America/New_York', viewport: { width: 1200, height: 900 } });
const jsFehler = [];
seite.on('pageerror', (e) => jsFehler.push(String(e)));
// API-Fehlerantworten (401, 404 …) zeigt die Oberfläche selbst an; der Browser meldet sie zusätzlich als „Failed to load
// resource“. Als Fehler zählen Skriptfehler, andere Konsolenfehler und fehlgeschlagene Dateien außerhalb von /api/.
seite.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) jsFehler.push(m.text()); });
seite.on('response', (r) => { if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/')) jsFehler.push(`${r.status()} ${r.url()}`); });

let schritt = 'Start';
// Sollwerte holt der Test bei der API selbst (gleiche Sitzung), die Anzeige muss sie wiedergeben
const api = (pfad) => seite.evaluate((p) => fetch('api/' + p).then((r) => r.json()), pfad);
const zahlDe = (t) => Number(String(t).replace(/\s/g, '').replace('−', '-').replace('±', '').replace(/\./g, '').replace(',', '.'));
const fmt = (w, n) => w.toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n });
async function oeffnen(hash) {
  await seite.goto(basis + '/' + hash, { waitUntil: 'load' });
  await seite.waitForFunction(() => !document.querySelector('main')?.innerText.includes('Lädt'), null, { timeout: 15000 });
}

try {
  await seite.goto(basis + '/', { waitUntil: 'load' });
  await seite.fill('input[type=password]', 'falsch-falsch');
  await seite.click('button[type=submit]');
  await seite.waitForSelector('.fehler', { timeout: 5000 });
  pruefe('falsches Passwort wird abgelehnt', (await seite.textContent('.fehler')).includes('Passwort falsch'));
  await seite.fill('input[type=password]', passwort);
  await seite.click('button[type=submit]');
  await seite.waitForSelector('h1:has-text("Bienenstand")', { timeout: 10000 });
  pruefe('Anmeldung führt zum Bienenstand', true);

  if (art === 'leer') {
    await oeffnen('#/');
    pruefe('Leerzustand Übersicht', (await seite.innerText('main')).includes('Noch keine Stände angelegt'));
    await oeffnen('#/datenquellen');
    pruefe('Leerzustand Datenquellen', (await seite.innerText('main')).includes('Der Importer ist noch nicht gelaufen'));
    await oeffnen('#/volk/1');
    pruefe('unbekanntes Volk zeigt Fehlermeldung statt leerer Seite', (await seite.innerText('main')).includes('Volk unbekannt'));
    // PLT26-17: Server mit altem Code (kein api_stand, neue Endpunkte 404) → verständlicher Hinweis statt „unbekannter Endpunkt“
    await seite.route('**/api/gesundheit', (r) => r.fulfill({ json: { datenbank: 'ok' } }));
    await seite.route('**/api/auswertung/auswahl*', (r) => r.fulfill({ status: 404, json: { detail: 'unbekannter Endpunkt' } }));
    await seite.route('**/api/staende*', (r) => r.fulfill({ json: [{ id: 1, name: 'S', voelker: [{ id: 1, name: 'V' }] }] }));
    await seite.reload();
    await oeffnen('#/analysen');
    await seite.waitForSelector('.warnung[role=alert]', { timeout: 10000 });
    const alt = await seite.innerText('main');
    pruefe('Versionsprüfung: alter Server wird gemeldet', alt.includes('passen nicht zusammen') && alt.includes('Server neu starten'), alt.slice(0, 300));
    pruefe('Versionsprüfung: 404 eines neuen Endpunkts verständlich', alt.includes('älterem Code') && !alt.includes('unbekannter Endpunkt'), alt.slice(0, 300));
    await seite.unrouteAll();
    await seite.reload();
    await oeffnen('#/');
    pruefe('Versionsprüfung: passender Server ohne Hinweis', !(await seite.innerText('main')).includes('passen nicht zusammen'));
  } else if (art === 'verwaltung') {
    const meldung = async () => { await seite.waitForSelector('.ok[role=status], .fehler', { timeout: 10000 }); return seite.innerText('main'); };
    schritt = 'Verwaltung öffnen';
    await oeffnen('#/verwaltung');
    schritt = 'Standardkatalog';
    await seite.click('button:has-text("Standardkatalog übernehmen")');
    pruefe('Verwaltung: Standardkatalog', (await meldung()).includes('12 Messgrößen neu'), (await seite.innerText('main')).slice(0, 300));
    schritt = 'Stand anlegen';
    await seite.fill('input[aria-label="Name des Stands"]', 'Teststand');
    await seite.click('button:has-text("Stand anlegen")');
    await seite.waitForSelector('td:has-text("Teststand")', { timeout: 10000 });
    pruefe('Verwaltung: Stand angelegt', true);
    schritt = 'Volk anlegen';
    const volk = seite.locator('form.block');
    await volk.locator('input[aria-label="Name des Volks"]').fill('Testvolk');
    await volk.locator('select[aria-label="Stand"]').selectOption({ label: 'Teststand' });
    await volk.locator('input[aria-label="Bezeichnung der Beute"]').fill('Testbeute');
    await volk.locator('button[type=submit]').click();
    await seite.waitForSelector('a:has-text("Testvolk")', { timeout: 10000 });
    pruefe('Verwaltung: Volk mit Beute angelegt', (await seite.innerText('main')).includes('Testbeute'));
    schritt = 'Gerät anlegen';
    await seite.fill('input[aria-label="TTN-Gerätename"]', 'beelogger-07');
    await seite.click('button:has-text("Gerät anlegen")');
    const geraet = seite.locator('article.geraet', { hasText: 'beelogger-07' });
    await geraet.waitFor({ timeout: 10000 });
    schritt = 'Gerät zuordnen';
    await geraet.locator('details').evaluate((d) => { d.open = true; });
    await geraet.locator('select[aria-label="Ziel"]').selectOption({ label: 'Testvolk' });
    await geraet.locator('button:has-text("Zuordnung speichern")').click();
    await seite.waitForSelector('article.geraet:has-text("an Testvolk")', { timeout: 10000 });
    schritt = 'Vorlage anwenden';
    const g2 = seite.locator('article.geraet', { hasText: 'beelogger-07' });
    await g2.locator('details').evaluate((d) => { d.open = true; });
    await g2.locator('button:has-text("Kanäle anlegen")').click();
    await seite.waitForSelector('.ok:has-text("5 Kanäle angelegt")', { timeout: 10000 }).catch(() => null);
    pruefe('Verwaltung: Zuordnung und Vorlage (5 Kanäle)', (await seite.innerText('main')).includes('5 Kanäle angelegt'),
           (await seite.innerText('main')).slice(0, 300));
    schritt = 'Werte nachtragen sichtbar';
    const gn = seite.locator('article.geraet', { hasText: 'beelogger-07' });
    await gn.locator('details').evaluate((d) => { d.open = false; });
    const knopf = gn.locator('button:has-text("Werte nachtragen")');
    // Die Meldung erscheint vor dem Neuladen der Geräteliste; der Knopf (nur bei vorhandenen Kanälen) kommt erst danach
    await knopf.waitFor({ state: 'visible', timeout: 10000 }).catch(() => null);
    pruefe('Werte nachtragen: sichtbar ohne „ändern“ aufzuklappen, nach der Vorlage hervorgehoben mit Hinweis',
           (await knopf.isVisible()) && (await knopf.getAttribute('class') || '').includes('wichtig')
             && (await seite.innerText('main')).includes('„Werte nachtragen“ klicken'),
           `sichtbar=${await knopf.isVisible()} klasse=${await knopf.getAttribute('class')}`);
    await knopf.click();
    await seite.waitForSelector('.ok:has-text("Messwerte nachgetragen")', { timeout: 10000 }).catch(() => null);
    pruefe('Werte nachtragen: Ergebnis gemeldet, Hervorhebung weg',
           (await seite.innerText('main')).includes('Messwerte nachgetragen')
             && !((await gn.locator('button:has-text("Werte nachtragen")').getAttribute('class')) || '').includes('wichtig'),
           (await seite.innerText('main')).slice(0, 300));
    schritt = 'Kanal beenden';
    const g3 = seite.locator('article.geraet', { hasText: 'beelogger-07' });
    pruefe('Verwaltung: Messgröße mit Namen statt Code', (await g3.innerText()).includes('Relative Feuchte'), (await g3.innerText()).slice(0, 200));
    const zeileVBatt = g3.locator('tr', { hasText: 'VBatt' });
    let frage = '';
    seite.once('dialog', (d) => { frage = d.message(); d.dismiss(); });
    await zeileVBatt.locator('button:has-text("beenden")').click();
    await seite.waitForTimeout(500);
    pruefe('Kanal beenden: Rückfrage nennt Kanal und Zeitpunkt; Abbrechen ändert nichts',
           frage.includes('VBatt') && frage.includes('Spannung') && await zeileVBatt.locator('button:has-text("beenden")').count() === 1, frage);
    seite.once('dialog', (d) => d.accept());
    await zeileVBatt.locator('button:has-text("beenden")').click();
    const beendet = await seite.waitForSelector('article.geraet:has-text("beelogger-07") tr.beendet:has-text("VBatt")', { timeout: 10000 }).catch(() => null);
    pruefe('Kanal beenden: nach Bestätigung beendet', !!beendet, (await seite.innerText('main')).slice(0, 200));
    await oeffnen('#/');
    const k = await seite.$$eval('.kachel strong', (e) => e.map((x) => x.textContent));
    pruefe('Verwaltung: Volk erscheint in der Übersicht', JSON.stringify(k) === '["Testvolk"]', JSON.stringify(k));

    // Stockkarte am Handy: Checkliste übernehmen, Durchsicht mit Werten, Maßnahme; danach im Cockpit sichtbar
    schritt = 'Stockkarte am Handy';
    await seite.setViewportSize({ width: 390, height: 844 });
    await oeffnen('#/stockkarte');
    await seite.click('button:has-text("Standard-Checkliste übernehmen")');
    await seite.waitForSelector('.merkmal', { timeout: 10000 });
    await seite.locator('label.volkwahl', { hasText: 'Testvolk' }).locator('input').check();
    await seite.locator('.merkmal', { hasText: 'Königin anwesend' }).locator('button:has-text("ja")').click();
    await seite.fill('input[aria-label="Brutwaben"]', '6');
    await seite.click('[aria-label="Sanftmut"] button[aria-label="4 von 5"]');
    await seite.click('[aria-label="Eindruck"] button[aria-label="gut"]');
    await seite.fill('input[aria-label="Erinnerung"]', 'Futter prüfen');
    await seite.click('button.haupt');
    await seite.waitForSelector('.ok:has-text("Gespeichert (1 Eintrag)")', { timeout: 10000 });
    pruefe('Stockkarte: Durchsicht gespeichert', true);
    const breit = await seite.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    pruefe('Stockkarte: kein waagrechtes Scrollen bei 390 px', breit <= 0, `${breit} px zu breit`);
    pruefe('Stockkarte: Erinnerung wird offene Aufgabe', (await seite.innerText('.aufgaben')).includes('Testvolk: Futter prüfen'));
    schritt = 'Stockkarte Maßnahme';
    await seite.click('.reiter button:has-text("Maßnahme")');
    await seite.locator('label.volkwahl', { hasText: 'Testvolk' }).locator('input').check();
    await seite.selectOption('select[aria-label="Art der Maßnahme"]', 'fuetterung');
    await seite.fill('input[aria-label="Menge"]', '5');
    await seite.fill('input[aria-label="Einheit"]', 'kg');
    await seite.click('button.haupt');
    await seite.waitForSelector('.ok:has-text("Gespeichert (1 Eintrag)")', { timeout: 10000 });
    await seite.setViewportSize({ width: 1200, height: 900 });
    schritt = 'Stockkarte im Cockpit';
    await oeffnen('#/');
    await seite.click('.kachel:has-text("Testvolk")');
    await seite.waitForSelector('.chronik li', { timeout: 10000 });
    const sk = await seite.innerText('.chronik');
    pruefe('Cockpit: Durchsicht mit Werten und Fütterung', sk.includes('Königin anwesend: ja') && sk.includes('Eindruck gut') && sk.includes('Brutwaben 6')
           && sk.includes('Sanftmut 4/5') && sk.includes('Fütterung') && sk.includes('5,0 kg'), sk.slice(0, 400));
    schritt = 'Stockkarte bearbeiten';
    await seite.locator('.chronik li', { hasText: 'Durchsicht' }).locator('a:has-text("bearbeiten")').click();
    await seite.waitForSelector('h1:has-text("Eintrag bearbeiten")', { timeout: 10000 });
    pruefe('Bearbeiten: Werte vorbelegt', await seite.locator('input[aria-label="Brutwaben"]').inputValue() === '6');

    // Checklisten nach dem Vorbild von BEEP: Suche im vollen Baum, Unterpunkt bringt seine Fragen mit, speichern, benutzen
    schritt = 'Checklisten';
    await oeffnen('#/checklisten');
    await seite.click('.vorlage:has-text("Leere Liste")');
    await seite.fill('input[aria-label="Name der Checkliste"]', 'Schwarmkontrolle');
    pruefe('Checklisten: voller BEEP-Baum zur Auswahl, Speichern erst mit Merkmal', /2\d\d zur Auswahl/.test(await seite.innerText('.editorraster')) && await seite.isDisabled('.checklisten button.haupt'));
    await seite.fill('input[type=search]', 'schwarmzellen');
    const baum = await seite.$$eval('.baum label', (e) => e.map((x) => x.childNodes[1].textContent.trim()));
    pruefe('Checklisten: Suche findet Unterpunkt samt Fragen darüber', ['Weiselzellen', 'Schwarmzellen', 'Anzahl'].every((t) => baum.includes(t)) && baum.length < 8, baum.join());
    await seite.locator('.baum li', { hasText: 'Anzahl' }).locator('input').first().check();
    await seite.fill('input[type=search]', 'kalkbrut');
    pruefe('Checklisten: Suche findet auch Auswahlmöglichkeiten', (await seite.innerText('.baum')).includes('Krankheiten durch Erreger'));
    await seite.locator('.baum li', { hasText: 'Krankheiten durch Erreger' }).locator('input').check();
    const gewaehlt = () => seite.$$eval('.gewaehltes li:not(.untergruppe) > span:first-child', (e) => e.map((x) => x.textContent.trim()).join('|'));
    pruefe('Checklisten: Unterpunkt bringt seine Fragen mit', await gewaehlt() === 'Weiselzellen|↳ Schwarmzellen|↳ Schwarmzellen: Anzahl|Krankheiten durch Erreger', await gewaehlt());
    await seite.click('button[aria-label="Störungen nach oben"]');
    pruefe('Checklisten: Hauptgruppe verschoben', (await gewaehlt()).startsWith('Krankheiten'), await gewaehlt());
    await seite.click('.checklisten button.haupt');
    await seite.waitForSelector('.checklisten .ok:has-text("Gespeichert")', { timeout: 10000 });
    pruefe('Checklisten: Liste gespeichert', (await api('stockkarte/checklisten')).find((l) => l.name === 'Schwarmkontrolle').merkmale.map((m) => m.code).join() === 'beep_515,beep_412,beep_417,beep_807');
    await oeffnen('#/stockkarte?volk=' + (await api('staende'))[0].voelker[0].id);
    await seite.selectOption('select[aria-label="Checkliste"]', { label: 'Schwarmkontrolle' });
    pruefe('Durchsicht: Unterpunkte erst nach „ja“', await seite.locator('input[aria-label="Schwarmzellen: Anzahl"]').count() === 0);
    await seite.locator('[aria-label="Weiselzellen"] .ja').click();
    await seite.locator('[aria-label="Schwarmzellen"] .ja').click();
    await seite.fill('input[aria-label="Schwarmzellen: Anzahl"]', '4');
    await seite.selectOption('select[aria-label="Krankheiten durch Erreger"]', 'Pilze: Kalkbrut');
    await seite.click('button.haupt');
    await seite.waitForSelector('.ok:has-text("Gespeichert (1 Eintrag)")', { timeout: 10000 });
    await oeffnen('#/volk/' + (await api('staende'))[0].voelker[0].id);
    await seite.waitForSelector('.chronik li', { timeout: 10000 });
    const skb = await seite.innerText('.chronik');
    pruefe('Durchsicht: Werte der eigenen Liste im Cockpit', skb.includes('Schwarmzellen: Anzahl 4') && skb.includes('Pilze: Kalkbrut'), skb.slice(0, 300));

    // Kontrolle ohne Einrichtung: Vorlage steht bereit und wird beim ersten Speichern angelegt
    schritt = 'Kontrolle';
    await seite.setViewportSize({ width: 390, height: 844 });
    await oeffnen('#/kontrolle');
    pruefe('Kontrolle: Vorlage ohne Einrichtung, Speichern gesperrt', await seite.inputValue('select[aria-label="Checkliste"]') === 'Völkerkontrolle' && await seite.isDisabled('.speicherleiste button'));
    const breitK = await seite.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    pruefe('Kontrolle: kein waagrechtes Scrollen bei 390 px', breitK <= 0, `${breitK} px zu breit`);
    await seite.setViewportSize({ width: 1200, height: 900 });

    // PLT26-15: Sitzung läuft während der Eingabe ab → Anmeldung über der Seite, Eingabe bleibt, Speichern wird wiederholt
    schritt = 'Sitzungsablauf';
    await oeffnen('#/stockkarte?art=massnahme');
    await seite.locator('label.volkwahl', { hasText: 'Testvolk' }).locator('input').check();
    await seite.fill('input[aria-label="Mittel"]', 'Ameisensäure 60 %');
    await seite.context().clearCookies();
    await seite.click('button.haupt');
    await seite.waitForSelector('.ueberlagerung', { timeout: 10000 });
    pruefe('Sitzungsablauf: Anmeldung über der Seite, Eingabe noch da',
           await seite.locator('input[aria-label="Mittel"]').inputValue() === 'Ameisensäure 60 %');
    await seite.fill('.ueberlagerung input[type=password]', passwort);
    await seite.click('.ueberlagerung button[type=submit]');
    await seite.waitForSelector('.ok:has-text("Gespeichert (1 Eintrag)")', { timeout: 10000 });
    pruefe('Sitzungsablauf: nach Anmeldung gespeichert', !(await seite.$('.ueberlagerung')));
  } else {
    await oeffnen('#/?zeit=2026-10-31T23:00:00Z');
    const kacheln = await seite.$$eval('.kachel strong', (e) => e.map((x) => x.textContent));
    pruefe('Übersicht: Völker nach Vereinigung', JSON.stringify(kacheln) === JSON.stringify(['Volk 1 (syn)', 'Volk 2 (syn)', 'Volk 4 (syn)']), JSON.stringify(kacheln));
    pruefe('Übersicht: aktuelle Kacheln nicht veraltet', await seite.locator('.kachel.veraltet').count() === 0);
    const hinweis = await seite.innerText('main .technik-hinweis');
    pruefe('Übersicht: Hinweise nach Art, Steuerfelder nicht gezählt (M-05)', hinweis.includes('2 Geräte ohne Zuordnung')
           && hinweis.includes('7 unbenannte Felder') && !/\b3\d\b/.test(hinweis), hinweis);
    await oeffnen('#/?zeit=2026-11-02T12:00:00Z');
    pruefe('Übersicht: zwei Tage ohne Messung → alle veraltet', await seite.locator('.kachel.veraltet').count() === 3);

    // Dashboard nach Design v0.3: Standleiste, Beutensymbol, drei Status, Liste/Kacheln, keine Gerätenamen
    await oeffnen('#/?zeit=2026-10-16T08:00:00Z');
    const leiste = await seite.innerText('.standleiste');
    const dash = await api('staende?zeit=2026-10-16T08:00:00Z');
    const regen24 = dash.find((x) => x.name === 'Hauptstand (synthetisch)').umwelt.regen_24h;
    pruefe('Dashboard: Standleiste mit Luft, Luftdruck, Wind und Regen (Wert der API)', ['Luft', 'Luftdruck', 'Wind', 'Regen'].every((t) => leiste.includes(t))
           && leiste.includes(fmt(regen24, 1) + ' mm in 24 h'), leiste);
    pruefe('Dashboard: Beutensymbol und drei Status je Volk', await seite.locator('.volkkachel svg.beute').count() === 3
           && await seite.locator('.volkkachel .status .chip').count() === 9, String(await seite.locator('.volkkachel .status .chip').count()));
    const v2 = dash.find((x) => x.name === 'Hauptstand (synthetisch)').voelker.find((v) => v.name === 'Volk 2 (syn)');
    const v2kachel = await seite.innerText('.volkkachel:has-text("Volk 2 (syn)") .status');
    pruefe('Dashboard: Milbenfall zeigt die Zählung der API', !!v2.varroa && v2kachel.includes(fmt(v2.varroa.milben_pro_tag, 1) + ' Milben/Tag'), v2kachel);
    pruefe('Dashboard: Technik-Hinweis nur einmal', await seite.locator('.technik-hinweis').count() === 1);
    const kachelText = await seite.innerText('.kacheln');
    pruefe('Dashboard: keine Gerätenamen', !/logger-0|wetterstation/i.test(kachelText), kachelText.slice(0, 200));
    await seite.click('.segmente button:has-text("Liste")');
    await seite.waitForSelector('table.volkliste', { timeout: 5000 });
    pruefe('Dashboard: Liste statt Kacheln, eine Zeile je Volk', await seite.locator('table.volkliste tbody tr').count() === 3);
    await seite.setViewportSize({ width: 1360, height: 900 });
    pruefe('Dashboard: Liste passt mit allen Spalten auf 1360 px', await seite.$$eval('table.volkliste', (t) => t.every((x) => x.scrollWidth <= x.parentElement.clientWidth)));
    await seite.setViewportSize({ width: 1200, height: 900 });
    await seite.selectOption('select[aria-label=Sortierung]', 'name');
    const namen = await seite.$$eval('table.volkliste tbody tr td:first-child', (e) => e.map((x) => x.textContent.trim()));
    pruefe('Dashboard: sortiert nach Name', JSON.stringify(namen) === JSON.stringify(['Volk 1 (syn)', 'Volk 2 (syn)', 'Volk 4 (syn)']), JSON.stringify(namen));
    await seite.click('.segmente button:has-text("Stand")');
    await seite.waitForSelector('.standreihe', { timeout: 5000 });
    pruefe('Dashboard: Ansicht Stand, ein Platz mit Beutenbild je Volk', await seite.locator('.standplatz svg.beute').count() === 3);
    await seite.click('.segmente button:has-text("Kacheln")');
    const farben = await seite.$$eval('.volkkachel:has-text("Volk 1 (syn)") svg.beute rect', (r) => r.map((x) => [x.getAttribute('class'), getComputedStyle(x).fill]));
    pruefe('Dashboard: Zargen in Reihenfolge und Farbe der Datenbank', JSON.stringify(farben) === JSON.stringify([['honig', 'rgb(39, 130, 14)'], ['honig', 'rgb(234, 212, 158)'],
      ['gitter', 'rgb(158, 158, 158)'], ['brut', 'rgb(39, 130, 14)']]), JSON.stringify(farben));

    // Völkerkontrolle: ein Blatt für alle Völker, je Volk eigene Werte; Milbenfall als Listenpunkt; schon gezählt gesperrt
    schritt = 'Kontrolle';
    await seite.setViewportSize({ width: 1360, height: 900 });
    await oeffnen('#/kontrolle?zeit=2026-10-31T11:00:00Z');
    const zeileK = (v) => seite.locator('.kontrollblatt tbody tr', { hasText: v });
    pruefe('Kontrolle: alle Völker beider Stände', await seite.locator('.kontrollblatt tbody tr').count() === 3);
    pruefe('Kontrolle: Blatt passt auf 1360 px', await seite.$$eval('.blattrahmen', (b) => b.every((x) => x.scrollWidth <= x.clientWidth)));
    await zeileK('Volk 1 (syn)').locator('input[aria-label$="Milbenfall (Windel)"]').fill('2');
    await zeileK('Volk 1 (syn)').locator('input[aria-label$="Milbenfall (Windel)"]').press('Enter');
    pruefe('Kontrolle: Enter springt zur nächsten Milbenzahl', (await seite.evaluate(() => document.activeElement.getAttribute('aria-label'))) === 'Volk 2 (syn): Milbenfall (Windel)');
    await zeileK('Volk 2 (syn)').locator('input[aria-label$="Milbenfall (Windel)"]').fill('0');
    await zeileK('Volk 2 (syn)').locator('.kv-achtung .ja').click();
    await zeileK('Volk 2 (syn)').locator('.kv-notiz input').fill('unruhig am Flugloch');
    await seite.click('button:has-text("Übrige: Eindruck gut")');
    pruefe('Kontrolle: „Übrige gut“ lässt das auffällige Volk aus', await seite.locator('.kv-eindruck .s3.aktiv').count() === 2 && await zeileK('Volk 2 (syn)').locator('.s3.aktiv').count() === 0);
    await seite.click('.speicherleiste button');
    await seite.waitForSelector('.speicherleiste .ok:has-text("Gespeichert: 2 Zählungen, 3 Kontrollen.")', { timeout: 10000 });
    await seite.waitForSelector('a.gezaehlt', { timeout: 10000 });
    pruefe('Kontrolle: gezählte Völker gesperrt mit Verweis, übriges weiter offen', await zeileK('Volk 1 (syn)').locator('a.gezaehlt:has-text("2 erfasst")').count() === 1
           && await seite.locator('input[aria-label$="Milbenfall (Windel)"]').count() === 1);
    await oeffnen('#/?zeit=2026-10-31T12:00:00Z');
    const bedarf = await seite.innerText('.handlungsbedarf');
    pruefe('Bienenstand: „braucht Aufmerksamkeit“ mit Notiz im Handlungsbedarf', bedarf.includes('Volk 2 (syn)') && bedarf.includes('braucht Aufmerksamkeit – unruhig am Flugloch'), bedarf);
    pruefe('Bienenstand: Status Kontrolle heute', (await seite.innerText('.volkkachel:has-text("Volk 1 (syn)") .status')).includes('Kontrolle heute'));
    await seite.setViewportSize({ width: 1200, height: 900 });
    await oeffnen('#/?zeit=2026-10-16T08:00:00Z');

    // Beute gestalten (Vorbild BEEP): Zarge dazu, färben, ziehen, speichern, verwerfen; Verlauf und Maßnahme
    schritt = 'Beute gestalten';
    await seite.click('.volkkachel:has-text("Volk 4 (syn)") a:has-text("Beute")');
    await seite.waitForSelector('.buehne svg.beute', { timeout: 10000 });
    const reihe = () => seite.$$eval('.zargenliste .zargenname', (e) => e.map((x) => x.textContent.trim()).join(','));
    pruefe('Beute: Ausgangsaufbau, Speichern gesperrt', await reihe() === 'Brutzarge' && await seite.isDisabled('.aufbau button.haupt'), await reihe());
    for (const a of ['Honigzarge', 'Absperrgitter', 'Futterzarge']) await seite.click(`.vorrat button:has-text("${a}")`);
    pruefe('Beute: Zargen am richtigen Platz, zweite Futterzarge gesperrt', await reihe() === 'Futterzarge,Honigzarge,Absperrgitter,Brutzarge'
           && await seite.isDisabled('.vorrat button:has-text("Futterzarge")'), await reihe());
    await seite.click('.zargenliste li:nth-child(2) .zargenname');
    await seite.click('.zargenfarbe .farbfeld[aria-label="Rot"]');
    const mitte = async (n) => { const b = await seite.locator(`.buehne [data-zarge="${n}"]`).boundingBox(); return [b.x + b.width / 3, b.y + b.height / 2]; };
    const [hx, hy] = await mitte(1), [, by] = await mitte(3);
    await seite.mouse.move(hx, hy); await seite.mouse.down(); await seite.mouse.move(hx, (hy + by) / 2, { steps: 5 }); await seite.mouse.move(hx, by + 8, { steps: 5 }); await seite.mouse.up();
    pruefe('Beute: Zarge mit der Maus gezogen', await reihe() === 'Futterzarge,Absperrgitter,Brutzarge,Honigzarge', await reihe());
    await seite.click('button[aria-label="Honigzarge nach oben"]'); await seite.click('button[aria-label="Honigzarge nach oben"]');
    pruefe('Beute: mit Pfeilen umgestellt, Farbe wandert mit', await reihe() === 'Futterzarge,Honigzarge,Absperrgitter,Brutzarge'
           && await seite.$eval('.buehne [data-zarge="1"] rect.honig', (r) => getComputedStyle(r).fill) === 'rgb(216, 13, 13)', await reihe());
    await seite.click('.aufbau button:has-text("Verwerfen")');
    pruefe('Beute: Verwerfen stellt den gespeicherten Aufbau her', await reihe() === 'Brutzarge');
    await seite.click('.vorrat button:has-text("Honigzarge")');
    await seite.click('.farbwahl[aria-label="Farbe der Beute"] .farbfeld[aria-label="Blau"]');
    await seite.fill('input[aria-label="Zeitpunkt des Umbaus"]', '2026-10-30T10:00');
    await seite.click('.aufbau button.haupt');
    await seite.waitForSelector('.aufbau .ok', { timeout: 10000 });
    pruefe('Beute: Umbau gespeichert, Verlauf mit drei Ständen, frühere Beute endet beim Umsetzen', (await seite.innerText('.aufbau .ok')).includes('Stockkarte') && await seite.locator('.verlauf li').count() === 3
           && /bis 20\.10\.2026[\s\S]*Beute 4/.test(await seite.innerText('.verlauf li:last-child')) && await seite.isDisabled('.aufbau button.haupt'), await seite.innerText('.verlauf'));
    const v4 = dash.flatMap((s) => s.voelker).find((v) => v.name === 'Volk 4 (syn)').id;
    const e4 = await api(`voelker/${v4}/ereignisse?von=2026-10-30T00:00:00Z&bis=2026-10-31T00:00:00Z`);
    pruefe('Beute: Umbau als Maßnahme zur gewählten Ortszeit', e4.massnahmen.length === 1 && e4.massnahmen[0].art === 'zarge_auf' && e4.massnahmen[0].von.startsWith('2026-10-30T09:00'), JSON.stringify(e4.massnahmen));
    await seite.click('button[aria-label="Honigzarge entfernen"]');
    await seite.check('input[value="berichtigen"]');
    await seite.click('.aufbau button.haupt');
    await seite.waitForSelector('.aufbau .ok:has-text("Gespeichert.")', { timeout: 10000 });
    const nach = await api(`voelker/${v4}/ereignisse?von=2026-10-30T00:00:00Z&bis=2026-12-31T00:00:00Z`);
    pruefe('Beute: Berichtigen ohne neuen Eintrag und ohne neuen Stand', nach.massnahmen.length === 1 && await seite.locator('.verlauf li').count() === 3 && await reihe() === 'Brutzarge');
    await seite.fill('.aufbau .feld:has-text("Bezeichnung") input', 'Test Fehler');
    await seite.route('**/api/verwaltung/beuten/*/aufbau', (r) => r.fulfill({ status: 409, json: { detail: 'Testkonflikt' } }));
    await seite.click('.aufbau button.haupt');
    await seite.waitForSelector('.aufbau .fehler', { timeout: 10000 });
    pruefe('Beute: Fehler des Servers sichtbar, Eingabe bleibt', (await seite.innerText('.aufbau .fehler')).includes('Testkonflikt') && await seite.inputValue('.aufbau .feld:has-text("Bezeichnung") input') === 'Test Fehler');
    await seite.unrouteAll();
    await seite.setViewportSize({ width: 360, height: 740 });
    const breiten = [];
    for (const h of [`#/volk/${v4}/beute`, '#/?zeit=2026-10-16T08:00:00Z']) { await oeffnen(h); breiten.push(await seite.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)); }
    pruefe('Handy 360 px: Beute gestalten und Bienenstand ohne seitliches Schieben', breiten.every((b) => b <= 0), JSON.stringify(breiten));
    await seite.setViewportSize({ width: 1200, height: 900 });

    // Umwelt nach Konzept: je Thema ein Diagramm, Windrose, Regen je Stunde aus dem Zähler, keine Gerätespannung
    const stand = dash.find((x) => x.name === 'Hauptstand (synthetisch)').id;
    await oeffnen(`#/stand/${stand}/umwelt?bis=2026-10-17T00:00:00Z&tage=7`);
    await seite.waitForFunction(() => window.bienenDiagramme?.umwelt_windrose && window.bienenDiagramme?.umwelt_regen, null, { timeout: 10000 });
    const umw = await seite.evaluate(() => Object.fromEntries(Object.entries(window.bienenDiagramme).filter(([k]) => k.startsWith('umwelt_'))
      .map(([k, c]) => [k, c.getOption().series.map((x) => x.name)])));
    pruefe('Umwelt: Luft, Druck, Wind, Windrose, Regen, Licht getrennt', ['umwelt_luft', 'umwelt_druck', 'umwelt_wind', 'umwelt_windrose', 'umwelt_regen', 'umwelt_licht']
           .every((k) => umw[k]), JSON.stringify(Object.keys(umw)));
    pruefe('Umwelt: keine Spannung, Feuchte nicht beim Luftdruck', !JSON.stringify(umw).includes('Spannung') && !umw.umwelt_druck.some((n) => n.includes('Feuchte')), JSON.stringify(umw));
    const regenBalken = await seite.evaluate(() => window.bienenDiagramme.umwelt_regen.getOption().series[0].data.filter((p) => p[1] > 0).length);
    pruefe('Umwelt: Regen als Stundenbalken mit Werten', regenBalken > 0, String(regenBalken));

    // Volk-Cockpit: 1 Jahr beginnt beim ersten Wert, keine Gerätenamen im Kopf
    await oeffnen(`#/volk/${volk}?bis=2026-11-01T00:00:00Z&tage=365`);
    await seite.waitForFunction(() => window.bienenDiagramme?.verlauf, null, { timeout: 10000 });
    const jahr = await seite.evaluate(() => window.bienenDiagramme.verlauf.getOption().xAxis[0].min);
    pruefe('Cockpit 1 Jahr: Zeitachse beginnt bei den Daten (Oktober), nicht im Vorjahr', jahr >= Date.parse('2026-09-01T00:00:00Z'), new Date(jahr).toISOString());
    pruefe('Cockpit: keine Gerätenamen im Kopf', !/logger-0/.test(await seite.innerText('.stammdaten')), await seite.innerText('.stammdaten'));

    await oeffnen(`#/volk/${volk}?bis=2026-10-15T23:59:59Z&tage=14`);
    await seite.waitForFunction(() => window.bienenDiagramme?.verlauf, null, { timeout: 10000 });
    const o = await seite.evaluate(() => {
      const opt = window.bienenDiagramme.verlauf.getOption();
      const g = opt.series.find((s) => s.name.startsWith('Gewicht'));
      return { namen: opt.series.filter((s) => s.type === 'line').map((s) => s.name), nullen: g.data.filter((p) => p[1] === null).length,
               felder: opt.grid.length, milben: (opt.series.find((s) => s.name === 'Milbenfall') || { data: [] }).data.length,
               marken: (opt.series.find((s) => s.name === 'Stockkarte') || { data: [] }).data.map((d) => d.label.formatter),
               achsenGleich: new Set(opt.xAxis.map((x) => String(x.min) + String(x.max))).size === 1,
               nullwerte: g.data.filter((p) => p[1] === 0).length, verbinden: g.connectNulls,
               flaechen: (opt.series[0].markArea?.data || []).map((a) => a[0].name),
               bilanz: !!window.bienenDiagramme.bilanz };
    });
    pruefe('Cockpit: Gewicht und Temperaturen vorgewählt', o.namen.length === 3 && o.namen.some((n) => n.startsWith('Gewicht')), JSON.stringify(o.namen));
    pruefe('Cockpit: Lücke als null, nicht verbunden, keine 0', o.nullen >= 1 && o.nullwerte === 0 && o.verbinden === false, JSON.stringify(o));
    pruefe('Cockpit: Behandlung als Band (K-04)', o.flaechen.includes('Behandlung'), JSON.stringify(o.flaechen));
    pruefe('Cockpit: Durchsicht ohne Uhrzeit als Tagesband (K-03)', o.flaechen.some((f) => f.includes('Uhrzeit übernommen')), JSON.stringify(o.flaechen));
    pruefe('Cockpit: Tagesbilanz-Diagramm', o.bilanz);
    pruefe('Cockpit: gestapelte Felder mit gemeinsamer Zeitachse', o.felder >= 4 && o.achsenGleich, JSON.stringify(o));
    pruefe('Cockpit: Milbenfall als Tagesbalken (Windel 3 Tage)', o.milben === 3, JSON.stringify(o.milben));
    pruefe('Cockpit: Stockkarten-Marken B, D, V', ['B', 'D', 'V'].every((b) => o.marken.includes(b)), JSON.stringify(o.marken));
    // Vorher/Nachher: jüngste Maßnahme ist vorgewählt, Tabelle mit Gewicht und Temperaturen
    await seite.waitForSelector('table.vergleich tbody tr', { timeout: 10000 });
    const vn = await seite.innerText('table.vergleich');
    pruefe('Cockpit: Vorher/Nachher-Tabelle', vn.includes('Gewicht, Tagesbilanz') && vn.includes('Brutnest'), vn.slice(0, 300));
    await seite.click('.segmente button:has-text("± 7 T")');
    await seite.waitForFunction(() => (window.bienenDiagramme.verlauf.getOption().series[0].markArea.data || []).length >= 4, null, { timeout: 10000 });
    pruefe('Cockpit: Vorher/Nachher-Fenster als Bänder', true);
    schritt = 'Kennzahlen des Cockpits';
    const p = `von=2026-10-01T23:59:59Z&bis=2026-10-15T23:59:59Z`;
    const mr = await api(`voelker/${volk}/messreihen?${p}`);
    const tb = await api(`voelker/${volk}/tagesbilanz?${p}`);
    const letzt = (r) => r.punkte.filter((x) => x[1] !== null).at(-1)[1];
    const kacheln2 = await seite.$$eval('.kennzahl', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ')));
    const gw = letzt(mr.reihen.find((r) => r.messgroesse === 'gewicht'));
    const bt = letzt(mr.reihen.find((r) => r.messgroesse === 'temperatur' && r.zone === 'brutnest'));
    const lb = tb.at(-1).bilanz_kg;
    pruefe('Kennzahl Gewicht = letzter Messwert', kacheln2[0].includes(fmt(gw, 1)), `${kacheln2[0]} / ${gw}`);
    pruefe('Kennzahl Tagesbilanz = letzter Tag', kacheln2[0].includes((lb > 0 ? '+' : '') + fmt(lb, 2)), `${kacheln2[0]} / ${lb}`);
    pruefe('Kennzahl Brutnest = Brutnest, nicht außen', kacheln2[1].includes(fmt(bt, 1)), `${kacheln2[1]} / ${bt}`);
    pruefe('Kennzahl Milbenfall = jüngste Windel', kacheln2[2].includes('15,0') && kacheln2[2].includes('Windel'), kacheln2[2]);
    const zeiten = await seite.$$eval('.chronik li', (e) => e.map((x) => x.querySelector('.klein').innerText.slice(0, 6)));
    const ms = zeiten.map((z) => Date.UTC(2026, Number(z.slice(3, 5)) - 1, Number(z.slice(0, 2))));
    pruefe('Chronik: neueste zuerst', ms.every((m, i) => i === 0 || ms[i - 1] >= m) && ms.length >= 3, JSON.stringify(zeiten));
    const tabelle = await seite.innerText('.chronik');
    pruefe('Cockpit: Stockkarte mit Varroa pro Tag', tabelle.includes('45 Milben, 15,0 pro Tag'), tabelle.slice(0, 300));
    // Zeitanzeige in Europe/Berlin, obwohl der Browser in New York steht
    pruefe('Cockpit: Zeiten in Europe/Berlin', tabelle.includes('01.10., 10:00'), tabelle.slice(0, 200));

    // PLT26-14: Datum „bis“ ist das Ende des Ortstags, auch in der Sommerzeit; Kopfzeile zeigt denselben Tag
    schritt = 'Zeitraum bis';
    await seite.fill('input[aria-label="Zeitraum bis"]', '2026-10-20');
    await seite.waitForFunction(() => location.hash.includes('bis='), null, { timeout: 10000 });
    await seite.waitForFunction(() => !document.querySelector('main')?.innerText.includes('Lädt'), null, { timeout: 15000 });
    const bis = new URLSearchParams(await seite.evaluate(() => location.hash.split('?')[1])).get('bis');
    pruefe('Zeitraum: bis = Mitternacht Ortszeit (MESZ)', bis === '2026-10-20T22:00:00.000Z', bis);
    pruefe('Zeitraum: Datumsfeld und Kopfzeile zeigen den 20.10.', await seite.inputValue('input[aria-label="Zeitraum bis"]') === '2026-10-20'
           && (await seite.innerText('.cockpit .kopfzeile')).includes('–20.10.'), await seite.innerText('.cockpit .kopfzeile'));

    // PLT26-13: Tarieren in Volk 1; der Eingriffstag zählt nicht als „nachher“
    schritt = 'Vorher/Nachher Tarieren';
    await oeffnen(`#/volk/1?bis=2026-10-26T23:00:00.000Z&tage=14`);
    await seite.waitForSelector('table.vergleich tbody tr', { timeout: 10000 });
    const tr = await seite.evaluate(() => [...document.querySelectorAll('table.vergleich tbody tr')].find((z) => z.innerText.includes('Tagesbilanz'))
      ?.innerText.split('	').map((x) => x.trim()));
    const zahl = (t) => Number(String(t).replace('−', '-').replace('±', '').replace(',', '.'));
    pruefe('Vorher/Nachher: Tarieren-Tag nicht als Wirkung', tr && Math.abs(zahl(tr[2])) < 0.2 && Math.abs(zahl(tr[3])) < 0.2, JSON.stringify(tr));
    pruefe('Vorher/Nachher: ausgelassener Eingriffstag genannt', (await seite.innerText('aside')).includes('ohne 1 Tag(e) mit Eingriff'));
    // Fenster enthält den Vereinigungssprung (+6 kg ohne erfassten Eingriff) → Achse ±7,2; Tarieren (−30) abgeschnitten
    const yb = await seite.evaluate(() => { const o = window.bienenDiagramme.bilanz.getOption();
      return { min: o.yAxis[0].min, max: o.yAxis[0].max, label: o.series[0].data.filter((d) => d.label?.show).map((d) => d.value[1]) }; });
    pruefe('Tagesbilanz: Achse nach Tagen ohne Eingriff, Tarieren abgeschnitten mit Wert (M-09)',
           yb.max === 7.2 && yb.min === -7.2 && yb.label.length === 1 && yb.label[0] < -29, JSON.stringify(yb));

    schritt = 'Dunkles Schema';
    const dunkel = await browser.newPage({ colorScheme: 'dark', timezoneId: 'Europe/Berlin', viewport: { width: 1200, height: 900 } });
    await dunkel.goto(basis + '/');
    await dunkel.fill('input[type=password]', passwort);
    await dunkel.click('button[type=submit]');
    await dunkel.waitForSelector('nav', { timeout: 10000 });
    await dunkel.goto(basis + '/#/volk/1?bis=2026-10-26T23:00:00.000Z&tage=14');
    await dunkel.waitForFunction(() => window.bienenDiagramme?.verlauf, null, { timeout: 10000 });
    const dk = await dunkel.evaluate(() => { const o = window.bienenDiagramme.verlauf.getOption();
      return { titel: o.graphic[0].elements[0].style.fill, gewicht: o.series.find((s) => s.name.startsWith('Gewicht')).color,
               grund: getComputedStyle(document.body).backgroundColor }; });
    pruefe('Dunkles Schema: Feldtitel hell, Gewichtslinie hell (M-07)', dk.titel !== '#1a1f1c' && dk.gewicht !== '#1f4e79' && dk.grund !== 'rgb(244, 245, 242)', JSON.stringify(dk));
    await dunkel.close();

    schritt = 'Cockpit am Handy';
    const handy = await browser.newPage({ timezoneId: 'Europe/Berlin', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await handy.goto(basis + '/');
    await handy.fill('input[type=password]', passwort);
    await handy.click('button[type=submit]');
    await handy.waitForSelector('nav', { timeout: 10000 });
    await handy.goto(basis + '/#/volk/1?bis=2026-10-26T23:00:00.000Z&tage=14');
    await handy.waitForFunction(() => window.bienenDiagramme?.verlauf, null, { timeout: 10000 });
    const lage = await handy.evaluate(() => ({ wahl: document.querySelector('.messwahl').getBoundingClientRect().top,
      diagramm: document.querySelector('.k-messdaten').getBoundingClientRect().top, offen: document.querySelector('.messwahl').open,
      breit: document.documentElement.scrollWidth - window.innerWidth,
      hinweis: [...document.querySelectorAll('.nur-maus, .nur-touch')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.className) }));
    pruefe('Handy: Messwerte-Auswahl zugeklappt über dem Diagramm (M-10)', lage.wahl < lage.diagramm && lage.offen === false && lage.breit <= 0, JSON.stringify(lage));
    pruefe('Handy: Zoom-Hinweis für Touch (M-11)', JSON.stringify(lage.hinweis) === '["nur-touch"]', JSON.stringify(lage.hinweis));
    await handy.click('.messwahl summary');
    pruefe('Handy: Auswahl lässt sich aufklappen', await handy.evaluate(() => document.querySelector('.messwahl').open));
    await handy.close();

    // Analysen & Vergleich: alle Völker des Stands, Nachtmedian, Tagesbilanz, Summen, Hinweise
    schritt = 'Analysen';
    await oeffnen('#/analysen?ansicht=gewicht&bis=2026-10-31T23:59:59Z&tage=30');
    await seite.waitForFunction(() => window.bienenDiagramme?.referenz && window.bienenDiagramme?.summen, null, { timeout: 10000 });
    const an = await seite.evaluate(() => ({ referenz: window.bienenDiagramme.referenz.getOption().series.map((s) => s.name),
                                             bilanz: window.bienenDiagramme.bilanzvergleich.getOption().series.length,
                                             zeilen: document.querySelectorAll('.tagestabelle tbody tr').length,
                                             text: document.querySelector('main').innerText }));
    pruefe('Analysen: Völker des Stands im Vergleich', JSON.stringify(an.referenz) === '["Volk 1 (syn)","Volk 2 (syn)"]' && an.bilanz === 2, JSON.stringify(an.referenz));
    pruefe('Analysen: Tagestabelle', an.zeilen >= 28, String(an.zeilen));
    pruefe('Analysen: Sprung ohne Eingriff und Fehlcodes als Hinweis', an.text.includes('Sprung') && an.text.includes('Fehlercode'), an.text.slice(0, 200));
    const vg = await api('vergleich?volk_ids=1,2&von=2026-10-01T23:59:59Z&bis=2026-10-31T23:59:59Z');
    const letzte = vg.voelker.map((v) => [...v.tagesbilanz].reverse().find((b) => !b.mit_eingriff).bilanz_kg);
    const mittel = letzte.reduce((a, b) => a + b, 0) / letzte.length;
    const kz = await seite.$$eval('.kennzahl', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ')));
    pruefe('Analysen: mittlere letzte Tagesbilanz ohne Eingriff', kz[1].includes(fmt(mittel, 2)), `${kz[1]} / ${mittel}`);
    const summen = await seite.$$eval('.seitenleiste table', (t) => t.find((x) => /ohne eingriff/i.test(x.innerText))
      .innerText.split('\n').slice(1).map((z) => z.split('\t')));
    const v1 = vg.voelker.find((v) => v.name === 'Volk 1 (syn)');
    const z1 = summen.find((z) => z[0].startsWith('Volk 1'));
    pruefe('Analysen: Summen je Volk wie die API', Math.abs(zahlDe(z1[1]) - v1.summe_kg) < 0.006 && Math.abs(zahlDe(z1[2]) - v1.summe_ohne_eingriff_kg) < 0.006,
           `${JSON.stringify(z1)} / ${v1.summe_kg} ${v1.summe_ohne_eingriff_kg}`);
    await seite.click('button:has-text("Volk 2 (syn)")');
    await seite.waitForFunction(() => window.bienenDiagramme?.referenz?.getOption().series.length === 1, null, { timeout: 10000 });
    pruefe('Analysen: Volk abwählen', true);

    // Messwerte frei wählen: Schnellwahl, Häkchen, Überlagern, Spuren, zweiter Stand; Auswahl steht in der Adresse
    schritt = 'Auswerten';
    await oeffnen('#/analysen');
    await seite.waitForSelector('.leerer-zeitraum button', { timeout: 10000 });
    await seite.click('.leerer-zeitraum button');
    const diagramm = () => seite.evaluate(() => { const o = window.bienenDiagramme?.auswertung?.getOption(); return o && {
      namen: o.series.filter((s) => !/^(marken|karte)/.test(s.id)).map((s) => s.name), achsen: o.yAxis.filter((y) => y.show !== false).map((y) => y.name), felder: o.grid.length }; });
    const warte = async (f, name) => { for (let i = 0; i < 50; i++) { const d = await diagramm(); if (d && f(d)) { pruefe(name, true); return d; } await seite.waitForTimeout(200); }
      pruefe(name, false, JSON.stringify(await diagramm())); return null; };
    await warte((d) => JSON.stringify(d.namen) === '["Volk 1 (syn) · Gewicht","Volk 2 (syn) · Gewicht"]', 'Auswerten: Sprung zum letzten Messwert, Vorgabe Gewicht des ersten Stands');
    await seite.click('.schnellwahl button:has-text("Gewicht und Regen")');
    await warte((d) => d.namen.includes('Regenmenge') && JSON.stringify(d.achsen) === '["kg","mm"]', 'Auswerten: Gewicht und Regen überlagert mit zwei Achsen');
    await seite.click('.messwahl label:has-text("Temperatur Brutnest") input');
    await warte((d) => d.namen.includes('Volk 2 (syn) · Temperatur Brutnest') && d.felder >= 3, 'Auswerten: dritte Einheit als Spuren');
    // Spuren und Kartenzeilen müssen dieselbe Zeit an derselben Stelle zeigen (ECharts weitet Felder mit Balken sonst)
    const px = await seite.evaluate(() => { const c = window.bienenDiagramme.auswertung, t = Date.parse('2026-10-22T09:00:00Z');
      return c.getOption().xAxis.map((_, i) => Math.round(c.convertToPixel({ xAxisIndex: i }, t) * 10) / 10); });
    pruefe('Auswerten: Zeitachsen aller Spuren deckungsgleich', new Set(px).size === 1, JSON.stringify(px));
    await seite.click('.segmente button:has-text("Überlagert")');
    await warte((d) => JSON.stringify(d.achsen) === '["kg","mm","°C"]', 'Auswerten: drei Einheiten auf Wunsch überlagert');
    await seite.click('.volkknopf:has-text("Volk 4 (syn)")');
    await warte((d) => d.namen.includes('Volk 4 (syn) · Gewicht'), 'Auswerten: Volk eines zweiten Stands dazu');
    pruefe('Auswerten: Fehlercodes genannt', (await seite.innerText('main')).includes('2 Temperaturwerte mit Sensor-Fehlercode'));
    const adresse = await seite.evaluate(() => location.hash);
    await seite.reload();
    await warte((d) => d.namen.length === 7 && d.achsen.length === 3, 'Auswerten: Auswahl aus der Adresse wiederhergestellt');
    pruefe('Auswerten: Adresse enthält Völker und Messwerte', /voelker=1%2C2%2C4/.test(adresse) && /werte=.*brutnest/.test(adresse), adresse);
    const soll = await api('auswertung?volk_ids=4&reihen=volk.gewicht.waage&von=2026-10-02T00:00:00Z&bis=2026-11-01T00:00:00Z');
    const zeile = (await seite.$$eval('.wertetabelle tbody tr', (z) => z.map((x) => x.innerText.split('\t')))).find((z) => z[0].startsWith('Volk 4 (syn) · Gewicht'));
    pruefe('Auswerten: Tabelle wie die API', zahlDe(zeile[1]) === Number(soll.reihen[0].min.toFixed(2)) && zahlDe(zeile[3]) === Number(soll.reihen[0].max.toFixed(2)), JSON.stringify(zeile));
    await seite.click('.reiter a:has-text("Gewichtsvergleich")');
    await seite.waitForFunction(() => window.bienenDiagramme?.referenz?.getOption().series.length === 3, null, { timeout: 10000 });
    pruefe('Auswerten: Völker bleiben beim Wechsel zum Gewichtsvergleich', true);

    // Ohne Angabe in der Adresse: 14 Tage bis jetzt (Vorgabe des Cockpits); Analysen: 30 Tage
    await oeffnen(`#/volk/${volk}`);
    pruefe('Zeitraum: Vorgabe 14 Tage im Cockpit', (await seite.innerText('.zeitraum button.aktiv')) === '14 Tage');
    await oeffnen('#/analysen');
    pruefe('Zeitraum: Vorgabe 30 Tage in Analysen', (await seite.innerText('.zeitraum button.aktiv')) === '30 Tage');

    schritt = 'Maßnahme-Band bearbeiten';
    const ev = await api(`voelker/${volk}/ereignisse?von=2026-09-01T00:00:00Z&bis=2026-11-01T00:00:00Z`);
    const beh = ev.massnahmen.find((m) => m.art === 'behandlung');
    await oeffnen(`#/stockkarte?art=massnahme&id=${beh.id}`);
    pruefe('Bearbeiten: Ende eines Bands bleibt erhalten', await seite.inputValue('input[aria-label="Ende"]') === '2026-10-11T10:00',
           await seite.inputValue('input[aria-label="Ende"]'));
    // Fehlerpfade: 409 vom Server und Netzfehler erscheinen als deutsche Meldung, die Eingabe bleibt
    await seite.fill('textarea[aria-label="Notiz"]', 'Test 409');
    await seite.route('**/api/stockkarte/massnahmen/*', (r) => r.fulfill({ status: 409, json: { detail: 'Ende vor Beginn' } }));
    await seite.click('button.haupt');
    await seite.waitForSelector('.fehler', { timeout: 10000 });
    pruefe('Fehlerpfad 409: Meldung des Servers, Eingabe bleibt', (await seite.innerText('.fehler')).includes('Ende vor Beginn')
           && await seite.inputValue('textarea[aria-label="Notiz"]') === 'Test 409');
    await seite.unrouteAll();
    await seite.route('**/api/stockkarte/massnahmen/*', (r) => r.abort('connectionrefused'));
    await seite.click('button.haupt');
    await seite.waitForFunction(() => document.querySelector('.fehler')?.innerText.includes('nicht erreichbar'), null, { timeout: 10000 });
    pruefe('Fehlerpfad Netz: „Server nicht erreichbar“ statt „Failed to fetch“', true);
    await seite.unrouteAll();

    schritt = 'Umwelt';
    await oeffnen(`#/stand/${stand}/umwelt?bis=2026-10-31T23:59:59Z&tage=7`);
    await seite.waitForFunction(() => window.bienenDiagramme?.umwelt_wind && window.bienenDiagramme?.umwelt_windrose, null, { timeout: 10000 });
    const w = await seite.evaluate(() => window.bienenDiagramme.umwelt_wind.getOption().series.map((s) => s.name));
    const rose = await seite.evaluate(() => { const o = window.bienenDiagramme.umwelt_windrose.getOption();
      return { polar: o.series.every((x) => x.coordinateSystem === 'polar' && x.type === 'bar'), sektoren: o.angleAxis[0].data.length }; });
    pruefe('Umwelt: Windrichtung als Windrose (16 Sektoren), nicht als Pfeile im Liniendiagramm',
           rose.polar && rose.sektoren === 16 && !w.some((n) => n.startsWith('Windrichtung')), JSON.stringify([w, rose]));
    pruefe('Umwelt: Regen als Balken', await seite.evaluate(() => window.bienenDiagramme.umwelt_regen.getOption().series.some((s) => s.type === 'bar')));

    await oeffnen('#/datenquellen');
    const d = await seite.innerText('main');
    pruefe('Datenquellen: unbenanntes Feld und Gerät ohne Ziel', d.includes('FeuchteIn') && d.includes('beelogger-99'));
  }
  pruefe('keine JavaScript-Fehler', jsFehler.length === 0, JSON.stringify(jsFehler.slice(0, 5)));
} catch (e) {
  const text = await seite.innerText('main').catch(() => '');
  pruefe('Ablauf ohne Abbruch', false, `Schritt „${schritt}“: ${String(e).split('\n')[0]} | Seite: ${text.replace(/\s+/g, ' ').slice(0, 300)} | JS: ${JSON.stringify(jsFehler.slice(0, 3))}`);
  console.log((await seite.innerText('body').catch(() => '')).slice(0, 1500));
} finally {
  await browser.close();
}
console.log(`${anz - fehler} von ${anz} bestanden`);
process.exit(fehler ? 1 : 0);
