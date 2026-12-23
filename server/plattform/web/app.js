// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Oberfläche der Bienen-Plattform (Phase B lesend, Phase C Stammdaten und Stockkarte). Hash-Router ohne Build-Schritt:
//   #/                      Übersicht (?zeit= Bezugszeitpunkt, ISO)
//   #/volk/<id>             Volk-Cockpit (?tage=14&bis=ISO)
//   #/volk/<id>/beute       Beute gestalten: Zargen, Farben, Format (Vorbild BEEP)
//   #/stand/<id>/umwelt     Umwelt eines Stands
//   #/datenquellen          unbenannte Felder, Zuordnungen, Import
//   #/verwaltung            Stammdaten pflegen: Stände, Völker, Beuten, Geräte, Kanäle (Phase C, Teil 1)
//   #/stockkarte            Durchsicht, Maßnahme, Varroa, Aufgabe erfassen und bearbeiten (Phase C, Teil 2)
//   #/kontrolle             Völkerkontrolle: Rundgang über alle Völker auf einem Blatt (?stand=1)
//   #/checklisten           Checklisten gestalten (Vorbild BEEP)
//   #/analysen              Messwerte frei wählen und überlagern (seiten/auswerten.js)
//   #/analysen?ansicht=gewicht  Gewichtsvergleich (Nachtmedian, Tagesbilanz, Summen; Vorbild beelogger)
import { createApp, defineComponent, reactive } from './vendor/vue.esm-browser.prod.js';
import { NichtAngemeldet, anmeldungAnfordernSetzen, csrfSetzen, holen, senden, standPruefen } from './api.js';
import Anmelden from './seiten/anmelden.js';
import Datenquellen from './seiten/datenquellen.js';
import Analysen from './seiten/analysen.js';
import Aufbau from './seiten/aufbau.js';
import Auswerten from './seiten/auswerten.js';
import Checklisten from './seiten/checklisten.js';
import Kontrolle from './seiten/kontrolle.js';
import Uebersicht from './seiten/uebersicht.js';
import Stockkarte from './seiten/stockkarte.js';
import Verwaltung from './seiten/verwaltung.js';
import Umwelt from './seiten/umwelt.js';
import Volk from './seiten/volk.js';

function routeLesen() {
  const [pfad, abfrage = ''] = (location.hash.replace(/^#/, '') || '/').split('?');
  return { pfad, query: Object.fromEntries(new URLSearchParams(abfrage)), schluessel: location.hash };
}

const route = reactive(routeLesen());
const NAVIGATION = [['/', 'Bienenstand'], ['/kontrolle', 'Kontrolle'], ['/analysen', 'Analysen & Vergleich'], ['/stockkarte', 'Stockkarte'],
                    ['/datenquellen', 'Datenquellen'], ['/verwaltung', 'Verwaltung']];
window.addEventListener('hashchange', () => Object.assign(route, routeLesen()));

const Wurzel = defineComponent({
  components: { Analysen, Anmelden, Aufbau, Auswerten, Checklisten, Datenquellen, Kontrolle, Stockkarte, Uebersicht, Umwelt, Verwaltung, Volk },
  data: () => ({ route, angemeldet: null, navigation: NAVIGATION, standHinweis: null, wartende: [] }),
  template: `
    <header class="kopf">
      <a href="#/" class="marke"><svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="1.8"/></svg>Bienenlogger</a>
      <nav v-if="angemeldet" aria-label="Hauptnavigation">
        <a v-for="[ziel, text] in navigation" :key="ziel" :href="'#' + ziel" :class="{ aktiv: aktiv(ziel) }">{{ text }}</a>
        <button class="link rechts" @click="abmelden">Abmelden</button>
      </nav>
    </header>
    <main>
      <p v-if="standHinweis" class="warnung" role="alert">{{ standHinweis }}</p>
      <p v-if="angemeldet === null" class="hinweis">Lädt …</p>
      <Anmelden v-else-if="!angemeldet" @angemeldet="sitzungLaden" />
      <component v-else :is="seite.komponente" v-bind="seite.props" :key="seite.schluessel || route.schluessel" :route="route"
                 @fehler="fehler" @navigieren="navigieren" />
    </main>
    <div v-if="wartende.length" class="ueberlagerung" role="dialog" aria-modal="true" aria-labelledby="ablauf-titel">
      <div class="karte">
        <p id="ablauf-titel"><strong>Sitzung abgelaufen.</strong> Nach der Anmeldung wird die Aktion wiederholt; Eingaben bleiben erhalten.</p>
        <Anmelden @angemeldet="wiederAngemeldet" />
        <button class="link" @click="abbrechen">Abbrechen</button>
      </div>
    </div>`,
  computed: {
    seite() {
      const p = this.route.pfad;
      let m;
      if ((m = p.match(/^\/volk\/(\d+)$/))) return { komponente: 'Volk', props: { id: Number(m[1]) } };
      if ((m = p.match(/^\/volk\/(\d+)\/beute$/))) return { komponente: 'Aufbau', props: { id: Number(m[1]) } };
      if ((m = p.match(/^\/stand\/(\d+)\/umwelt$/))) return { komponente: 'Umwelt', props: { id: Number(m[1]) } };
      if (p === '/datenquellen') return { komponente: 'Datenquellen', props: {} };
      if (p === '/verwaltung') return { komponente: 'Verwaltung', props: {} };
      if (p === '/checklisten') return { komponente: 'Checklisten', props: {} };
      if (p === '/kontrolle') return { komponente: 'Kontrolle', props: {} };
      if (p === '/stockkarte') return { komponente: 'Stockkarte', props: {} };
      if (p === '/analysen' && this.route.query.ansicht === 'gewicht') return { komponente: 'Analysen', props: {} };
      // bleibt beim Ändern der Auswahl stehen und lädt selbst nach, sonst flackert die Seite bei jedem Häkchen
      if (p === '/analysen') return { komponente: 'Auswerten', props: {}, schluessel: 'auswerten' };
      return { komponente: 'Uebersicht', props: {} };
    },
  },
  methods: {
    aktiv(ziel) { const p = this.route.pfad; return ziel === '/' ? (p === '/' || p.startsWith('/volk/') || p.startsWith('/stand/')) : p.startsWith(ziel) || (ziel === '/stockkarte' && p === '/checklisten'); },
    fehler(e) { if (e instanceof NichtAngemeldet) this.angemeldet = false; },
    navigieren(q) {
      const neu = { ...this.route.query, ...q };
      Object.keys(neu).forEach((k) => (neu[k] === '' || neu[k] === undefined) && delete neu[k]);
      location.hash = this.route.pfad + (Object.keys(neu).length ? '?' + new URLSearchParams(neu) : '');
    },
    async abmelden() {
      try { await senden('abmelden', {}); } catch { /* Sitzung war schon abgelaufen */ }
      csrfSetzen(''); this.angemeldet = false;
    },
    // Von api.js bei 401 während der Arbeit: Anmeldung über der Seite, danach die Anfrage wiederholen
    anmeldungAbwarten() {
      if (this.angemeldet !== true) return Promise.reject(new NichtAngemeldet());
      return new Promise((ok, nein) => this.wartende.push([ok, nein]));
    },
    async wiederAngemeldet() {
      try { csrfSetzen((await holen('sitzung')).csrf); } catch { /* bleibt beim alten Token */ }
      this.wartende.splice(0).forEach(([ok]) => ok());
    },
    abbrechen() { this.wartende.splice(0).forEach(([, nein]) => nein(new NichtAngemeldet())); this.angemeldet = false; },
    async sitzungLaden() {
      try { csrfSetzen((await holen('sitzung')).csrf); this.angemeldet = true; } catch { this.angemeldet = false; }
    },
  },
  async mounted() {
    anmeldungAnfordernSetzen(() => this.anmeldungAbwarten());
    this.sitzungLaden();
    this.standHinweis = await standPruefen();
  },
});

createApp(Wurzel).mount('#app');
