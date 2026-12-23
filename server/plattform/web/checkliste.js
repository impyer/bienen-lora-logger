// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Rechenteile der Checklisten ohne DOM und ohne Vue: Gliederung, Unterpunkte, Auswahl und Reihenfolge im Editor.
// Ein Merkmal kommt von der API mit code, eingabetyp, hauptgruppe, gruppe und eltern (Frage darüber, bei Unterpunkten).

export const WINDEL = 'milben_windel';

const leer = (w) => w === undefined || w === null || w === '' || (Array.isArray(w) && !w.length);

// Merkmale einer Liste → [{name, gruppen: [{name, merkmale: [{...m, kinder}]}]}] in der Reihenfolge der Liste
export function gliedern(merkmale) {
  const knoten = new Map(merkmale.map((m) => [m.code, { ...m, kinder: [] }]));
  const haupt = new Map();
  for (const m of knoten.values()) {
    if (m.eltern && knoten.has(m.eltern)) { knoten.get(m.eltern).kinder.push(m); continue; }
    const h = m.hauptgruppe || 'Weitere', g = m.gruppe || '';
    if (!haupt.has(h)) haupt.set(h, new Map());
    if (!haupt.get(h).has(g)) haupt.get(h).set(g, []);
    haupt.get(h).get(g).push(m);
  }
  return [...haupt].map(([name, g]) => ({ name, gruppen: [...g].map(([n, ms]) => ({ name: n, merkmale: ms })) }));
}

// Nur ausgefüllte Werte; Unterpunkte zählen nur, wenn die Frage darüber mit „ja“ beantwortet ist (wie BEEP)
export function gueltigeWerte(merkmale, werte) {
  const nach = new Map(merkmale.map((m) => [m.code, m]));
  const offen = (m) => !m.eltern || !nach.has(m.eltern) || (werte[m.eltern] === true && offen(nach.get(m.eltern)));
  return Object.fromEntries(merkmale.filter((m) => !leer(werte[m.code]) && offen(m)).map((m) => [m.code, werte[m.code]]));
}

// Auswahlpunkte nach Obergruppe („Viral: Sackbrutvirus“) → [{name, punkte: [[wert, text]]}]
export function auswahlGruppen(optionen) {
  const g = new Map();
  for (const o of optionen || []) {
    const i = o.indexOf(': '), name = i < 0 ? '' : o.slice(0, i);
    if (!g.has(name)) g.set(name, []);
    g.get(name).push([o, i < 0 ? o : o.slice(i + 2)]);
  }
  return [...g].map(([name, punkte]) => ({ name, punkte }));
}

// ---------------------------------------------------------------- Editor. katalog: Map code → Merkmal
const fragen = (code, katalog) => { const aus = []; for (let m = katalog.get(code); m?.eltern; m = katalog.get(m.eltern)) aus.unshift(m.eltern); return aus; };
const stelle = (m) => [m.hauptgruppe, m.gruppe || '', m.eltern || ''].join('|');

// Haken setzen oder entfernen: mit einem Unterpunkt kommen die Fragen darüber, mit einer Frage gehen ihre Unterpunkte.
// Neues reiht sich hinter die gewählten Geschwister ein, sonst hinter die Frage bzw. die Hauptgruppe.
export function umschalten(codes, code, katalog) {
  if (codes.includes(code)) return codes.filter((c) => c !== code && !fragen(c, katalog).includes(code));
  let aus = [...codes];
  for (const c of [...fragen(code, katalog), code]) {
    if (aus.includes(c)) continue;
    const m = katalog.get(c);
    let nach = aus.findLastIndex((x) => stelle(katalog.get(x)) === stelle(m) || (m.eltern && fragen(x, katalog).includes(m.eltern)) || x === m.eltern);
    if (nach < 0) nach = aus.findLastIndex((x) => katalog.get(x).hauptgruppe === m.hauptgruppe);
    // hinter die Unterpunkte des Vorgängers
    for (const vorgaenger = aus[nach]; nach >= 0 && nach + 1 < aus.length && fragen(aus[nach + 1], katalog).includes(vorgaenger);) nach += 1;
    aus = nach < 0 ? [...aus, c] : [...aus.slice(0, nach + 1), c, ...aus.slice(nach + 1)];
  }
  return aus;
}

const tauschen = (bloecke, i, j) => { const b = [...bloecke]; [b[i], b[j]] = [b[j], b[i]]; return b; };

// Merkmal samt Unterpunkten um einen Platz unter seinen Geschwistern verschieben (richtung −1 oder +1)
export function verschieben(codes, code, richtung, katalog) {
  const m = katalog.get(code);
  const geschwister = codes.filter((c) => stelle(katalog.get(c)) === stelle(m));
  const i = geschwister.indexOf(code), j = i + richtung;
  if (j < 0 || j >= geschwister.length) return codes;
  const block = (g) => codes.filter((c) => c === g || fragen(c, katalog).includes(g));
  const neu = tauschen(geschwister, i, j).flatMap(block), alt = new Set(neu);
  let eingesetzt = false;
  return codes.flatMap((c) => { if (!alt.has(c)) return [c]; if (eingesetzt) return []; eingesetzt = true; return neu; });
}

// ganze Hauptgruppe um einen Platz verschieben
export function gruppeVerschieben(codes, name, richtung, katalog) {
  const von = (c) => katalog.get(c).hauptgruppe;
  const folge = [...new Set(codes.map(von))], i = folge.indexOf(name), j = i + richtung;
  if (i < 0 || j < 0 || j >= folge.length) return codes;
  return tauschen(folge, i, j).flatMap((h) => codes.filter((c) => von(c) === h));
}
