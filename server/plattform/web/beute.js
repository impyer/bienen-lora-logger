// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Beute zeichnen und umbauen. Reine Funktionen ohne DOM (Test: tests/plattform/test_diagramm.mjs).
// Proportionen (Brut 30, Honig 18, Gitter und Futter 4, Breite 6 je Rähmchen), Farbpalette und Vorgabefarbe nach der
// BEEP-App: https://github.com/beepnl/beep-vue-app (hive-icon.vue, hive-factory.vue), MIT License,
// Copyright (c) 2018-present, Chris Fritz. Symbole und Code sind eigene Umsetzungen.

export const STANDARDFARBE = '#f8b133';
export const PALETTE = [['#e9eae1', 'Hellgrau'], ['#ead49e', 'Holz hell'], ['#f8b133', 'Honiggelb'], ['#2dbde5', 'Hellblau'], ['#094da0', 'Blau'],
                        ['#27820e', 'Grün'], ['#ffe900', 'Gelb'], ['#d80d0d', 'Rot'], ['#754b1f', 'Braun'], ['#9e9e9e', 'Grau']];
export const ARTEN = { honig: 'Honigzarge', brut: 'Brutzarge', futter: 'Futterzarge', gitter: 'Absperrgitter' };
export const MAX_ZARGEN = 12;
const HOEHE = { honig: 18, brut: 30, futter: 4, gitter: 4 };
const JE_RAEHMCHEN = 6, RAEHMCHEN_VORGABE = 10, BRUT_CM = 33.8;   // 33,8 cm (DNM 1,5) entspricht BEEPs Bruthöhe 30

// Maße aus dem Bestand des Betreibers (docs: Stockkarten-Einrichtung, Händlerangaben); andere Typen frei eintragen
export const VORLAGEN = [
  { name: 'Segeberger 1,5', rahmen: 11, zarge_breite_cm: 50, zarge_tiefe_cm: 50, zarge_hoehe_cm: 33.8, raehmchen_breite_cm: 37, raehmchen_hoehe_cm: 33.8 },
  { name: 'Einraumbeute DNM', rahmen: 28, zarge_breite_cm: 108, zarge_tiefe_cm: 49, zarge_hoehe_cm: 30, raehmchen_breite_cm: 37, raehmchen_hoehe_cm: 22.3 },
];

// Eigene Farbe, sonst die der Beute; ein Absperrgitter ohne eigene Farbe ist grau, sonst sähe man es zwischen gleichfarbigen Zargen nicht
export function zargenFarbe(z, beute) { return z.farbe || (z.art === 'gitter' ? '#9e9e9e' : beute?.farbe || STANDARDFARBE); }

// Rechtecke der Zargen von oben nach unten; Breite nach Rähmchenzahl, Bruthöhe nach der Zargenhöhe, wenn sie bekannt ist
export function beutenbild(beute, { mass = 1 } = {}) {
  const zargen = beute?.zargen || [];
  const breite = Math.min(Math.max(beute?.rahmen || RAEHMCHEN_VORGABE, 4), 30) * JE_RAEHMCHEN * mass;
  const f = beute?.zarge_hoehe_cm ? Math.min(Math.max(beute.zarge_hoehe_cm / BRUT_CM, 0.6), 1.3) : 1;
  let y = zargen[0]?.art === 'futter' ? 15 * mass : 1;                    // Platz für das Futtersymbol über der Beute
  const teile = zargen.map((z, i) => {
    const h = HOEHE[z.art] * (z.art === 'brut' || z.art === 'honig' ? f : 1) * mass;
    const t = { i, art: z.art, x: 0, y, b: breite, h, farbe: zargenFarbe(z, beute) };
    y += h;
    return t;
  });
  return { breite, hoehe: Math.max(y, 12 * mass), teile, rand: 20 * mass };
}

// Wohin eine neue Zarge gehört: Futter ganz oben, Honig über die oberste Honigzarge bzw. das Gitter, Gitter direkt über
// die oberste Brutzarge, Brut über die oberste Brutzarge
export function einfuegen(zargen, art) {
  const neu = { art, farbe: null }, z = [...zargen];
  const futter = z[0]?.art === 'futter' ? 1 : 0;
  if (art === 'futter') return futter ? z : [neu, ...z];
  if (art === 'honig') { z.splice(futter, 0, neu); return z; }
  const brut = z.findIndex((x) => x.art === 'brut');
  z.splice(brut < 0 ? z.length : brut, 0, neu);
  return z;
}

// Zarge von Platz i an Platz ziel setzen; die Futterzarge bleibt oben
export function verschieben(zargen, i, ziel) {
  const unten = zargen[0]?.art === 'futter' ? 1 : 0;
  if (zargen[i]?.art === 'futter') return zargen;
  const nach = Math.min(Math.max(ziel, unten), zargen.length - 1);
  if (nach === i) return zargen;
  const z = [...zargen];
  z.splice(nach, 0, z.splice(i, 1)[0]);
  return z;
}

// Kurztext: „1 Brut · 2 Honig · Gitter · Futter“
export function aufbauText(zargen) {
  const n = (art) => (zargen || []).filter((z) => z.art === art).length;
  return [n('brut') ? n('brut') + ' Brut' : '', n('honig') ? n('honig') + ' Honig' : '', n('gitter') ? (n('gitter') > 1 ? n('gitter') + ' Gitter' : 'Gitter') : '',
          n('futter') ? 'Futter' : ''].filter(Boolean).join(' · ');
}

// Umbau (andere Zargen, Reihenfolge oder Rähmchenzahl) oder nur Farbe, Maße, Bezeichnung?
export function istUmbau(alt, neu) {
  return (alt.rahmen || null) !== (neu.rahmen || null) || JSON.stringify(alt.zargen.map((z) => z.art)) !== JSON.stringify(neu.zargen.map((z) => z.art));
}

const KOENIGIN = { 'weiß': '#ffffff', weiss: '#ffffff', gelb: '#f4d03f', rot: '#e74c3c', 'grün': '#27ae60', gruen: '#27ae60', blau: '#2e86de' };
export function koeniginFarbe(k) { return KOENIGIN[(k?.farbe || '').toLowerCase()] || '#9aa19c'; }
