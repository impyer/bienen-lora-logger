// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Beute gestalten (#/volk/<id>/beute), Vorbild BEEP: Zargen hinzufügen, ziehen, färben, entfernen; Typ, Farbe, Rähmchen, Maße.
// Umbau gilt ab einem Zeitpunkt und steht als Maßnahme in der Stockkarte; „berichtigen“ ändert nur die Angabe.
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen, senden } from '../api.js';
import { jetztOrtszeit, ortszeitNachUtc, zeitText } from '../diagramm.js';
import { ARTEN, MAX_ZARGEN, PALETTE, STANDARDFARBE, VORLAGEN, aufbauText, einfuegen, istUmbau, verschieben, zargenFarbe } from '../beute.js';
import { Beutenbild } from './beutenbild.js';
import { Zustand } from './komponenten.js';

const MASSE = [['zarge_breite_cm', 'Breite'], ['zarge_tiefe_cm', 'Tiefe'], ['zarge_hoehe_cm', 'Höhe']];
const RMASSE = [['raehmchen_breite_cm', 'Breite'], ['raehmchen_hoehe_cm', 'Höhe']];
const kopie = (x) => JSON.parse(JSON.stringify(x));

const Farbwahl = defineComponent({
  props: { wert: String, name: String },
  emits: ['wahl'],
  template: `
    <div class="farbwahl" role="group" :aria-label="name">
      <button v-for="[f, n] in palette" :key="f" type="button" class="farbfeld" :class="{ gewaehlt: f === wert }" :style="{ background: f }" :title="n" :aria-label="n" :aria-pressed="f === wert" @click="$emit('wahl', f)"></button>
      <label class="farbfeld eigene" title="eigene Farbe"><input type="color" :value="wert || standard" :aria-label="name + ', eigene Farbe'" @input="$emit('wahl', $event.target.value.toLowerCase())"><span aria-hidden="true">+</span></label>
    </div>`,
  setup() { return { palette: PALETTE, standard: STANDARDFARBE }; },
});

export default defineComponent({
  components: { Beutenbild, Farbwahl, Zustand },
  props: { route: Object, id: Number },
  emits: ['fehler'],
  data: () => ({ d: null, neu: null, i: -1, laden: true, fehler: '', meldung: '', art: 'umbau', ab: jetztOrtszeit(), abGewaehlt: false, laeuft: false,
                 arten: ARTEN, masse: MASSE, rmasse: RMASSE, vorlagen: VORLAGEN, maxZargen: MAX_ZARGEN }),
  template: `
    <section class="aufbau">
      <p class="klein"><a :href="'#/volk/' + id">← {{ d ? d.volk.name : 'Volk' }}</a> · <a href="#/">Bienenstand</a></p>
      <h1>Beute gestalten <small v-if="d">{{ d.volk.name }}</small></h1>
      <Zustand :laden="laden" :fehler="d ? '' : fehler" />
      <form v-if="neu" class="aufbauraster" @submit.prevent="speichern">
        <div class="karte">
          <h2>Aufbau</h2>
          <div class="werkbank">
            <div class="vorrat"><span class="klein">Hinzufügen</span>
              <button v-for="(name, a) in arten" :key="a" type="button" :disabled="!moeglich(a)" @click="dazu(a)">
                <Beutenbild :beute="{ rahmen: 6, farbe: neu.farbe, zargen: [{ art: a, farbe: null }] }" :mass="0.7" aria-hidden="true" /><span>{{ name }}</span></button>
            </div>
            <div class="buehne" ref="buehne">
              <Beutenbild :beute="neu" :mass="mass" :gewaehlt="i" waehlbar @zarge="ziehen" />
              <div class="boden"></div>
              <p class="klein">{{ text(neu.zargen) || 'noch leer' }}{{ neu.rahmen ? ' · ' + neu.rahmen + ' Rähmchen je Zarge' : '' }}</p>
              <p class="klein leise">Zarge antippen zum Färben, ziehen zum Umstellen</p>
            </div>
          </div>
          <ol class="zargenliste" aria-label="Zargen von oben nach unten">
            <li v-for="(z, n) in neu.zargen" :key="n" :class="{ gewaehlt: n === i }">
              <button type="button" class="zargenname" :aria-pressed="n === i" @click="i = n === i ? -1 : n"><i :style="{ background: zargenFarbe(z, neu) }"></i>{{ arten[z.art] }}</button>
              <button type="button" :disabled="!kann(n, -1)" :aria-label="arten[z.art] + ' nach oben'" title="nach oben" @click="um(n, -1)">↑</button>
              <button type="button" :disabled="!kann(n, 1)" :aria-label="arten[z.art] + ' nach unten'" title="nach unten" @click="um(n, 1)">↓</button>
              <button type="button" class="weg" :aria-label="arten[z.art] + ' entfernen'" title="entfernen" @click="weg(n)">✕</button>
              <div v-if="n === i" class="zargenfarbe">
                <Farbwahl :wert="z.farbe" :name="'Farbe ' + arten[z.art]" @wahl="z.farbe = $event" />
                <button v-if="z.farbe" type="button" class="link" @click="z.farbe = null">{{ z.art === 'gitter' ? 'grau' : 'wie die Beute' }}</button></div>
            </li></ol>
        </div>

        <div class="karte">
          <h2>Farbe und Format</h2>
          <div class="feld"><span>Farbe der Beute</span>
            <Farbwahl :wert="neu.farbe || standard" name="Farbe der Beute" @wahl="neu.farbe = $event" />
            <button v-if="neu.zargen.some((z) => z.farbe)" type="button" class="link" @click="neu.zargen.forEach((z) => z.farbe = null)">alle Zargen in dieser Farbe</button></div>
          <label class="feld"><span>Bezeichnung</span><input v-model.trim="neu.bezeichnung" required maxlength="80"></label>
          <label class="feld"><span>Beutentyp</span><input v-model.trim="neu.beutentyp" maxlength="80" list="beutentypen" placeholder="z. B. Segeberger 1,5"></label>
          <datalist id="beutentypen"><option v-for="v in vorlagen" :key="v.name" :value="v.name" /></datalist>
          <div class="feld"><span>Maße übernehmen</span><div class="zeile"><button v-for="v in vorlagen" :key="v.name" type="button" @click="vorlage(v)">{{ v.name }}</button></div></div>
          <label class="feld"><span>Rähmchen je Zarge</span><input type="number" min="1" max="40" step="1" v-model.number="neu.rahmen" aria-label="Rähmchen je Zarge"></label>
          <fieldset class="masse"><legend>Brutzarge außen (cm)</legend>
            <label v-for="[k, t] in masse" :key="k">{{ t }}<input type="number" min="0.1" max="300" step="0.1" v-model.number="neu[k]" :aria-label="'Brutzarge ' + t"></label></fieldset>
          <fieldset class="masse"><legend>Rähmchen (cm)</legend>
            <label v-for="[k, t] in rmasse" :key="k">{{ t }}<input type="number" min="0.1" max="300" step="0.1" v-model.number="neu[k]" :aria-label="'Rähmchen ' + t"></label></fieldset>
          <p class="klein">Die Rähmchenzahl bestimmt die Breite im Bild, die Höhe der Brutzarge ihre Höhe.</p>
        </div>

        <div class="karte speichern">
          <fieldset v-if="umbau"><legend>Was hat sich geändert?</legend>
            <label><input type="radio" value="umbau" v-model="art"> Umgebaut am
              <input type="datetime-local" v-model="ab" :disabled="art !== 'umbau'" @input="abGewaehlt = true" aria-label="Zeitpunkt des Umbaus">
              <small class="klein">wird als Maßnahme in die Stockkarte eingetragen</small></label>
            <label><input type="radio" value="berichtigen" v-model="art"> Angabe war falsch, nur berichtigen
              <small class="klein">gilt seit {{ d.beute.von ? zeitText(d.beute.von) : 'Beginn' }}, kein Eintrag</small></label></fieldset>
          <p v-if="fehler" class="fehler" role="alert">{{ fehler }}</p>
          <p v-if="meldung && !geaendert" class="ok" role="status">{{ meldung }}</p>
          <div class="zeile"><button type="submit" class="haupt" :disabled="!geaendert || laeuft || !neu.zargen.length">Speichern</button>
            <button type="button" :disabled="!geaendert || laeuft" @click="zurueck">Verwerfen</button>
            <span v-if="geaendert" class="klein">nicht gespeichert</span></div>
        </div>
      </form>

      <div v-if="d && d.verlauf.length > 1" class="karte">
        <h2>Bisheriger Aufbau</h2>
        <ul class="verlauf"><li v-for="v in d.verlauf" :key="v.konfiguration_id + '|' + v.von"><Beutenbild :beute="v" :mass="0.55" />
          <span class="klein">{{ v.bis ? (v.von ? tag(v.von) + ' bis ' : 'bis ') + tag(v.bis) : 'seit ' + tag(v.von) }}</span><span class="klein">{{ text(v.zargen) || 'Aufbau unbekannt' }}</span><span v-if="v.beute_id !== d.beute.beute_id" class="klein">{{ v.bezeichnung }}</span></li></ul>
      </div>
    </section>`,
  computed: {
    standard() { return STANDARDFARBE; },
    // große Beuten verkleinern, damit sie auch am Handy auf die Bühne passen
    mass() { return Math.min(1.7, 200 / (Math.min(this.neu.rahmen || 10, 30) * 6 + 40) * 1.25); },
    umbau() { return !!this.d.beute.konfiguration_id && istUmbau(this.d.beute, this.neu); },
    geaendert() { return JSON.stringify(this.neu) !== JSON.stringify(this.d.beute); },
  },
  methods: {
    zeitText, zargenFarbe, text: aufbauText,
    tag(t) { return t ? new Date(t).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Beginn'; },
    moeglich(a) { return this.neu.zargen.length < MAX_ZARGEN && !(a === 'futter' && this.neu.zargen[0]?.art === 'futter'); },
    dazu(a) {
      const vorher = this.neu.zargen;
      this.neu.zargen = einfuegen(vorher, a);
      this.i = this.neu.zargen.findIndex((z) => !vorher.includes(z));
    },
    weg(n) { this.neu.zargen.splice(n, 1); this.i = -1; },
    kann(n, r) { return verschieben(this.neu.zargen, n, n + r) !== this.neu.zargen; },
    um(n, r) { const z = this.neu.zargen[n]; this.neu.zargen = verschieben(this.neu.zargen, n, n + r); this.i = this.neu.zargen.indexOf(z); },
    vorlage(v) { const { name, ...rest } = v; Object.assign(this.neu, rest, { beutentyp: name }); },
    zurueck() { this.neu = kopie(this.d.beute); this.i = -1; this.fehler = ''; this.meldung = ''; },
    // Ziehen mit Maus oder Finger: Die Zarge wandert, sobald der Zeiger über der Mitte einer anderen steht
    ziehen(n, ereignis) {
      if (ereignis.button) return;
      ereignis.preventDefault();
      const start = ereignis.clientY, zuvor = this.i;
      let gezogen = false;
      this.i = n;
      const bewegen = (e) => {
        if (!gezogen && Math.abs(e.clientY - start) < 5) return;
        gezogen = true;
        const svg = this.$refs.buehne.querySelector('svg.beute').getBoundingClientRect();
        const teile = [...this.$refs.buehne.querySelectorAll('[data-zarge]')].map((g) => g.lastElementChild && g.querySelector('rect:not([fill="transparent"])').getBoundingClientRect());
        const y = Math.min(Math.max(e.clientY, svg.top), svg.bottom);
        const mitte = (r) => r.top + r.height / 2;
        let ziel = this.i;
        while (ziel > 0 && y < mitte(teile[ziel - 1])) ziel--;
        while (ziel < teile.length - 1 && y > mitte(teile[ziel + 1])) ziel++;
        if (ziel !== this.i) { const z = this.neu.zargen[this.i]; this.neu.zargen = verschieben(this.neu.zargen, this.i, ziel); this.i = this.neu.zargen.indexOf(z); }
      };
      const ende = () => {
        window.removeEventListener('pointermove', bewegen); window.removeEventListener('pointerup', ende); window.removeEventListener('pointercancel', ende);
        if (!gezogen && zuvor === n) this.i = -1;                       // zweites Antippen hebt die Wahl auf
      };
      window.addEventListener('pointermove', bewegen); window.addEventListener('pointerup', ende); window.addEventListener('pointercancel', ende);
    },
    async holen_() {
      this.d = await holen(`verwaltung/voelker/${this.id}/beute`);
      this.neu = kopie(this.d.beute); this.i = -1;
    },
    async speichern() {
      const zeit = this.umbau && this.art === 'umbau' && this.abGewaehlt ? ortszeitNachUtc(this.ab) : new Date().toISOString();
      if (!zeit) { this.fehler = 'Diese Uhrzeit gibt es nicht (Zeitumstellung) oder sie ist unvollständig.'; return; }
      this.laeuft = true; this.fehler = '';
      const zahl = (w) => (w === '' || w === null || w === undefined ? null : w);
      try {
        const n = this.neu;
        const a = await senden(`verwaltung/beuten/${n.beute_id}/aufbau`, {
          zeit, berichtigen: this.umbau && this.art === 'berichtigen', bezeichnung: n.bezeichnung, beutentyp: n.beutentyp || null, farbe: n.farbe, rahmen: zahl(n.rahmen),
          ...Object.fromEntries([...MASSE, ...RMASSE].map(([k]) => [k, zahl(n[k])])), zargen: n.zargen }, 'PUT');
        await this.holen_();
        this.art = 'umbau'; this.abGewaehlt = false; this.ab = jetztOrtszeit();
        this.meldung = a.massnahme_id ? 'Umbau gespeichert und in die Stockkarte eingetragen.' : 'Gespeichert.';
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laeuft = false; }
    },
  },
  async mounted() {
    try { await this.holen_(); } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laden = false; }
  },
});
