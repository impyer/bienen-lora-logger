// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Freie Messwertauswahl der Analyseseite: Beschriftung, Gruppen, Farben und Diagramm (überlagert oder als Spuren).
// Reine Funktionen ohne DOM (Test: tests/plattform/test_diagramm.mjs). Daten: GET api/auswertung und api/auswertung/auswahl.
import { achsenText, datenBeginn, ereignisMarken, esc, zahl, zeitText } from './diagramm.js';
import { ereignisListe } from './stapel.js';

export const MAX_ACHSEN = 3;        // überlagert: höchstens so viele Einheiten, sonst Spuren
export const MAX_VOELKER = 8;       // so viele Farben lassen sich sicher unterscheiden
const TAG_S = 86400;

// Geprüfte Farbreihe (benachbarte Paare auch bei Farbfehlsichtigkeit unterscheidbar); dunkles Schema: REIHENFARBEN_DUNKEL
export const REIHENFARBEN = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const GRAU = '#5b635e';             // Umwelt neben mehreren Völkern: Kontext, keine eigene Farbe
const STRICHE = ['solid', 'dashed', 'dotted', [10, 4, 2, 4]];

const ORTE = { brutnest: 'Brutnest', deckel: 'Deckel', aussen: 'außen am Kasten', waage: '', flugloch: 'Flugloch', boden: 'Boden',
               luft_stand: 'Luft am Stand', elektronik: 'Elektronik', funk: 'Funk' };
// Bei diesen Größen sagt der Name schon alles („Luftdruck“ statt „Luftdruck Luft am Stand“)
const OHNE_ORT = ['luftdruck', 'wind', 'windboe', 'windrichtung', 'regen_summe', 'regen_rate', 'uv', 'licht'];

// Fertige Zusammenstellungen; ein Eintrag mit * wählt alle Schlüssel mit diesem Anfang
export const SCHNELLWAHL = [
  ['Gewicht', ['volk.gewicht.*']],
  ['Gewicht und Regen', ['volk.gewicht.*', 'rechnung.regen']],
  ['Tagesbilanz und Regen', ['rechnung.tagesbilanz', 'rechnung.regen']],
  ['Brutnest und Außenluft', ['volk.temperatur.brutnest', 'stand.temperatur.luft_stand']],
  ['Luft und Boden', ['stand.temperatur.*']],
];

export function schnellwahlSchluessel(muster, verfuegbar) {
  return verfuegbar.map((g) => g.schluessel)
    .filter((s) => muster.some((m) => (m.endsWith('*') ? s.startsWith(m.slice(0, -1)) : s === m)));
}

// Messgrößen-Katalog und berechnete Größen in einem Verzeichnis: code → {name, einheit, achse, darstellung}
export function verzeichnis(katalog, berechnet) {
  return Object.fromEntries([...(katalog || []), ...(berechnet || [])].map((g) => [g.code, g]));
}

// „Temperatur Brutnest“, „Temperatur Boden 5 cm“, „Gewicht“, „Regenmenge“
export function groessenName(g, verz) {
  const name = verz[g.messgroesse]?.name || g.messgroesse;
  if (!g.zone || OHNE_ORT.includes(g.messgroesse)) return name;
  const ort = ORTE[g.zone] ?? g.zone;
  return [name, ort, g.tiefe_cm !== null && g.tiefe_cm !== undefined ? `${zahl(g.tiefe_cm, 0)} cm` : ''].filter(Boolean).join(' ');
}

const REIHENFOLGE = ['gewicht', 'temperatur', 'feuchte', 'regen_rate', 'regen_summe', 'wind', 'windboe', 'windrichtung', 'luftdruck', 'licht', 'uv'];
// Auswahlliste nach Herkunft; nur was die gewählten Völker (bzw. ihre Stände) im Zeitraum haben
export function auswahlGruppen(groessen, voelker, verz) {
  const vIds = new Set(voelker.map((v) => v.id)), sIds = new Set(voelker.flatMap((v) => v.stand_ids));
  const gruppen = { 'Am Volk': [], 'Umwelt am Stand': [], Berechnet: [], Technik: [] };
  for (const g of groessen || []) {
    if (!g.ids.some((i) => (g.bezug === 'volk' ? vIds : sIds).has(i))) continue;
    const titel = g.berechnet ? 'Berechnet' : ['elektronik', 'funk'].includes(g.zone) ? 'Technik'
      : g.bezug === 'volk' ? 'Am Volk' : 'Umwelt am Stand';
    gruppen[titel].push({ ...g, rang: (REIHENFOLGE.indexOf(g.messgroesse) + 1 || 99), name: groessenName(g, verz), einheit: verz[g.messgroesse]?.einheit || '' });
  }
  return Object.fromEntries(Object.entries(gruppen).filter(([, l]) => l.length).map(([t, l]) => [t, l.sort((a, b) => a.rang - b.rang)]));
}

// Farbe je Volk: fester Platz nach der Liste aller Völker, damit Ab- und Zuwählen nichts umfärbt. Erst ab dem
// neunten Volk werden Plätze doppelt vergeben; dann weicht das spätere gewählte Volk auf den nächsten freien aus.
export function volkFarben(alle, gewaehlt) {
  const aus = {}, belegt = new Set();
  alle.forEach((v, i) => {
    if (!gewaehlt.includes(v.id)) return;
    let platz = i % REIHENFARBEN.length;
    for (let n = 0; belegt.has(platz) && n < REIHENFARBEN.length; n++) platz = (platz + 1) % REIHENFARBEN.length;
    belegt.add(platz);
    aus[v.id] = REIHENFARBEN[platz];
  });
  return aus;
}

const WUNSCHPLATZ = { 'volk.temperatur.brutnest': 7, 'volk.temperatur.deckel': 1, 'volk.temperatur.aussen': 2, 'stand.temperatur.luft_stand': 6,
                      'stand.temperatur.boden@5': 3, 'stand.temperatur.boden@20': 5, 'stand.temperatur.boden@50': 4, 'rechnung.regen': 2 };

function achseVon(r, verz) { return verz[r.messgroesse]?.achse || r.messgroesse; }

// Reihen mit Name, Farbe und Strichart. Mehrere Völker: Farbe = Volk, Strich = Messwert, Umwelt grau.
// Ein Volk: Farbe = Messwert (mit festem Wunschplatz).
export function reihenStil(antwort, verz, farben) {
  const reihen = antwort?.reihen || [];
  const mehrere = (antwort?.voelker || []).length > 1;
  const staende = new Set(reihen.filter((r) => r.bezug === 'stand').map((r) => r.bezug_id));
  const belegt = new Set(), striche = {}, gezaehlt = {};
  return reihen.map((r) => {
    const achse = achseVon(r, verz);
    let name = groessenName(r, verz);
    const kennung = r.schluessel + '|' + r.bezug + r.bezug_id;
    gezaehlt[kennung] = (gezaehlt[kennung] || 0) + 1;                  // zweite Messstelle derselben Zone
    if (gezaehlt[kennung] > 1) name += ` (${r.bezeichnung || gezaehlt[kennung]})`;
    if (r.bezug === 'volk' ? mehrere : staende.size > 1) name = `${r.name} · ${name}`;
    if (mehrere) {
      const s = (striche[achse + r.bezug] ||= []);
      if (!s.includes(r.schluessel)) s.push(r.schluessel);
      return { ...r, achse, titel: name, farbe: r.bezug === 'volk' ? farben[r.bezug_id] : GRAU, strich: STRICHE[s.indexOf(r.schluessel) % STRICHE.length] };
    }
    let platz = WUNSCHPLATZ[r.schluessel] ?? 0;
    for (let n = 0; belegt.has(platz) && n < REIHENFARBEN.length; n++) platz = (platz + 1) % REIHENFARBEN.length;
    const voll = belegt.size >= REIHENFARBEN.length;
    belegt.add(platz);
    return { ...r, achse, titel: name, farbe: voll ? GRAU : REIHENFARBEN[platz], strich: 'solid' };
  });
}

export function achsenListe(reihen, verz) { return [...new Set(reihen.map((r) => r.achse || achseVon(r, verz)))]; }

// Darstellung: Wunsch der Seite, sonst bis zwei Einheiten überlagert; mehr als MAX_ACHSEN geht nur als Spuren
export function darstellung(wunsch, anzahlAchsen) {
  if (anzahlAchsen > MAX_ACHSEN) return 'spuren';
  return ['ueberlagert', 'spuren'].includes(wunsch) ? wunsch : anzahlAchsen > 2 ? 'spuren' : 'ueberlagert';
}

// Punkte fürs Diagramm: Tageswerte in der Tagesmitte (sonst stünde der Balken auf Mitternacht), Gewicht relativ
export function punkteVon(r, relativ) {
  const versatz = r.raster_s >= TAG_S ? 12 * 3600000 : 0;
  const p = r.punkte.map(([t, w]) => [Date.parse(t) + versatz, w]);
  if (!relativ || r.achse !== 'gewicht') return p;
  const a = p.find(([, w]) => w !== null);
  return a ? p.map(([t, w]) => [t, w === null ? null : Math.round((w - a[1]) * 1000) / 1000]) : p;
}

const achsenZahl = (w) => Number(w).toLocaleString('de-DE', { maximumFractionDigits: 2 });
// Obergrenze einer Balkenachse, bei der der größte Balken höchstens ein Drittel hoch ist: 1, 2 oder 5 × 10^n
export function balkenHoehe(max) {
  if (!(max > 0)) return 1;
  const ziel = max * 3, zehner = 10 ** Math.floor(Math.log10(ziel));
  return [1, 2, 5, 10].map((f) => f * zehner).find((x) => x >= ziel * 0.999);
}

const AB_NULL = ['regenmenge', 'regen', 'regenrate', 'milbenfall', 'uv', 'licht'];
const TITEL = { temperatur: 'Temperatur', gewicht: 'Gewicht', wind: 'Wind', feuchte: 'Relative Feuchte' };
const nurTag = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit' });

export function auswertungOptionen(antwort, verz, { sicht = 'ueberlagert', relativ = false, ereignisse = {}, farben = {} } = {}) {
  const reihen = reihenStil(antwort, verz, farben);
  const achsen = achsenListe(reihen, verz);
  const einheit = Object.fromEntries(achsen.map((a) => {
    const g = verz[reihen.find((r) => r.achse === a).messgroesse];
    return [a, (relativ && a === 'gewicht' ? 'Δ ' : '') + (g?.einheit || '')];
  }));
  const bahnen = (antwort?.voelker || []).map((v) => ({ v, liste: ereignisListe(ereignisse[v.id]) })).filter((b) => b.liste.length);
  const beginn = datenBeginn(reihen, bahnen.flatMap((b) => b.liste.map((e) => e.zeit)));
  const max = antwort ? Date.parse(antwort.bis) : undefined;
  const min = antwort ? Math.max(Date.parse(antwort.von), beginn ?? -Infinity) : undefined;
  const ueber = sicht === 'ueberlagert';
  const felder = ueber ? [achsen] : achsen.map((a) => [a]);
  const rechtsAchsen = ueber ? Math.max(0, achsen.length - 1) : 0;
  const links = 58, rechts = rechtsAchsen ? 14 + 52 * rechtsAchsen : 20;
  const grid = [], xAxis = [], yAxis = [], series = [], graphic = [], achsenNr = {};
  let oben = 6 + bahnen.length * 22 + (bahnen.length ? 8 : 0);

  const marken = bahnen.map((b) => ereignisMarken(ereignisse[b.v.id]));
  const feldHoehe = ueber ? 400 : Math.max(130, Math.min(200, 520 / felder.length));
  const balkenAchse = (a) => reihen.some((r) => r.achse === a && verz[r.messgroesse]?.darstellung === 'balken');
  const einzeln = bahnen.length < 2 && (antwort?.voelker || []).length < 2;
  felder.forEach((feld, i) => {
    if (!ueber) {
      const g = verz[reihen.find((r) => r.achse === feld[0]).messgroesse];
      const titel = TITEL[feld[0]] || g?.name || feld[0];
      graphic.push({ type: 'text', left: 8, top: oben, style: { text: `${titel}${einheit[feld[0]] ? ' (' + einheit[feld[0]] + ')' : ''}`, fontSize: 12, fontWeight: 600, fill: '#1a1f1c' } });
    }
    oben += 24;
    const unten = i === felder.length - 1;
    grid.push({ left: links, right: rechts, top: oben, height: feldHoehe, outerBoundsMode: 'none' });
    // containShape und outerBoundsMode aus: sonst weitet ECharts die Zeitachse in Feldern mit Balken und schmälert das
    // unterste Feld für seine Beschriftung – die Spuren lägen nicht mehr genau übereinander
    xAxis.push({ type: 'time', gridIndex: i, min, max, containShape: false, axisLabel: { show: unten, formatter: achsenText, hideOverlap: true, alignMaxLabel: 'right', color: '#5b635e' },
                 axisTick: { show: unten }, axisLine: { onZero: false, lineStyle: { color: '#cdd3cb' } }, splitLine: { show: false } });
    feld.forEach((a, j) => {
      achsenNr[a] = yAxis.length;
      yAxis.push({ type: 'value', gridIndex: i, position: j ? 'right' : 'left', offset: j > 1 ? 52 * (j - 1) : 0,
                   name: ueber ? einheit[a] || TITEL[a] || verz[a]?.name || a : '', nameGap: 8, nameTextStyle: { color: '#5b635e' }, axisLabel: { color: '#5b635e', fontSize: 11, formatter: achsenZahl },
                   axisLine: { show: ueber && achsen.length > 1, lineStyle: { color: '#cdd3cb' } }, splitNumber: ueber ? 5 : 3,
                   scale: !AB_NULL.includes(a), ...(AB_NULL.includes(a) ? { min: 0 } : {}),
                   // überlagerte Balken nehmen nur das untere Drittel ein, damit sie die Kurven nicht verdecken
                   ...(ueber && achsen.length > 1 && AB_NULL.includes(a) && balkenAchse(a) ? { max: (w) => balkenHoehe(w.max), alignTicks: false } : {}), ...(a === 'richtung' ? { min: 0, max: 360, interval: 90 } : {}),
                   splitLine: { show: j === 0, lineStyle: { color: '#eef1ec' } } });
    });
    reihen.forEach((r) => {
      if (!feld.includes(r.achse)) return;
      const art = verz[r.messgroesse]?.darstellung;
      const balken = art === 'balken', punkt = art === 'punkte' || art === 'pfeile';
      const s = { id: r.schluessel + '|' + r.bezug_id + '|' + (r.messstelle_id ?? ''), name: r.titel, einheit: einheit[r.achse], tageswert: r.raster_s >= TAG_S,
                  type: balken ? 'bar' : punkt ? 'scatter' : 'line', xAxisIndex: i, yAxisIndex: achsenNr[r.achse], data: punkteVon(r, relativ),
                  connectNulls: false, color: r.farbe, emphasis: { focus: 'series' }, z: balken ? 1 : 3 };
      if (balken) Object.assign(s, { barMaxWidth: 16, barGap: '15%', itemStyle: { borderRadius: 2, opacity: ueber && achsen.length > 1 ? 0.6 : 1 } });
      else if (punkt) Object.assign(s, { symbolSize: 8, ...(art === 'pfeile' ? { symbol: 'arrow', symbolSize: 10, symbolRotate: (w) => 180 - (Array.isArray(w) ? w[1] : w) } : {}) });
      else Object.assign(s, { showSymbol: r.punkte.length < 40, symbol: 'circle', symbolSize: 5, sampling: 'lttb', lineStyle: { width: 2, type: r.strich }, ...(art === 'stufe' ? { step: 'end' } : {}) });
      series.push(s);
    });
    // Bänder und Linien an einer eigenen leeren Reihe: an einer Balkenreihe verschiebt ECharts sie um den Balkenversatz
    series.push({ id: 'marken|' + i, name: '', type: 'line', xAxisIndex: i, yAxisIndex: yAxis.length - 1, data: [], silent: true,
                  // Bänder über dem ganzen Diagramm nur bei einem Volk; bei mehreren wäre nicht erkennbar, wem sie gehören
                  markArea: { silent: true, label: { show: false }, data: einzeln ? marken.flatMap((m) => m.flaechen) : [] },
                  markLine: { silent: true, symbol: 'none', label: { show: false },
                                 data: marken.flatMap((m, k) => m.linien.map((l) => ({ xAxis: l.xAxis, name: l.name, lineStyle: { color: einzeln ? '#5b635e' : farben[bahnen[k].v.id] || '#5b635e', type: 'dashed', width: 1, opacity: 0.7 } }))) } });
    oben += feldHoehe + (ueber ? 0 : 14);
  });

  // Stockkarten-Einträge: eine Zeile je Volk über dem Diagramm, Rand in der Farbe des Volks
  bahnen.forEach((b, i) => {
    const n = grid.length;
    grid.push({ left: links, right: rechts, top: 6 + i * 22, height: 20, outerBoundsMode: 'none' });
    xAxis.push({ type: 'time', gridIndex: n, min, max, containShape: false, show: false });
    yAxis.push({ type: 'value', gridIndex: n, show: false, min: 0, max: 1 });
    series.push({ id: 'karte|' + b.v.id, name: 'Stockkarte ' + b.v.name, type: 'scatter', xAxisIndex: n, yAxisIndex: yAxis.length - 1, symbol: 'roundRect', symbolSize: [18, 16], z: 5,
                  data: b.liste.filter((e) => e.zeit <= max && (e.zeit >= min || (e.bis && e.bis > min))).map((e) => ({
                    value: [Math.max(e.zeit, min), 0.5], name: e.name, text: e.text, nurDatum: e.nurDatum, zeit: e.zeit,
                    itemStyle: { color: einzeln ? e.farbe : '#475569', opacity: 1, ...(einzeln ? {} : { borderColor: farben[b.v.id], borderWidth: 2 }) },
                    label: { show: true, formatter: e.buchstabe, color: '#ffffff', fontSize: 10, fontWeight: 700 } })),
                  markArea: { silent: true, label: { show: false }, data: einzeln ? [] : marken[i].flaechen.map(([a, z]) => [{ xAxis: a.xAxis, itemStyle: { color: farben[b.v.id], opacity: 0.25 } }, z]) },
                  tooltip: { trigger: 'item', formatter: (p) => `${esc(b.v.name)}: ${esc(p.name)} · ${zeitText(p.data.zeit)}${p.data.nurDatum ? ' (nur Datum)' : ''}${p.data.text ? '<br>' + esc(p.data.text) : ''}` } });
  });

  const xAlle = xAxis.map((_, i) => i);
  return {
    animation: false, aria: { enabled: true }, grid, xAxis, yAxis, series, graphic, hoehe: Math.round(oben + 62), legend: { show: false },
    axisPointer: { link: [{ xAxisIndex: 'all' }], label: { formatter: (p) => (p.axisDimension === 'x' ? zeitText(p.value) : zahl(p.value, 1)) } },
    tooltip: { trigger: 'axis', confine: true, formatter: (ps) => tooltipText(ps, series) },
    dataZoom: [{ type: 'inside', xAxisIndex: xAlle, zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false },
               { type: 'slider', xAxisIndex: xAlle, bottom: 6, height: 20, labelFormatter: (t) => zeitText(t) }],
  };
}

// Tooltip mit Einheit je Zeile; Tageswerte nennen den Tag, nicht 12:00 Uhr
export function tooltipText(ps, series) {
  const zeilen = ps.filter((p) => series[p.seriesIndex] && !/^(karte|marken)\|/.test(String(p.seriesId || ''))).map((p) => {
    const s = series[p.seriesIndex], w = Array.isArray(p.value) ? p.value[1] : p.value;
    const wert = w === null || w === undefined ? 'keine Messung' : `<b>${zahl(w, 2)}</b> ${esc(s.einheit)}`;
    return `${p.marker || ''}${esc(s.name)}: ${wert}${s.tageswert ? ` <small>(${nurTag.format(new Date(p.value[0]))})</small>` : ''}`;
  });
  return zeilen.length ? `${zeitText(ps[0].axisValue)}<br>${zeilen.join('<br>')}` : '';
}

// Tabelle unter dem Diagramm; Veränderung nur bei Linien (bei Mengen und Tageswerten ohne Aussage)
export function wertetabelle(antwort, verz, farben) {
  return reihenStil(antwort, verz, farben).map((r) => {
    const g = verz[r.messgroesse] || {};
    const w = r.punkte.filter(([, x]) => x !== null).map(([, x]) => x);
    const linie = g.darstellung === 'linie' || g.darstellung === 'stufe';
    const hinweise = [];
    if (r.eingriffstage?.length) hinweise.push(`${r.eingriffstage.length} ${r.eingriffstage.length === 1 ? 'Tag' : 'Tage'} mit Eingriff ausgelassen`);
    if (r.fehlcodes) hinweise.push(`${r.fehlcodes} Sensor-Fehlercodes (−127/85 °C)`);
    if (r.summe !== undefined) hinweise.push(`Summe ${zahl(r.summe, 1)} mm`);
    return { schluessel: r.schluessel + r.bezug_id + (r.messstelle_id ?? ''), name: r.titel, farbe: r.farbe, strich: r.strich, einheit: g.einheit || '',
             min: r.min, mittel: r.mittel, max: r.max, delta: linie && w.length > 1 ? w[w.length - 1] - w[0] : null, werte: r.werte, hinweis: hinweise.join(' · ') };
  });
}
