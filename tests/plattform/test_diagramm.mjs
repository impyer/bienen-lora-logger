// SPDX-License-Identifier: GPL-3.0-or-later
// Tests der Diagrammlogik der Oberfläche (server/plattform/web/diagramm.js), ohne Browser.
// Aufruf: node tests/plattform/test_diagramm.mjs
import assert from 'node:assert/strict';
import { achsenText, bilanzOptionen, bisTag, datenBeginn, ereignisMarken, farbenAnpassen, ortstag, regenMengen, tagesEnde, verlaufOptionen, windrose, windroseOptionen, zeitraum } from '../../server/plattform/web/diagramm.js';
import { bilanzVergleichOptionen, ereignisListe, milbenTage, referenzOptionen, stapelOptionen, summenOptionen } from '../../server/plattform/web/stapel.js';
import { achsenListe, auswahlGruppen, auswertungOptionen, balkenHoehe, darstellung, groessenName, punkteVon, reihenStil, schnellwahlSchluessel, tooltipText, volkFarben, wertetabelle } from '../../server/plattform/web/auswertung.js';
import { aufbauText, beutenbild, einfuegen, istUmbau, verschieben, zargenFarbe } from '../../server/plattform/web/beute.js';
import * as cl from '../../server/plattform/web/checkliste.js';
import { chronik, cockpitKennzahlen, handlungsGruppen, kontrollEintraege, kontrollStatus, milbenStatus, schonGezaehlt, strengster, istZeitpunkt, letzteBilanzMittel, vergleichHinweise, veraltet, vorzeichen } from '../../server/plattform/web/kennzahlen.js';

let anz = 0, fehler = 0;
function test(name, fn) {
  anz++;
  try { fn(); console.log('bestanden  ' + name); } catch (e) { fehler++; console.log('FEHLER     ' + name + ': ' + e.message); }
}

const katalog = [
  { code: 'gewicht', name: 'Gewicht', einheit: 'kg', achse: 'gewicht', darstellung: 'linie', farbe: '#8a5a00' },
  { code: 'temperatur', name: 'Temperatur', einheit: '°C', achse: 'temperatur', darstellung: 'linie' },
  { code: 'windrichtung', name: 'Windrichtung', einheit: '°', achse: 'richtung', darstellung: 'pfeile' },
  { code: 'regen_summe', name: 'Niederschlag', einheit: 'mm', achse: 'regen', darstellung: 'balken' },
];
const antwort = {
  von: '2026-10-24T22:00:00+00:00', bis: '2026-10-25T04:00:00+00:00', raster_s: 60,
  reihen: [
    { messgroesse: 'gewicht', messstelle_id: 1, zone: 'waage', punkte: [['2026-10-24T23:30:00+00:00', 30], ['2026-10-25T00:30:00+00:00', null], ['2026-10-25T02:30:00+00:00', 29.5]] },
    { messgroesse: 'temperatur', messstelle_id: 2, zone: 'brutnest', punkte: [['2026-10-24T23:30:00+00:00', 33]] },
    { messgroesse: 'temperatur', messstelle_id: 3, zone: 'aussen', punkte: [['2026-10-24T23:30:00+00:00', 5]] },
  ],
};

test('je Katalog-Achse eine y-Achse, Reihen derselben Größe teilen sie', () => {
  const o = verlaufOptionen(antwort, katalog);
  assert.equal(o.yAxis.length, 2);
  assert.deepEqual(o.series.map((s) => s.yAxisIndex), [0, 1, 1]);
  assert.deepEqual(o.series.map((s) => s.name), ['Gewicht – Waage', 'Temperatur – Brutnest', 'Temperatur – außen']);
});

test('Lücken werden nicht verbunden, null bleibt null (keine 0)', () => {
  const s = verlaufOptionen(antwort, katalog).series[0];
  assert.equal(s.connectNulls, false);
  assert.equal(s.data[1][1], null);
});

test('relatives Gewicht: Abstand zum ersten Wert, Temperatur unverändert', () => {
  const o = verlaufOptionen(antwort, katalog, { relativ: true });
  assert.deepEqual(o.series[0].data.map((p) => p[1]), [0, null, -0.5]);
  assert.equal(o.series[1].data[0][1], 33);
  assert.equal(o.yAxis[0].name, 'Δ kg');
});

test('Auswahl blendet Reihen aus', () => {
  const o = verlaufOptionen(antwort, katalog, { sichtbar: new Set(['gewicht|1']) });
  assert.equal(o.series.length, 1);
  assert.equal(o.yAxis.length, 1);
});

test('Winterzeit: Achse beschriftet 02:30 zweimal (MESZ und MEZ)', () => {
  assert.equal(achsenText(Date.parse('2026-10-25T00:30:00Z')), '02:30');
  assert.equal(achsenText(Date.parse('2026-10-25T01:30:00Z')), '02:30');
  assert.match(achsenText(Date.parse('2026-10-24T22:00:00Z')), /25\.10\./);
});

test('Ortstag: Mitternacht in MESZ und am Umstellungstag (25 h)', () => {
  const [a, b] = ortstag('2026-10-07T10:00:00Z');
  assert.equal(a.toISOString(), '2026-10-06T22:00:00.000Z');
  assert.equal(b.toISOString(), '2026-10-07T22:00:00.000Z');
  const [c, d] = ortstag('2026-10-25T12:00:00Z');
  assert.equal(c.toISOString(), '2026-10-24T22:00:00.000Z');
  assert.equal(d.toISOString(), '2026-10-25T23:00:00.000Z');
});

test('Ereignisse: Behandlung als Band, Tarieren als Linie, Durchsicht nur_datum als Tagesband (K-03/K-04)', () => {
  const m = ereignisMarken({
    massnahmen: [{ art: 'behandlung', von: '2026-10-01T08:00:00Z', bis: '2026-10-11T08:00:00Z', zeitgenauigkeit: 'exakt' },
                 { art: 'tarieren', von: '2026-10-22T08:59:00Z', bis: '2026-10-22T09:01:00Z', zeitgenauigkeit: 'exakt' }],
    durchsichten: [{ zeit: '2026-10-07T10:00:00Z', zeitgenauigkeit: 'nur_datum' }, { zeit: '2026-10-02T12:30:00Z', zeitgenauigkeit: 'exakt' }],
  });
  assert.equal(m.flaechen.length, 2);
  assert.equal(m.flaechen[0][0].name, 'Behandlung');
  assert.equal(m.flaechen[0][1].xAxis, Date.parse('2026-10-11T08:00:00Z'));
  assert.match(m.flaechen[1][0].name, /Uhrzeit übernommen/);
  assert.equal(m.flaechen[1][0].xAxis, Date.parse('2026-10-06T22:00:00Z'));
  assert.deepEqual(m.linien.map((l) => l.name), ['Tarieren', 'Durchsicht']);
  assert.equal(m.linien[0].xAxis, Date.parse('2026-10-22T09:00:00Z'));
});

test('Pfeile für Windrichtung, Balken für Regen, Richtungsachse 0–360°', () => {
  const o = verlaufOptionen({ von: antwort.von, bis: antwort.bis, reihen: [
    { messgroesse: 'windrichtung', messstelle_id: 9, zone: 'luft_stand', punkte: [['2026-10-25T00:00:00Z', 350]] },
    { messgroesse: 'regen_summe', messstelle_id: 9, zone: 'luft_stand', punkte: [['2026-10-25T00:00:00Z', 1.2]] }] }, katalog);
  assert.equal(o.series[0].symbol, 'arrow');
  assert.equal(o.series[0].symbolRotate([0, 350]), -170);
  assert.equal(o.yAxis[0].max, 360);
  assert.equal(o.series[1].type, 'bar');
});

test('Tagesbilanz: Eingriffstage grau, sonst grün/rot', () => {
  const o = bilanzOptionen([{ tag: '2026-10-22', bilanz_kg: 0.1, mit_eingriff: false }, { tag: '2026-10-23', bilanz_kg: -30, mit_eingriff: true },
                            { tag: '2026-10-24', bilanz_kg: -0.2, mit_eingriff: false }, { tag: '2026-10-25', bilanz_kg: null, mit_eingriff: false }]);
  assert.deepEqual(o.series[0].data.map((d) => d.itemStyle.color), ['#2e7d32', '#b3b3b3', '#c62828']);
  assert.match(o.tooltip.formatter({ value: ['2026-10-23', -30], data: { eingriff: true } }), /nicht biologisch deuten/);
  // Achse nach den Tagen ohne Eingriff (±0,5 kg Mindestbereich), Eingriff abgeschnitten mit Wert (M-09)
  assert.deepEqual([o.yAxis.min, o.yAxis.max], [-0.6, 0.6]);
  assert.equal(o.series[0].data[1].label.formatter(), '-30,0');
  assert.equal(o.series[0].data[0].label, undefined);
  assert.equal(o.series[0].clip, true);
  const gross = bilanzOptionen([{ tag: '2026-10-22', bilanz_kg: 2.4, mit_eingriff: false }]);
  assert.deepEqual([gross.yAxis.min, gross.yAxis.max], [-2.9, 2.9]);
  assert.equal(bilanzOptionen([{ tag: '2026-10-23', bilanz_kg: -30, mit_eingriff: true }]).yAxis.min, undefined);
});

test('leere Antwort ergibt ein gültiges, leeres Diagramm', () => {
  const o = verlaufOptionen({ von: antwort.von, bis: antwort.bis, reihen: [] }, []);
  assert.equal(o.series.length, 0);
  assert.equal(o.yAxis.length, 1);
});

const ereignisse = {
  massnahmen: [{ id: 1, art: 'behandlung', von: '2026-10-20T08:00:00Z', bis: '2026-10-26T08:00:00Z', zeitgenauigkeit: 'exakt' }],
  durchsichten: [{ id: 2, zeit: '2026-10-25T10:00:00Z', zeitgenauigkeit: 'nur_datum' }],
  varroa: [{ id: 3, von: '2026-10-21T10:00:00Z', bis: '2026-10-24T10:00:00Z', milben: 30, milben_pro_tag: 10 }, { id: 4, von: '2026-10-25T00:00:00Z', bis: '2026-10-25T00:20:00Z', milben: 3, milben_pro_tag: null }],
};

test('Gestapelt: ein Feld je Achse, Milbenfall-Feld, Ereignisleiste; gemeinsame Zeitachse', () => {
  const o = stapelOptionen(antwort, katalog, { ereignisse });
  assert.equal(o.grid.length, 4);                                    // Gewicht, Temperatur, Milbenfall, Leiste
  assert.deepEqual(o.series.map((s) => s.xAxisIndex), [0, 1, 1, 2, 3]);
  assert.equal(new Set(o.xAxis.map((x) => `${x.min}-${x.max}`)).size, 1);
  assert.deepEqual(o.dataZoom[0].xAxisIndex, [0, 1, 2, 3]);
  assert.equal(o.series.find((s) => s.name === 'Milbenfall').type, 'bar');
  assert.ok(o.grid[1].top > o.grid[0].top + o.grid[0].height, 'Felder überlappen');
  assert.ok(o.hoehe > o.grid[2].top + o.grid[2].height);
});

test('Gestapelt: Temperatur nach Messstelle gefärbt, Gewicht im Entwurfsblau, Lücken nicht verbunden', () => {
  const o = stapelOptionen(antwort, katalog);
  assert.deepEqual(o.series.map((s) => s.color), ['#1f4e79', '#c2410c', '#8a918c']);
  assert.equal(o.series[0].connectNulls, false);
  assert.equal(o.series[0].data[1][1], null);
});

test('Gestapelt: Vorher/Nachher-Fenster als zusätzliche Bänder in jedem Feld', () => {
  const fenster = { vorher: { von: '2026-10-24T22:00:00Z', bis: '2026-10-25T00:00:00Z' }, nachher: { von: '2026-10-25T02:00:00Z', bis: '2026-10-25T04:00:00Z' } };
  const ohne = stapelOptionen(antwort, katalog, { ereignisse });
  const mit = stapelOptionen(antwort, katalog, { ereignisse, fenster });
  assert.equal(mit.series[0].markArea.data.length, ohne.series[0].markArea.data.length + 2);
  assert.equal(mit.series[1].markArea.data.length, ohne.series[1].markArea.data.length + 2);
});

test('Milbenfall: ein Balken je Ortstag der Liegedauer, Puderzucker ohne pro Tag weggelassen', () => {
  const t = milbenTage(ereignisse.varroa).map((p) => new Date(p[0]).toISOString().slice(0, 10));
  assert.deepEqual(t, ['2026-10-21', '2026-10-22', '2026-10-23']);
  assert.ok(milbenTage(ereignisse.varroa).every((p) => p[1] === 10));
});

test('Ereignisleiste: Buchstaben B/D/V, „nur Datum“ markiert; Behandlung vor dem Zeitraum steht am linken Rand', () => {
  const l = ereignisListe(ereignisse);
  assert.deepEqual(l.map((e) => e.buchstabe), ['B', 'V', 'V', 'D']);
  assert.equal(l.find((e) => e.buchstabe === 'D').nurDatum, true);
  const o = stapelOptionen(antwort, katalog, { ereignisse });
  const leiste = o.series.find((s) => s.name === 'Stockkarte');
  const b = leiste.data.find((d) => d.label.formatter === 'B');
  assert.equal(b.value[0], Date.parse(antwort.von));
});

const voelker = [
  { id: 1, name: 'A', tagesreferenz: [{ tag: '2026-10-01', referenz_kg: 30 }, { tag: '2026-10-02', referenz_kg: 31 }, { tag: '2026-10-03', referenz_kg: 20 }],
    tagesbilanz: [{ tag: '2026-10-02', bilanz_kg: 1, mit_eingriff: false }, { tag: '2026-10-03', bilanz_kg: -11, mit_eingriff: true }] },
  { id: 2, name: 'B', tagesreferenz: [{ tag: '2026-10-02', referenz_kg: 40 }], tagesbilanz: [] },
];

test('Vergleich: Nachtmedian relativ zum ersten Tag, Summen ohne Eingriffstage, Eingriff grau', () => {
  assert.deepEqual(referenzOptionen(voelker).series[0].data.map((p) => p[1]), [0, 1, -10]);
  assert.deepEqual(referenzOptionen(voelker, { relativ: false }).series[0].data.map((p) => p[1]), [30, 31, 20]);
  assert.deepEqual(summenOptionen(voelker).series[0].data.map((p) => p[1]), [1, 1]);
  assert.deepEqual(summenOptionen(voelker, { ohneEingriff: false }).series[0].data.map((p) => p[1]), [1, -10]);
  const b = bilanzVergleichOptionen(voelker);
  assert.deepEqual(b.xAxis.data, ['2026-10-02', '2026-10-03']);
  assert.equal(b.series[0].data[1].itemStyle.color, '#b3b3b3');
  assert.deepEqual([b.yAxis.min, b.yAxis.max], [-1.2, 1.2]);              // nach dem Tag ohne Eingriff (+1 kg)
  assert.equal(b.series[0].data[1].label.formatter(), '-11,0');
  assert.equal(b.series[1].data[0], null);
});

test('Tooltips maskieren Notizen und Namen (kein HTML aus Eingaben)', () => {
  const o = stapelOptionen(antwort, katalog, { ereignisse: { durchsichten: [{ id: 9, zeit: '2026-10-25T00:00:00Z', zeitgenauigkeit: 'exakt', notiz: '<img src=x onerror=alert(1)>' }] } });
  const leiste = o.series.find((s) => s.name === 'Stockkarte');
  const html = leiste.tooltip.formatter({ name: leiste.data[0].name, value: leiste.data[0].value, data: leiste.data[0] });
  assert.ok(!html.includes('<img') && html.includes('&lt;img'), html);
  const b = bilanzVergleichOptionen([{ id: 1, name: '<b>Volk</b>', tagesreferenz: [], tagesbilanz: [{ tag: '2026-10-02', bilanz_kg: 1, mit_eingriff: false }] }]);
  const t = b.tooltip.formatter([{ axisValue: '2026-10-02', marker: '', seriesName: '<b>Volk</b>', value: 1, data: {} }]);
  assert.ok(!t.includes('<b>') && t.includes('&lt;b&gt;'), t);
});

test('Zeitraum „bis“ endet um Mitternacht Ortszeit (PLT26-14), Sommer- und Winterzeit, Umstellungstag', () => {
  assert.equal(tagesEnde('2026-10-31'), '2026-10-31T23:00:00.000Z');        // MEZ
  assert.equal(tagesEnde('2026-07-14'), '2026-07-14T22:00:00.000Z');        // MESZ
  assert.equal(tagesEnde('2026-10-24'), '2026-10-24T22:00:00.000Z');        // 25.10. beginnt noch in MESZ
  assert.equal(tagesEnde('2026-10-25'), '2026-10-25T23:00:00.000Z');        // Umstellungstag hat 25 h
  assert.equal(tagesEnde(''), '');
  assert.equal(bisTag('2026-10-31T23:00:00.000Z'), '2026-10-31');
  assert.equal(bisTag('2026-07-14T22:00:00.000Z'), '2026-07-14');
  assert.equal(bisTag('2026-10-31T23:59:59Z'), '2026-11-01');                // alte Adressen bleiben lesbar
  const z = zeitraum({ tage: '7', bis: '2026-10-31T23:00:00.000Z' });
  assert.deepEqual([z.tage, z.von, z.bisIso], [7, '2026-10-24T23:00:00.000Z', '2026-10-31T23:00:00.000Z']);
  assert.equal(zeitraum({}, 30, Date.parse('2026-10-22T10:00:00Z')).von, '2026-09-22T10:00:00.000Z');
});

test('Milbenfall: Windel bis genau Mitternacht Ortszeit endet mit dem Vortag (kein leerer Folgetag)', () => {
  const t = milbenTage([{ von: '2026-10-11T22:00:00Z', bis: '2026-10-13T22:00:00Z', milben_pro_tag: 4 }])   // 12.10. 00:00 – 14.10. 00:00 MESZ
    .map((p) => new Date(p[0]).toISOString().slice(0, 10));
  assert.deepEqual(t, ['2026-10-12', '2026-10-13']);
});

test('Gestapelt: relatives Gewicht ab dem ersten Wert, auch wenn die Reihe mit einer Lücke beginnt', () => {
  const a = structuredClone(antwort);
  a.reihen[0].punkte = [['2026-10-25T00:00:00Z', null], ['2026-10-25T00:30:00Z', 31.5], ['2026-10-25T01:00:00Z', 31.0]];
  const o = stapelOptionen(a, katalog, { relativ: true });
  assert.deepEqual(o.series[0].data.map((p) => p[1]), [null, 0, -0.5]);
});

test('Gestapelt: Milbenfall-Achse ab 0, Messachsen skaliert; Zoom nur mit Strg; Zeitbeschriftung nur im untersten Feld', () => {
  const o = stapelOptionen(antwort, katalog, { ereignisse });
  const felder = o.grid.length - 1;                                    // letztes Raster ist die Ereignisleiste
  assert.equal(o.yAxis[felder - 1].scale, false);                      // Milbenfall (unterstes Feld)
  assert.ok(o.yAxis.slice(0, felder - 1).every((y) => y.scale === true));
  assert.equal(o.dataZoom[0].zoomOnMouseWheel, 'ctrl');
  assert.deepEqual(o.xAxis.slice(0, felder).map((x) => x.axisLabel.show), [false, false, true]);
});

const ereig = {
  durchsichten: [{ id: 5, zeit: '2026-10-02T10:30:00Z', zeitgenauigkeit: 'exakt', notiz: 'ruhig',
                   werte: [{ name: 'Königin gesehen', eingabetyp: 'janein', wert: true }, { name: 'Brutwaben', eingabetyp: 'ganzzahl', wert: 6, einheit: 'Waben' }] },
                 { id: 6, zeit: '2026-10-07T10:00:00Z', zeitgenauigkeit: 'nur_datum', werte: [] }],
  massnahmen: [{ id: 7, art: 'behandlung', von: '2026-10-01T08:00:00Z', bis: '2026-10-11T08:00:00Z', mittel: 'AS 60 %', menge: null },
               { id: 8, art: 'fuetterung', von: '2026-10-03T15:00:00Z', bis: '2026-10-03T15:01:00Z', menge: 5, einheit: 'kg' }],
  varroa: [{ id: 9, methode: 'windel', von: '2026-10-12T10:00:00Z', bis: '2026-10-15T10:00:00Z', milben: 45, milben_pro_tag: 15 },
           { id: 10, methode: 'puderzucker', von: '2026-10-16T10:00:00Z', bis: '2026-10-16T10:20:00Z', milben: 3, milben_pro_tag: null }],
};

test('Cockpit-Kennzahlen: jüngster Wert (Lücke am Ende übersprungen), Brutnest statt außen, letzte Tagesbilanz, jüngste Einträge', () => {
  const reihen = [{ messgroesse: 'temperatur', zone: 'aussen', punkte: [['2026-10-25T00:00:00Z', 8]] },
                  { messgroesse: 'temperatur', zone: 'brutnest', punkte: [['2026-10-25T00:00:00Z', 34.5], ['2026-10-25T00:30:00Z', 34.9]] },
                  { messgroesse: 'gewicht', zone: 'waage', punkte: [['2026-10-25T00:00:00Z', 31], ['2026-10-25T00:30:00Z', 30.5], ['2026-10-25T01:00:00Z', null]] }];
  const bilanz = [{ tag: '2026-10-23', bilanz_kg: -0.1 }, { tag: '2026-10-24', bilanz_kg: 0.2 }];
  const k = cockpitKennzahlen(reihen, bilanz, ereig);
  assert.deepEqual([k.gewicht[1], k.brut[1], k.bilanz.tag, k.varroa.id, k.durchsicht.id], [30.5, 34.9, '2026-10-24', 10, 6]);
  assert.deepEqual(cockpitKennzahlen([], [], null), { gewicht: null, brut: null, bilanz: null, varroa: null, durchsicht: null });
});

test('Chronik: neueste zuerst, Texte und Zeiten in Ortszeit, Band mit Ende, Zeitpunkt ohne Ende', () => {
  const c = chronik(ereig);
  assert.deepEqual(c.map((e) => e.schluessel), ['v10', 'v9', 'd6', 'm8', 'd5', 'm7']);
  const d5 = c.find((e) => e.schluessel === 'd5');
  assert.equal(d5.text, 'Königin gesehen: ja · Brutwaben 6 Waben · ruhig');
  assert.equal(d5.zeit, '02.10., 12:30');
  assert.equal(c.find((e) => e.schluessel === 'd6').zeit, '07.10.');                        // nur Datum
  assert.equal(c.find((e) => e.schluessel === 'm7').zeit, '01.10., 10:00 – 11.10., 10:00');
  assert.equal(c.find((e) => e.schluessel === 'm8').zeit, '03.10., 17:00');
  assert.equal(c.find((e) => e.schluessel === 'm8').text, '5,0 kg');
  assert.equal(c.find((e) => e.schluessel === 'v9').text, '45 Milben, 15,0 pro Tag');
  assert.equal(c.find((e) => e.schluessel === 'v10').text, '3 Milben');
});

const vergleichVoelker = [
  { name: 'A', spruenge: ['2026-10-16'], fehlcodes: 0, tagesbilanz: [{ tag: '2026-10-16', bilanz_kg: 5.96, mit_eingriff: false }, { tag: '2026-10-30', bilanz_kg: -0.04, mit_eingriff: false }, { tag: '2026-10-31', bilanz_kg: -30, mit_eingriff: true }] },
  { name: 'B', spruenge: ['2026-10-28'], fehlcodes: 2, tagesbilanz: [{ tag: '2026-10-28', bilanz_kg: -3.02, mit_eingriff: false }, { tag: '2026-10-31', bilanz_kg: -0.06, mit_eingriff: false }] },
];

test('Völkervergleich: Mittel der letzten Tagesbilanz ohne Eingriff; Hinweise mit Vorzeichen und Datum', () => {
  assert.ok(Math.abs(letzteBilanzMittel(vergleichVoelker) - -0.05) < 1e-9);
  assert.equal(letzteBilanzMittel([{ tagesbilanz: [{ bilanz_kg: 1, mit_eingriff: true }] }]), null);
  assert.deepEqual(vergleichHinweise(vergleichVoelker), [
    'A: Sprung +5,96 kg am 16.10. ohne erfassten Eingriff – Maßnahme nachtragen oder Messung prüfen',
    'B: Sprung -3,02 kg am 28.10. ohne erfassten Eingriff – Maßnahme nachtragen oder Messung prüfen',
    'B: 2 Temperaturwert(e) mit Sensor-Fehlercode (−127 / 85 °C) – Sensor prüfen (PLT26-11)']);
  assert.deepEqual([vorzeichen(0.004), vorzeichen(-0.004), vorzeichen(1.234)], ['±0,00', '±0,00', '+1,23']);
});

// ---------------------------------------------------------------- freie Messwertauswahl (auswertung.js)
const VZ = { gewicht: { code: 'gewicht', name: 'Gewicht', einheit: 'kg', achse: 'gewicht', darstellung: 'linie' },
             temperatur: { code: 'temperatur', name: 'Temperatur', einheit: '°C', achse: 'temperatur', darstellung: 'linie' },
             feuchte: { code: 'feuchte', name: 'Relative Feuchte', einheit: '%', achse: 'feuchte', darstellung: 'linie' },
             regen: { code: 'regen', name: 'Regenmenge', einheit: 'mm', achse: 'regenmenge', darstellung: 'balken' } };
const wahlReihe = (schluessel, bezug_id, mehr = {}) => { const [bezug, messgroesse, zone] = schluessel.split('.');
  return { schluessel, bezug: bezug === 'rechnung' ? 'stand' : bezug, bezug_id, messgroesse, zone: zone || null, tiefe_cm: null, messstelle_id: 1, raster_s: 3600, werte: 2,
           name: (bezug === 'volk' ? 'Volk ' : 'Stand ') + bezug_id, punkte: [['2026-10-10T00:00:00Z', 30], ['2026-10-10T01:00:00Z', 31.5]], ...mehr }; };
const wahlAntwort = (voelker, reihen) => ({ von: '2026-10-01T00:00:00Z', bis: '2026-10-31T00:00:00Z', raster_s: 3600, voelker: voelker.map((id) => ({ id, name: 'Volk ' + id, stand_ids: [1] })), reihen });

test('Auswertung: Namen mit Ort und Tiefe, Auswahl nur für gewählte Völker und deren Stände', () => {
  assert.equal(groessenName({ messgroesse: 'temperatur', zone: 'boden', tiefe_cm: '5' }, VZ), 'Temperatur Boden 5 cm');
  assert.equal(groessenName({ messgroesse: 'gewicht', zone: 'waage', tiefe_cm: null }, VZ), 'Gewicht');
  const g = [{ schluessel: 'volk.temperatur.brutnest', bezug: 'volk', messgroesse: 'temperatur', zone: 'brutnest', ids: [1] },
             { schluessel: 'volk.gewicht.waage', bezug: 'volk', messgroesse: 'gewicht', zone: 'waage', ids: [1, 2] },
             { schluessel: 'stand.temperatur.luft_stand', bezug: 'stand', messgroesse: 'temperatur', zone: 'luft_stand', ids: [7] },
             { schluessel: 'rechnung.regen', bezug: 'stand', messgroesse: 'regen', zone: null, ids: [1], berechnet: true }];
  const a = auswahlGruppen(g, [{ id: 1, stand_ids: [1] }], VZ);
  assert.deepEqual(Object.fromEntries(Object.entries(a).map(([t, l]) => [t, l.map((x) => x.name)])), { 'Am Volk': ['Gewicht', 'Temperatur Brutnest'], Berechnet: ['Regenmenge'] });
  assert.deepEqual(Object.keys(auswahlGruppen(g, [{ id: 2, stand_ids: [7] }], VZ)), ['Am Volk', 'Umwelt am Stand']);
  assert.deepEqual(schnellwahlSchluessel(['volk.gewicht.*', 'rechnung.regen'], g), ['volk.gewicht.waage', 'rechnung.regen']);
});

test('Auswertung: Farbe gehört zum Volk und bleibt beim Ab- und Zuwählen; neuntes Volk bekommt einen freien Platz', () => {
  const alle = Array.from({ length: 9 }, (_, i) => ({ id: i + 1 }));
  const beide = volkFarben(alle, [1, 2, 3]), ohne = volkFarben(alle, [2, 3]);
  assert.equal(ohne[2], beide[2]);
  assert.equal(ohne[3], beide[3]);
  const f = volkFarben(alle, [1, 9]);
  assert.notEqual(f[1], f[9]);
  assert.equal(new Set(Object.values(volkFarben(alle, [2, 3, 4, 5, 6, 7, 8, 9]))).size, 8);
  const s = reihenStil(wahlAntwort([1, 2], [wahlReihe('volk.temperatur.brutnest', 1), wahlReihe('volk.temperatur.aussen', 1), wahlReihe('volk.temperatur.brutnest', 2), wahlReihe('stand.temperatur.luft_stand', 1)]), VZ, beide);
  assert.deepEqual(s.map((r) => r.farbe), [beide[1], beide[1], beide[2], '#5b635e']);
  assert.deepEqual(s.map((r) => r.strich), ['solid', 'dashed', 'solid', 'solid']);
  assert.deepEqual([s[0].titel, s[3].titel], ['Volk 1 · Temperatur Brutnest', 'Temperatur Luft am Stand']);
  const ein = reihenStil(wahlAntwort([1], [wahlReihe('volk.gewicht.waage', 1), wahlReihe('volk.temperatur.brutnest', 1)]), VZ, {});
  assert.equal(ein[0].titel, 'Gewicht');
  assert.notEqual(ein[0].farbe, ein[1].farbe);
});

test('Auswertung: überlagert je Einheit eine Achse, höchstens drei; Spuren untereinander mit gleicher Zeitachse', () => {
  assert.deepEqual([darstellung('', 1), darstellung('', 2), darstellung('', 3), darstellung('ueberlagert', 3), darstellung('ueberlagert', 4), darstellung('spuren', 1), darstellung('x', 1)],
                   ['ueberlagert', 'ueberlagert', 'spuren', 'ueberlagert', 'spuren', 'spuren', 'ueberlagert']);
  const a = wahlAntwort([1], [wahlReihe('volk.gewicht.waage', 1), wahlReihe('volk.temperatur.brutnest', 1), wahlReihe('rechnung.regen', 1), wahlReihe('stand.temperatur.luft_stand', 1)]);
  assert.deepEqual(achsenListe(a.reihen, VZ), ['gewicht', 'temperatur', 'regenmenge']);
  const daten = (o) => o.series.filter((s) => !/^(marken|karte)/.test(s.id));
  const u = auswertungOptionen(a, VZ, { sicht: 'ueberlagert' });
  assert.equal(u.grid.length, 1);
  assert.deepEqual(u.yAxis.map((y) => [y.name, y.position, y.offset]), [['kg', 'left', 0], ['°C', 'right', 0], ['mm', 'right', 52]]);
  assert.deepEqual(daten(u).map((s) => s.yAxisIndex), [0, 1, 2, 1]);
  const s = auswertungOptionen(a, VZ, { sicht: 'spuren' });
  assert.equal(s.grid.length, 3);
  assert.deepEqual(daten(s).map((x) => x.xAxisIndex), [0, 1, 1, 2]);
  assert.ok(s.grid[1].top >= s.grid[0].top + s.grid[0].height && s.xAxis.every((x) => x.min === s.xAxis[0].min && x.max === s.xAxis[0].max));
  assert.equal(s.xAxis[0].min, Date.parse('2026-10-10T00:00:00Z'));          // beginnt bei den Daten, nicht am 01.10.
  assert.deepEqual([balkenHoehe(2.4), balkenHoehe(7.2), balkenHoehe(0)], [10, 50, 1]);
});

test('Auswertung: Einträge je Volk in eigener Zeile, Bänder nur bei einem Volk über dem Diagramm', () => {
  const e = { durchsichten: [], massnahmen: [{ id: 1, art: 'behandlung', von: '2026-10-05T08:00:00Z', bis: '2026-10-15T08:00:00Z', mittel: '<b>x</b>', zeitgenauigkeit: 'exakt' }], varroa: [], volk_ereignisse: [] };
  const zwei = auswertungOptionen(wahlAntwort([1, 2], [wahlReihe('volk.gewicht.waage', 1), wahlReihe('volk.gewicht.waage', 2)]), VZ, { ereignisse: { 1: e, 2: e }, farben: { 1: '#257de0', 2: '#f47230' } });
  const marken = (o) => o.series.find((s) => s.id === 'marken|0').markArea.data.length, karte = zwei.series.filter((s) => s.id.startsWith('karte|'));
  assert.deepEqual([marken(zwei), karte.length, karte[1].markArea.data.length, karte[1].data[0].itemStyle.borderColor], [0, 2, 1, '#f47230']);
  assert.ok(karte[0].tooltip.formatter({ name: 'Behandlung', data: karte[0].data[0] }).includes('&lt;b&gt;'));
  assert.equal(marken(auswertungOptionen(wahlAntwort([1], [wahlReihe('volk.gewicht.waage', 1)]), VZ, { ereignisse: { 1: e } })), 1);
});

test('Auswertung: relativ nur Gewicht, Tageswerte in der Tagesmitte, Tooltip mit Einheit, Tabelle mit Hinweisen', () => {
  const r = { ...wahlReihe('volk.gewicht.waage', 1), achse: 'gewicht' };
  assert.deepEqual(punkteVon(r, true).map((p) => p[1]), [0, 1.5]);
  assert.deepEqual(punkteVon({ ...r, achse: 'temperatur' }, true).map((p) => p[1]), [30, 31.5]);
  assert.equal(punkteVon({ ...r, raster_s: 86400 }, false)[0][0], Date.parse('2026-10-10T12:00:00Z'));
  assert.deepEqual(punkteVon({ ...r, punkte: [['2026-10-10T00:00:00Z', null], ['2026-10-10T01:00:00Z', 5]] }, true).map((p) => p[1]), [null, 0]);
  const t = tooltipText([{ seriesIndex: 0, seriesId: 'a', axisValue: Date.parse('2026-10-10T00:00:00Z'), value: [0, 1.5] }, { seriesIndex: 1, seriesId: 'marken|0', value: [0, 1] }],
                        [{ name: '<i>Volk</i>', einheit: 'kg' }, { name: '' }]);
  assert.ok(t.includes('&lt;i&gt;Volk') && t.includes('<b>1,50</b> kg') && !t.includes('<i>'));
  const tab = wertetabelle(wahlAntwort([1], [wahlReihe('volk.gewicht.waage', 1, { min: 30, max: 31.5, mittel: 30.75, eingriffstage: ['x'], fehlcodes: 2 }), wahlReihe('rechnung.regen', 1, { summe: 4.2 })]), VZ, {});
  assert.deepEqual(tab.map((z) => [z.delta, z.hinweis]), [[1.5, '1 Tag mit Eingriff ausgelassen · 2 Sensor-Fehlercodes (−127/85 °C)'], [null, 'Summe 4,2 mm']]);
});

test('Handlungsbedarf: gleiche Aufgabe in einer Zeile, Rot zuerst, verschiedene Aufgaben getrennt', () => {
  const v = (id) => ({ id, name: 'Volk ' + id });
  const g = handlungsGruppen([{ art: 'Aufgabe', stufe: 'warn', volk: v(1), text: 'Futter' }, { art: 'Varroa', stufe: 'rot', volk: v(2), zusatz: '12 Milben/Tag' },
    { art: 'Aufgabe', stufe: 'warn', volk: v(3), text: 'Futter' }, { art: 'Aufgabe', stufe: 'warn', volk: v(1), text: 'Windel' }, { art: 'Varroa', stufe: 'rot', volk: v(5), zusatz: '40 Milben/Tag' }]);
  assert.deepEqual(g.map((x) => [x.art, x.text, x.voelker.map((y) => y.id + y.zusatz).join()]), [['Varroa', '', '212 Milben/Tag,540 Milben/Tag'], ['Aufgabe', 'Futter', '1,3'], ['Aufgabe', 'Windel', '1']]);
});

// ---------------------------------------------------------------- Checklisten und Kontrolle
const M = (code, eltern = null, hauptgruppe = 'Bienenvolk', gruppe = 'Königin', eingabetyp = 'janein') => ({ code, eltern, hauptgruppe, gruppe, eingabetyp, name: code });
const LISTE = [M('gesehen'), M('zellen'), M('schwarm', 'zellen'), M('anzahl', 'schwarm'), M('umweisel', 'zellen'), M('waben', null, 'Bienenvolk', 'Brut'), M('futter', null, 'Futter', 'Vorrat')];
const KAT = new Map([...LISTE, M('gezeichnet')].map((m) => [m.code, m]));

test('Checkliste: Gliederung in Haupt- und Untergruppen, Unterpunkte unter ihrer Frage', () => {
  const g = cl.gliedern(LISTE);
  assert.deepEqual(g.map((h) => [h.name, h.gruppen.map((x) => [x.name, x.merkmale.map((m) => m.code).join()])]), [['Bienenvolk', [['Königin', 'gesehen,zellen'], ['Brut', 'waben']]], ['Futter', [['Vorrat', 'futter']]]]);
  assert.deepEqual(g[0].gruppen[0].merkmale[1].kinder.map((k) => [k.code, k.kinder.length]), [['schwarm', 1], ['umweisel', 0]]);
  assert.equal(cl.gliedern([M('schwarm', 'zellen')])[0].gruppen[0].merkmale.length, 1, 'Frage nicht in der Liste: Unterpunkt steht für sich');
});

test('Checkliste: Unterpunkte zählen nur nach „ja“, 0 und nein sind Angaben, Leeres nicht', () => {
  const w = { gesehen: false, zellen: true, schwarm: false, anzahl: 3, waben: 0, futter: '' };
  assert.deepEqual(cl.gueltigeWerte(LISTE, w), { gesehen: false, zellen: true, schwarm: false, waben: 0 });
  assert.deepEqual(cl.gueltigeWerte(LISTE, { ...w, schwarm: true }).anzahl, 3);
  assert.deepEqual(cl.gueltigeWerte(LISTE, { ...w, zellen: null, schwarm: true }), { gesehen: false, waben: 0 }, 'Frage gelöscht: alles darunter entfällt');
});

test('Checklisten-Editor: ankreuzen mit Fragen darüber, abwählen mit Unterpunkten, ordnen als Block', () => {
  const um = (l, c) => cl.umschalten(l, c, KAT);
  assert.deepEqual(um(['gesehen', 'futter'], 'anzahl'), ['gesehen', 'zellen', 'schwarm', 'anzahl', 'futter']);
  const voll = LISTE.map((m) => m.code);
  assert.deepEqual(um(voll, 'zellen'), ['gesehen', 'waben', 'futter']);
  assert.deepEqual(um(voll, 'gezeichnet'), ['gesehen', 'zellen', 'schwarm', 'anzahl', 'umweisel', 'gezeichnet', 'waben', 'futter']);
  assert.deepEqual(cl.verschieben(voll, 'gesehen', 1, KAT), ['zellen', 'schwarm', 'anzahl', 'umweisel', 'gesehen', 'waben', 'futter']);
  assert.deepEqual(cl.verschieben(voll, 'umweisel', -1, KAT), ['gesehen', 'zellen', 'umweisel', 'schwarm', 'anzahl', 'waben', 'futter']);
  assert.deepEqual(cl.verschieben(voll, 'gesehen', -1, KAT), voll);
  assert.deepEqual(cl.gruppeVerschieben(voll, 'Futter', -1, KAT)[0], 'futter');
  assert.deepEqual(cl.gruppeVerschieben(voll, 'Futter', 1, KAT), voll);
});

test('Auswahl mit Obergruppen', () => {
  assert.deepEqual(cl.auswahlGruppen(['Viral: Sackbrutvirus', 'Pilze: Kalkbrut', 'Viral: DWV', 'anderes']).map((g) => [g.name, g.punkte.map((p) => p[1]).join()]), [['Viral', 'Sackbrutvirus,DWV'], ['Pilze', 'Kalkbrut'], ['', 'anderes']]);
});

test('Kontrolle: Status aus Urteil und Alter, strengster gewinnt, Milbenfall als Einordnung', () => {
  const jetzt = Date.parse('2026-12-23T12:00:00Z'), k = (x) => kontrollStatus({ zeit: '2026-12-22T11:00:00Z', ...x }, jetzt);
  assert.deepEqual(kontrollStatus(null, jetzt), ['grau', 'keine Kontrolle']);
  assert.deepEqual(k({}), ['ok', 'Kontrolle vor 1 T']);
  assert.deepEqual(k({ zeit: '2026-11-01T11:00:00Z' }), ['warn', 'Kontrolle vor 52 T']);
  assert.deepEqual(k({ eindruck: 3, urteil_zeit: '2026-12-01T11:00:00Z' }), ['ok', 'Kontrolle vor 1 T']);
  assert.deepEqual(k({ eindruck: 2, urteil_zeit: '2026-12-20T11:00:00Z' }), ['warn', 'Eindruck mittel · vor 3 T']);
  assert.deepEqual(k({ eindruck: 3, aufmerksamkeit: true, urteil_zeit: '2026-12-23T11:00:00Z' }), ['rot', 'braucht Aufmerksamkeit · heute']);
  assert.deepEqual([strengster('ok', 'rot'), strengster('grau', 'ok'), strengster('warn', 'ok'), strengster('grau')], ['rot', 'ok', 'warn', 'grau']);
  assert.deepEqual([0, 4.9, 5, 10, 10.1].map((m) => milbenStatus({ milben_pro_tag: m })[0]), ['ok', 'ok', 'warn', 'warn', 'rot']);
  assert.equal(milbenStatus(null)[0], 'grau');
});

test('Kontrolle: nur ausgefüllte Zeilen, 0 Milben zählt; schon gezählte Tage wie in api/kontrolle.py', () => {
  const z = (x) => ({ werte: {}, eindruck: null, aufmerksamkeit: null, notiz: '', ...x });
  const e = kontrollEintraege({ 1: z({ werte: { waben: 0, futter: null } }), 2: z({}), 3: z({ notiz: '  ' }), 4: z({ aufmerksamkeit: false }), 5: z({ eindruck: 3, notiz: ' ruhig ' }) }, LISTE);
  assert.deepEqual(e.map((x) => [x.volk_id, x.werte, x.eindruck, x.aufmerksamkeit, x.notiz]), [[1, { waben: 0 }, null, null, null], [4, {}, null, false, null], [5, {}, 3, null, 'ruhig']]);
  const m = [{ id: 7, von: '2026-10-25T11:00:00Z', bis: '2026-10-26T11:00:00Z' }], um = (t) => schonGezaehlt(m, Date.parse(t), 1)?.id ?? null;
  assert.equal(um('2026-10-27T10:30:00Z'), null, 'halbe Stunde früher als gestern: neue Zählung');
  assert.equal(um('2026-10-26T14:00:00Z'), 7);
  assert.equal(um('2026-10-26T10:00:00Z'), 7);
  assert.equal(um('2026-10-25T11:00:00Z'), null, 'Nachtrag davor grenzt an');
});

test('Zeitachse: tägliche Zählung ohne V-Marken, einzelne mit; Kontrolle hat eine eigene Marke', () => {
  const v = (n) => Array.from({ length: n }, (_, i) => ({ id: i, milben: 1, milben_pro_tag: 1, von: `2026-10-0${i + 1}T10:00:00Z`, bis: `2026-10-0${i + 2}T10:00:00Z` }));
  const marken = (n) => ereignisListe({ varroa: v(n), durchsichten: [{ id: 1, zeit: '2026-10-05T10:00:00Z', kontrolle: true }, { id: 2, zeit: '2026-10-06T10:00:00Z' }] }).map((x) => x.buchstabe).sort().join('');
  assert.equal(marken(2), 'DKVV'); assert.equal(marken(7), 'DK');
});

// ---------------------------------------------------------------- Beute gestalten (beute.js)
const zg = (...arten) => arten.map((art) => ({ art, farbe: null }));
const artenVon = (z) => z.map((x) => x.art).join(' ');

test('Beute: Bild mit Farben, Breite nach Rähmchen, Höhe nach Zarge, lückenlos gestapelt', () => {
  const b = { farbe: '#094da0', rahmen: 11, zargen: [{ art: 'futter', farbe: null }, { art: 'honig', farbe: '#ead49e' }, { art: 'gitter', farbe: null }, { art: 'brut', farbe: null }] };
  const g = beutenbild(b);
  assert.deepEqual(g.teile.map((t) => [t.art, t.farbe, t.h]), [['futter', '#094da0', 4], ['honig', '#ead49e', 18], ['gitter', '#9e9e9e', 4], ['brut', '#094da0', 30]]);
  assert.equal(g.breite, 66);
  g.teile.slice(1).forEach((t, i) => assert.equal(t.y, g.teile[i].y + g.teile[i].h));
  assert.equal(g.hoehe, g.teile[3].y + 30);
  assert.equal(beutenbild({ rahmen: 28, zargen: zg('brut') }).breite, 168);
  assert.ok(beutenbild({ zarge_hoehe_cm: 22, zargen: zg('brut') }).teile[0].h < 20);
  assert.equal(beutenbild({ zargen: zg('brut') }).teile[0].farbe, '#f8b133');
  assert.deepEqual([beutenbild(null).teile, beutenbild(null).breite], [[], 60]);
  assert.equal(zargenFarbe({ art: 'gitter', farbe: '#d80d0d' }, b), '#d80d0d');
});

test('Beute: neue Zargen am fachlich richtigen Platz, Futter nur einmal und immer oben', () => {
  let z = zg('brut');
  z = einfuegen(z, 'gitter'); assert.equal(artenVon(z), 'gitter brut');
  z = einfuegen(z, 'honig'); assert.equal(artenVon(z), 'honig gitter brut');
  z = einfuegen(z, 'brut'); assert.equal(artenVon(z), 'honig gitter brut brut');
  z = einfuegen(einfuegen(z, 'futter'), 'futter'); assert.equal(artenVon(z), 'futter honig gitter brut brut');
  assert.equal(artenVon(einfuegen(z, 'honig')), 'futter honig honig gitter brut brut');
  assert.equal(artenVon(einfuegen(zg('honig'), 'brut')), 'honig brut');
  assert.equal(artenVon(einfuegen([], 'brut')), 'brut');
  assert.equal(artenVon(verschieben(z, 4, 1)), 'futter brut honig gitter brut');
  assert.equal(artenVon(verschieben(z, 1, 0)), artenVon(z));                    // nicht über die Futterzarge
  assert.equal(verschieben(z, 0, 2), z);                                        // Futterzarge bleibt oben
  assert.equal(verschieben(z, 4, 9), z);
  assert.equal(artenVon(z), 'futter honig gitter brut brut');                   // Ausgangsliste unverändert
});

test('Beute: Umbau an Zargen oder Rähmchenzahl, nicht an der Farbe; Kurztext', () => {
  const a = { rahmen: 11, zargen: zg('honig', 'brut') };
  assert.equal(istUmbau(a, { rahmen: 11, zargen: [{ art: 'honig', farbe: '#d80d0d' }, { art: 'brut', farbe: null }] }), false);
  assert.equal(istUmbau(a, { rahmen: 10, zargen: zg('honig', 'brut') }), true);
  assert.equal(istUmbau(a, { rahmen: 11, zargen: zg('brut', 'honig') }), true);
  assert.equal(istUmbau({ rahmen: null, zargen: zg('brut') }, { rahmen: '', zargen: zg('brut') }), false);
  assert.equal(aufbauText(zg('futter', 'honig', 'honig', 'gitter', 'brut')), '1 Brut · 2 Honig · Gitter · Futter');
  assert.equal(aufbauText([]), '');
});

test('Übersicht „veraltet“ nach 3 h; Maßnahme ohne Ende ist ein Zeitpunkt (1 min), Band bleibt Band', () => {
  const jetzt = Date.parse('2026-10-25T12:00:00Z');
  assert.deepEqual([veraltet('2026-10-25T09:30:00Z', jetzt), veraltet('2026-10-25T08:59:00Z', jetzt), veraltet(null, jetzt)], [false, true, true]);
  assert.deepEqual([istZeitpunkt('2026-10-03T15:00:00Z', '2026-10-03T15:01:00Z'), istZeitpunkt('2026-10-01T08:00:00Z', '2026-10-11T08:00:00Z')], [true, false]);
});

test('Dunkles Schema: helle Entwurfsfarben ersetzt, Datenfarben und Formatierer bleiben; helles Schema unverändert (M-07)', () => {
  const o = stapelOptionen(antwort, katalog, { ereignisse });
  const p = { dunkel: true, text: '#e8ece9', leise: '#9aa39d', gitter: '#2f3732', linie: '#3a443e', blau: '#8fb8e0' };
  const d = farbenAnpassen(o, p);
  const alles = JSON.stringify(d);
  for (const hell of ['#1a1f1c', '#5b635e', '#eef1ec', '#cdd3cb', '#1f4e79']) assert.ok(!alles.toLowerCase().includes(hell), hell);
  assert.equal(d.graphic[0].style.fill, '#e8ece9');
  assert.equal(d.series.find((s) => s.name === 'Milbenfall').color, '#9f1239');
  assert.equal(typeof d.tooltip.valueFormatter, 'function');
  assert.equal(d.textStyle.color, '#9aa39d');
  assert.equal(farbenAnpassen(o, { ...p, dunkel: false }), o);
});

test('Regen je Stunde/Tag aus dem Zählerstand: Zuwachs, Neustart der Station zählt ab 0, Ortstag', () => {
  const h = (t) => '2026-10-16T' + t + ':00Z';
  const p = [[h('03:15'), 10.0], [h('03:30'), 10.4], [h('03:45'), 11.0], [h('04:00'), 11.0], [h('04:15'), null], [h('04:30'), 0.3], [h('04:45'), 0.5]];
  assert.deepEqual(regenMengen(p, 'stunde'), [[Date.parse(h('03:00')), 1.0], [Date.parse(h('04:00')), 0.5]]);
  const tag = regenMengen([['2026-10-16T21:50:00Z', 1], ['2026-10-16T22:10:00Z', 2], ['2026-10-17T09:00:00Z', 3]], 'tag');
  assert.deepEqual(tag.map(([t, mm]) => [new Date(t).toISOString(), mm]), [['2026-10-16T22:00:00.000Z', 2]]);   // 17.10. Ortszeit
  assert.deepEqual(regenMengen([], 'stunde'), []);
});

test('Windrose: 16 Sektoren nach Herkunft, Klassen nach Geschwindigkeit, Anteile in %', () => {
  const t = (i) => '2026-10-16T0' + i + ':00:00Z';
  const r = windrose([[t(0), 0], [t(1), 359], [t(2), 90], [t(3), 180], [t(4), null]], [[t(0), 0.5], [t(1), 1.5], [t(2), 5], [t(3), 3]]);
  assert.equal(r.n, 4);
  assert.equal(r.klassen[0][0], 25); assert.equal(r.klassen[1][0], 25);      // N: 0° und 359°
  assert.equal(r.klassen[3][4], 25); assert.equal(r.klassen[2][8], 25);      // O ≥ 4 m/s, S 2–4 m/s
  const regen = verlaufOptionen({ von: '2026-10-16T00:00:00Z', bis: '2026-10-17T00:00:00Z', reihen: [{ messgroesse: 'regen_menge', punkte: [['2026-10-16T03:00:00Z', 1.2]] }] },
                                [{ code: 'regen_menge', name: 'Regen', einheit: 'mm', achse: 'regenmenge', darstellung: 'balken' }]);
  assert.equal(regen.yAxis[0].min, 0);                                        // Regenbalken beginnen bei 0
  const o = windroseOptionen(r);
  assert.equal(o.series.length, 4); assert.equal(o.angleAxis.data[0], 'N');
});

test('Zeitachse beginnt beim ersten Wert, nicht am Anfang des Zeitraums (90 Tage / 1 Jahr)', () => {
  assert.equal(datenBeginn([{ punkte: [['2026-10-15T08:00:00Z', null], ['2026-10-15T09:00:00Z', 1]] }, { punkte: [] }]), Date.parse('2026-10-15T09:00:00Z'));
  assert.equal(datenBeginn([], [Date.parse('2026-10-03T10:00:00Z')]), Date.parse('2026-10-03T10:00:00Z'));
  assert.equal(datenBeginn([]), null);
  const lang = { ...antwort, von: '2025-10-25T00:00:00+00:00' };
  const o = stapelOptionen(lang, katalog, {});
  assert.equal(o.xAxis[0].min, Date.parse('2026-10-24T23:30:00+00:00'));
  const frueh = { ...antwort, reihen: [{ ...antwort.reihen[0], punkte: [['2026-10-24T20:00:00+00:00', 30], ...antwort.reihen[0].punkte] }] };
  assert.equal(stapelOptionen(frueh, katalog, {}).xAxis[0].min, Date.parse(antwort.von));     // nie vor dem Zeitraum
});

console.log(`${anz - fehler} von ${anz} bestanden`);
process.exit(fehler ? 1 : 0);
