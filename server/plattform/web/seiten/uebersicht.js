// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Bienenstand-Dashboard nach Designentwurf v0.3 (Seite 1) und Konzept 0.2 §6: Standleiste (Wetter, Boden),
// Handlungsbedarf, Völker auf dem Stand, als Kacheln oder Liste (umschaltbar, sortierbar, Kennzahlen
// wählbar), Beute mit Zargen, Farben und Königin (Vorbild BEEP, ../beute.js), drei Status je Volk: Kontrolle (Urteil des Imkers), Technik, Milbenfall.
// Der Milbenfall ist Teil der Kontrolle (seiten/kontrolle.js), kein eigener Handlungsbedarf „behandeln“.
// „Keine Messquelle“ ist grau, nie rot. Gerätenamen erscheinen hier nicht (nur auf der Seite Datenquellen).
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen } from '../api.js';
import { zahl, zeitText } from '../diagramm.js';
import { EINDRUCK, handlungsGruppen, kontrollStatus, milbenStatus, strengster, veraltet } from '../kennzahlen.js';
import { aufbauText, koeniginFarbe } from '../beute.js';
import { Beutenbild } from './beutenbild.js';
import { Zustand } from './komponenten.js';

const RICHTUNG = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
const KENNZAHLEN = [['gewicht', 'Gewicht'], ['bilanz', 'Tagesbilanz'], ['durchsicht', 'Kontrolle'], ['varroa', 'Milbenfall'], ['aufgaben', 'Aufgaben']];
const SORTIERUNG = [['platz', 'Platz am Stand'], ['name', 'Name'], ['gewicht', 'Gewicht'], ['varroa', 'Milbenfall'], ['durchsicht', 'letzte Kontrolle']];

function speicher(schluessel, vorgabe) {
  try { const w = localStorage.getItem('bienenstand.' + schluessel); return w === null ? vorgabe : JSON.parse(w); } catch { return vorgabe; }
}
function merken(schluessel, wert) { try { localStorage.setItem('bienenstand.' + schluessel, JSON.stringify(wert)); } catch { /* privat */ } }

export default defineComponent({
  components: { Beutenbild, Zustand },
  props: { route: Object },
  emits: ['fehler'],
  data: () => ({ staende: [], meldungen: [], laden: true, fehler: '', ansicht: speicher('ansicht', 'kacheln'),
                 sortierung: speicher('sortierung', 'platz'), kennzahlen: speicher('kennzahlen', KENNZAHLEN.map(([k]) => k)),
                 KENNZAHLEN, SORTIERUNG }),
  template: `
    <section>
      <div class="kopfzeile"><h1>Bienenstand</h1>
        <div class="zeile steuerung">
          <span class="segmente" role="group" aria-label="Ansicht">
            <button :class="{ aktiv: ansicht === 'stand' }" @click="setze('ansicht', 'stand')">Stand</button>
            <button :class="{ aktiv: ansicht === 'kacheln' }" @click="setze('ansicht', 'kacheln')">Kacheln</button>
            <button :class="{ aktiv: ansicht === 'liste' }" @click="setze('ansicht', 'liste')">Liste</button></span>
          <label class="klein">Sortieren <select :value="sortierung" @change="setze('sortierung', $event.target.value)" aria-label="Sortierung">
            <option v-for="[k, t] in SORTIERUNG" :key="k" :value="k">{{ t }}</option></select></label>
          <details class="kennzahlwahl"><summary class="klein">Kennzahlen</summary>
            <label v-for="[k, t] in KENNZAHLEN" :key="k" class="klein"><input type="checkbox" :checked="kennzahlen.includes(k)" @change="kennzahl(k)"> {{ t }}</label></details>
        </div></div>
      <Zustand :laden="laden" :fehler="fehler" />
      <p v-if="meldungen.length" class="klein technik-hinweis">Technik: <a href="#/datenquellen">{{ meldungen.join(' · ') }}</a></p>
      <p v-if="!laden && !fehler && !staende.length" class="leer">
        Noch keine Stände angelegt. Sobald Stände, Völker und Geräte in den Stammdaten stehen und der Importer läuft, erscheinen sie hier.
      </p>
      <article v-for="s in staende" :key="s.id" class="stand">
        <header><h2>{{ s.name }}</h2><span class="klein">{{ s.voelker.length }} {{ s.voelker.length === 1 ? 'Volk' : 'Völker' }}</span>
          <a v-if="s.voelker.length" class="rechts" :href="'#/kontrolle?stand=' + s.id">Kontrolle</a><a :class="{ rechts: !s.voelker.length }" :href="'#/stand/' + s.id + '/umwelt' + abfrage">Umwelt</a></header>

        <div class="standleiste" v-if="leiste(s).length">
          <a v-for="w in leiste(s)" :key="w.titel" :href="'#/stand/' + s.id + '/umwelt' + abfrage" class="wert-kurz" :title="w.zeit ? 'Stand ' + zeitText(w.zeit) : ''">
            <span class="klein">{{ w.titel }}</span><strong>{{ w.wert }}</strong><span v-if="w.unter" class="klein">{{ w.unter }}</span></a>
        </div>
        <p v-else class="leer klein">Keine aktuellen Umweltwerte (Wetterstation oder Bodensonde ohne Meldung in den letzten 3 Stunden).</p>

        <div v-if="handlungsbedarf(s).length" class="handlungsbedarf">
          <h3>Handlungsbedarf</h3>
          <ul><li v-for="h in handlungsbedarf(s)" :key="h.schluessel"><span class="chip" :class="h.stufe">{{ h.art }}</span><span><template v-for="(x, n) in h.voelker" :key="x.id">{{ n ? ', ' : '' }}<a :href="'#/volk/' + x.id + abfrage">{{ x.name }}</a>{{ x.zusatz ? ' (' + x.zusatz + ')' : '' }}</template>{{ h.text ? ': ' + h.text : '' }}</span></li></ul>
        </div>

        <p v-if="!s.voelker.length" class="leer">Keine Völker an diesem Stand.</p>
        <div v-else-if="ansicht === 'stand'" class="standreihe">
          <a v-for="v in sortiert(s.voelker)" :key="v.id" :href="'#/volk/' + v.id + abfrage" class="standplatz" :title="v.name + ': ' + beutenText(v)">
            <Beutenbild :beute="v.beute" :koenigin="v.koenigin" />
            <span class="balkenholz"></span>
            <span class="platztext"><span class="platzname">{{ v.name }}</span>
              <span v-if="kennzahlen.includes('gewicht') && v.messquellen" class="zahl klein">{{ zahl(v.gewicht_kg, 1) }} kg</span>
              <span class="ampel" role="img" :aria-label="ampelText(v)" :title="ampelText(v)"><i :class="kontrollPunkt(v)"></i><i :class="technik(v)[0]"></i></span></span>
          </a>
        </div>
        <p v-if="ansicht === 'stand' && s.voelker.length" class="klein standlegende">Punkte: Kontrolle (mit Milbenfall), Messung. <span class="ampel"><i class="ok"></i></span> in Ordnung <span class="ampel"><i class="warn"></i></span> beachten <span class="ampel"><i class="rot"></i></span> dringend <span class="ampel"><i></i></span> keine Angabe</p>
        <div v-if="s.voelker.length && ansicht === 'kacheln'" class="kacheln">
          <div v-for="v in sortiert(s.voelker)" :key="v.id" class="kachel volkkachel" :class="{ veraltet: technik(v)[0] === 'warn' }">
            <div class="kachelkopf"><a class="kachelziel" :href="'#/volk/' + v.id + abfrage"><strong>{{ v.name }}</strong></a>
              <a v-if="v.beute" :href="'#/volk/' + v.id + '/beute'" class="knopf" :aria-label="v.name + ': Beute gestalten'" title="Zargen, Farben und Format">Beute</a></div>
            <div class="kachelleib" :class="{ breit: (v.beute?.rahmen || 0) > 14 }">
              <div class="kachelbeute"><Beutenbild :beute="v.beute" :koenigin="v.koenigin" /></div>
              <div class="kachelwerte">
                <span v-if="kennzahlen.includes('gewicht') && v.messquellen" class="gross">{{ zahl(v.gewicht_kg, 1) }} kg</span>
                <span v-if="kennzahlen.includes('bilanz') && v.tagesbilanz" class="klein">
                  {{ v.tagesbilanz.bilanz_kg >= 0 ? '+' : '' }}{{ zahl(v.tagesbilanz.bilanz_kg, 2) }} kg am {{ tag(v.tagesbilanz.tag) }}
                  <em v-if="v.tagesbilanz.mit_eingriff" title="Maßnahme an diesem Tag: Sprung nicht biologisch deuten">Eingriff</em></span>
                <div class="status">
                  <span v-if="kennzahlen.includes('durchsicht')" class="chip" :class="kontrolle(v)[0]" :title="v.kontrolle?.notiz || 'letzte Kontrolle, Zählung oder Durchsicht'">{{ kontrolle(v)[1] }}</span>
                  <span class="chip" :class="technik(v)[0]" title="Technik: Messquelle">{{ technik(v)[1] }}</span>
                  <span v-if="kennzahlen.includes('varroa')" class="chip" :class="varroa(v.varroa)[0]" title="Milbenfall: letzte Windelzählung (Einordnung vereinfacht nach LWG)">{{ varroa(v.varroa)[1] }}</span>
                </div>
              </div>
            </div>
            <span class="klein">{{ beutenText(v) }}<template v-if="v.koenigin"> · Königin {{ [v.koenigin.farbe, v.koenigin.jahrgang].filter(Boolean).join(' ') }}</template></span>
            <span v-if="kennzahlen.includes('aufgaben') && v.aufgaben_offen.length" class="klein" :class="{ warnung: v.aufgaben_faellig }">
              {{ v.aufgaben_offen.length }} Aufgabe(n), nächste {{ datum(v.aufgaben_offen[0].faellig_am) }}</span>
          </div>
        </div>
        <div v-if="s.voelker.length && ansicht === 'liste'" style="overflow-x: auto"><table class="tabelle volkliste">
          <thead><tr><th>Volk</th><th colspan="2">Beute</th><th>Königin</th>
            <th v-if="kennzahlen.includes('gewicht')" class="zahl">Gewicht</th><th v-if="kennzahlen.includes('bilanz')" class="zahl">Tagesbilanz</th>
            <th v-if="kennzahlen.includes('durchsicht')">Kontrolle</th><th>Technik</th><th v-if="kennzahlen.includes('varroa')">Milbenfall</th><th v-if="kennzahlen.includes('aufgaben')">Aufgaben</th></tr></thead>
          <tbody><tr v-for="v in sortiert(s.voelker)" :key="v.id">
            <td><a :href="'#/volk/' + v.id + abfrage">{{ v.name }}</a></td><td><a v-if="v.beute" :href="'#/volk/' + v.id + '/beute'" title="Beute gestalten"><Beutenbild :beute="v.beute" :mass="0.45" /></a></td><td class="beutentext">{{ beutenText(v) }}</td>
            <td><span v-if="v.koenigin" class="punkt" :style="{ background: koeniginFarbe(v.koenigin) }"></span> {{ v.koenigin ? (v.koenigin.farbe || '') + ' ' + (v.koenigin.jahrgang || '') : '–' }}</td>
            <td v-if="kennzahlen.includes('gewicht')" class="zahl">{{ v.messquellen ? zahl(v.gewicht_kg, 1) + ' kg' : '–' }}</td>
            <td v-if="kennzahlen.includes('bilanz')" class="zahl">{{ v.tagesbilanz ? (v.tagesbilanz.bilanz_kg >= 0 ? '+' : '') + zahl(v.tagesbilanz.bilanz_kg, 2) : '–' }}</td>
            <td v-if="kennzahlen.includes('durchsicht')"><span class="chip" :class="kontrolle(v)[0]">{{ kontrolle(v)[1] }}</span></td>
            <td><span class="chip" :class="technik(v)[0]">{{ technik(v)[1] }}</span></td>
            <td v-if="kennzahlen.includes('varroa')"><span class="chip" :class="varroa(v.varroa)[0]">{{ varroa(v.varroa)[1] }}</span></td>
            <td v-if="kennzahlen.includes('aufgaben')">{{ v.aufgaben_offen.length ? v.aufgaben_offen.length + ', nächste ' + datum(v.aufgaben_offen[0].faellig_am) : '–' }}</td>
          </tr></tbody>
        </table></div>
      </article>
    </section>`,
  computed: {
    abfrage() { return this.route.query.zeit ? '?bis=' + encodeURIComponent(this.route.query.zeit) : ''; },
    bezug() { return this.route.query.zeit ? Date.parse(this.route.query.zeit) : Date.now(); },
  },
  methods: {
    zahl, zeitText,
    setze(feld, wert) { this[feld] = wert; merken(feld, wert); },
    kennzahl(k) { this.setze('kennzahlen', this.kennzahlen.includes(k) ? this.kennzahlen.filter((x) => x !== k) : [...this.kennzahlen, k]); },
    tag(t) { return t.slice(8, 10) + '.' + t.slice(5, 7) + '.'; },
    datum(t) { return t ? String(t).slice(8, 10) + '.' + String(t).slice(5, 7) + '.' : '–'; },
    beutenText(v) {
      const b = v.beute;
      if (!b) return 'Beute unbekannt';
      const teile = [b.beutentyp || b.bezeichnung];
      if (aufbauText(b.zargen)) teile.push(aufbauText(b.zargen));
      if (b.rahmen) teile.push(b.rahmen + ' Rähmchen');
      return teile.filter(Boolean).join(' · ');
    },
    koeniginFarbe,
    ampelText(v) { return `${this.kontrolle(v)[1]}, ${milbenStatus(v.varroa)[1]}, ${this.technik(v)[1]}`; },
    kontrolle(v) { return kontrollStatus(v.kontrolle, this.bezug); },
    kontrollPunkt(v) { return strengster(this.kontrolle(v)[0], milbenStatus(v.varroa)[0]); },
    technik(v) {
      if (!v.messquellen) return ['grau', 'keine Messquelle'];
      return veraltet(v.letzte_messung, this.bezug) ? ['warn', 'Messung ' + (v.letzte_messung ? zeitText(v.letzte_messung).slice(0, 6) : 'fehlt')] : ['ok', 'Messung aktuell'];
    },
    varroa: milbenStatus,
    sortiert(voelker) {
      const s = this.sortierung, w = (v) => ({ name: v.name, gewicht: -(v.gewicht_kg ?? -1e9), varroa: -(v.varroa?.milben_pro_tag ?? -1),
        durchsicht: v.kontrolle?.zeit ? Date.parse(v.kontrolle.zeit) : 0, platz: v.platz ?? 1e9 })[s];
      return [...voelker].sort((a, b) => (w(a) < w(b) ? -1 : w(a) > w(b) ? 1 : a.name.localeCompare(b.name, 'de', { numeric: true })));
    },
    // Standleiste: kurze Werte aus api/staende (umwelt.werte); Boden je Tiefe
    leiste(s) {
      const u = s.umwelt || {}, werte = u.werte || [];
      const finde = (code, f = () => true) => werte.find((w) => w.messgroesse === code && f(w));
      const aus = [];
      const t = finde('temperatur', (w) => w.zone !== 'boden'), h = finde('feuchte');
      if (t) aus.push({ titel: 'Luft', wert: zahl(t.wert, 1) + ' °C', unter: h ? zahl(h.wert, 0) + ' % Feuchte' : '', zeit: t.zeit });
      const p = finde('luftdruck');
      if (p) {
        const d = u.druck_vor_3h !== null && u.druck_vor_3h !== undefined ? p.wert - u.druck_vor_3h : null;
        aus.push({ titel: 'Luftdruck', wert: zahl(p.wert, 0) + ' hPa',
                   unter: d === null ? '' : (d > 1 ? '↗ steigt' : d < -1 ? '↘ fällt' : '→ gleich') + ' (3 h: ' + (d >= 0 ? '+' : '') + zahl(d, 1) + ')', zeit: p.zeit });
      }
      const wi = finde('wind'), b = finde('windboe'), r = finde('windrichtung');
      if (wi) aus.push({ titel: 'Wind', wert: zahl(wi.wert, 1) + ' m/s', zeit: wi.zeit,
                         unter: [r ? 'aus ' + RICHTUNG[Math.round(((r.wert % 360) + 360) % 360 / 45) % 8] : '', b ? 'Böe ' + zahl(b.wert, 1) : ''].filter(Boolean).join(' · ') });
      if (u.regen_heute !== null && u.regen_heute !== undefined) aus.push({ titel: 'Regen', wert: zahl(u.regen_heute, 1) + ' mm heute', unter: zahl(u.regen_24h, 1) + ' mm in 24 h' });
      for (const w of werte.filter((x) => x.messgroesse === 'temperatur' && x.zone === 'boden').sort((a, c) => (a.tiefe_cm ?? 0) - (c.tiefe_cm ?? 0)))
        aus.push({ titel: 'Boden ' + (w.tiefe_cm !== null ? zahl(w.tiefe_cm, 0) + ' cm' : (w.bezeichnung || '')), wert: zahl(w.wert, 1) + ' °C', zeit: w.zeit });
      return aus;
    },
    // Handlungsbedarf: „braucht Aufmerksamkeit“, Eindruck nicht gut, hoher Milbenfall, fällige Aufgaben, Messquelle ohne aktuelle Messung
    handlungsbedarf(s) {
      const heute = new Date(this.bezug).toISOString().slice(0, 10), aus = [];
      for (const v of s.voelker) {
        for (const a of v.aufgaben_offen) if (String(a.faellig_am) <= heute) aus.push({ stufe: 'warn', art: 'Aufgabe', volk: v, text: `${a.text} (fällig ${this.datum(a.faellig_am)})` });
        const k = v.kontrolle;
        if (k?.aufmerksamkeit || (k?.eindruck && k.eindruck < 3)) aus.push({ stufe: this.kontrolle(v)[0], art: 'Kontrolle', volk: v, zusatz: zeitText(k.urteil_zeit).slice(0, 6),
          text: [k.aufmerksamkeit ? 'braucht Aufmerksamkeit' : EINDRUCK[k.eindruck][1], (k.notiz || '').split('\n')[0].slice(0, 90)].filter(Boolean).join(' – ') });
        const [st, txt] = milbenStatus(v.varroa);
        if (st === 'rot') aus.push({ stufe: 'rot', art: 'Kontrolle', volk: v, text: 'hoher Milbenfall', zusatz: `${txt} am ${zeitText(v.varroa.bis).slice(0, 6)}` });
        const [tk, ttxt] = this.technik(v);
        if (tk === 'warn') aus.push({ stufe: 'warn', art: 'Technik', volk: v, text: 'keine aktuelle Messung', zusatz: 'letzte ' + ttxt.replace('Messung ', '') });
      }
      return handlungsGruppen(aus);
    },
  },
  async mounted() {
    try {
      const [staende, p] = await Promise.all([holen('staende', { zeit: this.route.query.zeit }), holen('pruefungen')]);
      this.staende = staende;
      const n = (zahl, eins, mehr) => (zahl ? [`${zahl} ${zahl === 1 ? eins : mehr}`] : []);
      this.meldungen = [...n(p.geraete_ohne_ziel.length, 'Gerät ohne Zuordnung', 'Geräte ohne Zuordnung'),
                        ...n(p.unbenannt.length, 'unbenanntes Feld', 'unbenannte Felder'),
                        ...n(p.zuordnung.length, 'Auffälligkeit bei Zuordnungen', 'Auffälligkeiten bei Zuordnungen')];
    } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laden = false; }
  },
});
