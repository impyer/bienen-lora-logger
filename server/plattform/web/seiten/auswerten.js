// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Messwerte auswerten: Völker (auch mehrerer Stände) und Messwerte frei wählen, überlagern oder als Spuren zeigen.
// Die Auswahl steht vollständig in der Adresse und lässt sich als Lesezeichen speichern:
//   #/analysen?voelker=1,2&werte=volk.gewicht.waage,rechnung.regen&tage=30&bis=ISO
//             &sicht=ueberlagert|spuren&raster=viertelstunde|stunde|tag&kennwert=min|mittel|max&relativ=1&karte=0&fehlcodes=1
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen } from '../api.js';
import { DUNKLE_REIHEN, zahl, zeitText } from '../diagramm.js';
import { vorzeichen } from '../kennzahlen.js';
import { MARKEN } from '../stapel.js';
import { MAX_ACHSEN, MAX_VOELKER, SCHNELLWAHL, achsenListe, auswahlGruppen, auswertungOptionen, darstellung, schnellwahlSchluessel,
         verzeichnis, volkFarben, wertetabelle } from '../auswertung.js';
import { Diagramm, Zeitraum, Zustand, zeitraumParameter } from './komponenten.js';

export const AnalyseReiter = defineComponent({
  props: { aktiv: String, route: Object },
  template: `
    <nav class="reiter analysereiter" aria-label="Art der Analyse">
      <a :href="ziel('')" :class="{ aktiv: aktiv === 'werte' }" :aria-current="aktiv === 'werte' ? 'page' : null">Messwerte auswerten</a>
      <a :href="ziel('gewicht')" :class="{ aktiv: aktiv === 'gewicht' }" :aria-current="aktiv === 'gewicht' ? 'page' : null">Gewichtsvergleich</a>
    </nav>`,
  methods: {
    ziel(ansicht) {                            // Völker und Zeitraum bleiben beim Wechsel erhalten
      const { voelker, tage, bis } = this.route.query;
      const q = new URLSearchParams(Object.entries({ ansicht, voelker, tage, bis }).filter(([, w]) => w));
      return '#/analysen' + (q.toString() ? '?' + q : '');
    },
  },
});

const liste = (text) => (text || '').split(',').filter(Boolean);

export default defineComponent({
  components: { AnalyseReiter, Diagramm, Zeitraum, Zustand },
  props: { route: Object },
  emits: ['fehler', 'navigieren'],
  data: () => ({ angebot: null, katalog: [], daten: null, ereignisse: {}, laden: true, rechnet: false, fehler: '', lauf: 0, meldung: '',
                 schnellwahl: SCHNELLWAHL, maxAchsen: MAX_ACHSEN, schmal: window.matchMedia('(max-width: 980px)').matches }),
  template: `
    <section>
      <h1>Analysen & Vergleich</h1>
      <AnalyseReiter aktiv="werte" :route="route" />
      <Zustand :laden="laden" :fehler="angebot ? '' : fehler" />
      <template v-if="angebot">
        <div class="karte auswahlleiste">
          <div v-for="s in staende" :key="s.id" class="zeile">
            <span class="klein standname">{{ s.name }}</span>
            <button v-for="v in s.voelker" :key="v.id" class="volkknopf" :class="{ gewaehlt: gewaehlt.includes(v.id) }" :aria-pressed="gewaehlt.includes(v.id)" @click="volkUmschalten(v.id)">
              <span class="farbpunkt" :style="{ background: gewaehlt.includes(v.id) ? farbe(gewaehlt.length > 1 ? farben[v.id] : '') : 'transparent' }"></span>{{ v.name }}<small v-if="v.aufgeloest_am"> aufgelöst</small></button>
          </div>
          <Zeitraum :tage="zr.tage" :bis="zr.bis" @wahl="$emit('navigieren', { tage: $event.tage, bis: $event.bis })" />
          <p v-if="meldung" class="warnung klein" role="status">{{ meldung }}</p>
        </div>

        <p v-if="!angebot.voelker.length" class="leer">In diesem Zeitraum stand kein Volk an einem Stand.</p>
        <p v-if="!angebot.groessen.length" class="hinweis leerer-zeitraum">Keine Messwerte in diesem Zeitraum.
          <template v-if="angebot.letzter_messwert">Der letzte Messwert ist vom {{ zeitText(angebot.letzter_messwert) }}.
            <button @click="$emit('navigieren', { bis: nachLetztem })">Dorthin springen</button></template></p>

        <div v-else class="cockpit">
          <div>
            <div class="karte">
              <div class="kopfzeile">
                <h2 style="margin: 0">{{ sicht === 'spuren' ? 'Spuren' : 'Überlagert' }} <small class="klein">{{ rasterText }}<template v-if="rechnet"> · lädt …</template></small></h2>
                <span class="segmente" role="group" aria-label="Darstellung">
                  <button :class="{ aktiv: sicht === 'ueberlagert' }" :disabled="achsen.length > maxAchsen" @click="$emit('navigieren', { sicht: 'ueberlagert' })">Überlagert</button>
                  <button :class="{ aktiv: sicht === 'spuren' }" @click="$emit('navigieren', { sicht: 'spuren' })">Spuren</button></span>
              </div>
              <p v-if="fehler" class="fehler" role="alert">{{ fehler }}</p>
              <p v-if="achsen.length > maxAchsen" class="klein">{{ achsen.length }} verschiedene Einheiten gewählt. Überlagern geht mit höchstens {{ maxAchsen }}, deshalb Spuren.</p>
              <p v-if="!gewaehlt.length" class="leer">Oben mindestens ein Volk wählen.</p>
              <p v-else-if="!werte.length" class="leer">In der Liste Messwerte wählen oder eine Schnellwahl nehmen.</p>
              <p v-else-if="daten && !daten.reihen.length" class="leer">Die gewählten Messwerte haben für diese Völker keine Daten im Zeitraum.</p>
              <template v-else-if="daten">
                <ul class="reihenlegende"><li v-for="z in tabelle" :key="z.schluessel"><i :style="strichStil(z)"></i>{{ z.name }}</li></ul>
                <Diagramm :optionen="optionen" :hoehe="optionen.hoehe + 'px'" name="auswertung" />
                <p v-if="marken.length" class="klein auswertung-marken"><span v-for="m in marken" :key="m[2]" class="chip"><b>{{ m[0] }}</b> {{ m[2] }}</span></p>
                <p v-if="codes" class="klein">{{ codes }} Temperaturwerte mit Sensor-Fehlercode (−127 oder 85 °C) sind {{ mitCodes ? 'enthalten' : 'ausgelassen' }}.
                  <button class="link" @click="$emit('navigieren', { fehlcodes: mitCodes ? '' : 1 })">{{ mitCodes ? 'auslassen' : 'anzeigen' }}</button></p>
              </template>
            </div>
            <div v-if="daten && tabelle.length" class="karte">
              <h2 style="margin-top: 0">Werte im Zeitraum <small class="klein">aus den Einzelwerten, nicht aus der verdichteten Kurve</small></h2>
              <div style="overflow-x: auto"><table class="tabelle wertetabelle">
                <thead><tr><th>Messwert</th><th class="zahl">kleinster</th><th class="zahl">Mittel</th><th class="zahl">größter</th><th class="zahl">Veränderung</th><th>Hinweis</th></tr></thead>
                <tbody><tr v-for="z in tabelle" :key="z.schluessel"><td>{{ z.name }} <small>{{ z.einheit }}</small></td>
                  <td class="zahl">{{ zahl(z.min, 2) }}</td><td class="zahl">{{ zahl(z.mittel, 2) }}</td><td class="zahl">{{ zahl(z.max, 2) }}</td>
                  <td class="zahl">{{ z.delta === null ? '–' : vorzeichen(z.delta) }}</td><td class="klein">{{ z.hinweis }}</td></tr></tbody></table></div>
              <p class="klein">Veränderung = letzter minus erster Punkt der Kurve, Eingriffe eingeschlossen. Keine biologische Deutung: Tracht, Wetter und Eingriffe zuerst prüfen.</p>
            </div>
          </div>

          <aside class="seitenleiste">
            <details class="karte messwahl" :open="!schmal">
              <summary><h2>Messwerte <small class="klein">{{ werte.length }} gewählt</small></h2></summary>
              <div class="schnellwahl"><button v-for="[name, muster] in schnellwahlMoeglich" :key="name" @click="$emit('navigieren', { werte: muster.join(','), sicht: '' })">{{ name }}</button></div>
              <template v-for="(gruppe, titel) in gruppen" :key="titel">
                <h3>{{ titel }}</h3>
                <label v-for="g in gruppe" :key="g.schluessel"><input type="checkbox" :value="g.schluessel" :checked="werte.includes(g.schluessel)" @change="wertUmschalten(g.schluessel)">
                  {{ g.name }} <small v-if="g.einheit" class="klein">{{ g.einheit }}</small></label>
              </template>
              <h3>Anzeige</h3>
              <label>Verdichtung <select :value="route.query.raster || ''" aria-label="Verdichtung" @change="$emit('navigieren', { raster: $event.target.value })">
                <option value="">automatisch</option><option value="viertelstunde">15 Minuten</option><option value="stunde">Stunde</option><option value="tag">Tag</option></select></label>
              <label>Kennwert <select :value="route.query.kennwert || ''" aria-label="Kennwert" @change="$emit('navigieren', { kennwert: $event.target.value })">
                <option value="">üblich</option><option value="mittel">Mittel</option><option value="min">kleinster</option><option value="max">größter</option></select></label>
              <label><input type="checkbox" :checked="relativ" @change="$emit('navigieren', { relativ: relativ ? '' : 1 })"> Gewicht als Veränderung seit Beginn</label>
              <label><input type="checkbox" :checked="mitKarte" @change="$emit('navigieren', { karte: mitKarte ? 0 : '' })"> Stockkarten-Einträge zeigen</label>
              <p class="klein">Diese Auswahl steht in der Adresse und lässt sich als Lesezeichen speichern.</p>
            </details>
          </aside>
        </div>
      </template>
    </section>`,
  computed: {
    zr() { return zeitraumParameter(this.route, 30); },
    verz() { return verzeichnis(this.katalog, this.angebot?.berechnet); },
    staende() {
      const s = new Map();
      for (const v of this.angebot.voelker) { if (!s.has(v.stand_id)) s.set(v.stand_id, { id: v.stand_id, name: v.stand, voelker: [] }); s.get(v.stand_id).voelker.push(v); }
      return [...s.values()];
    },
    // ohne Angabe: die Völker des ersten Stands, die noch bestehen (höchstens so viele, wie Farben da sind)
    gewaehlt() {
      if (!this.angebot) return [];
      const alle = this.angebot.voelker.map((v) => v.id);
      if (this.route.query.voelker !== undefined) return liste(this.route.query.voelker).map(Number).filter((i) => alle.includes(i)).slice(0, MAX_VOELKER);
      return (this.staende[0]?.voelker || []).filter((v) => !v.aufgeloest_am).slice(0, MAX_VOELKER).map((v) => v.id);
    },
    voelker() { return this.angebot.voelker.filter((v) => this.gewaehlt.includes(v.id)); },
    gruppen() { return auswahlGruppen(this.angebot.groessen, this.voelker, this.verz); },
    verfuegbar() { return Object.values(this.gruppen).flat(); },
    werte() {
      if (this.route.query.werte !== undefined) return liste(this.route.query.werte);
      return this.angebot ? schnellwahlSchluessel(SCHNELLWAHL[0][1], this.verfuegbar) : [];
    },
    schnellwahlMoeglich() { return SCHNELLWAHL.map(([n, m]) => [n, schnellwahlSchluessel(m, this.verfuegbar)]).filter(([, m]) => m.length); },
    farben() { return volkFarben(this.angebot.voelker, this.gewaehlt); },
    relativ() { return this.route.query.relativ === '1'; },
    mitKarte() { return this.route.query.karte !== '0'; },
    mitCodes() { return this.route.query.fehlcodes === '1'; },
    achsen() { return this.daten ? achsenListe(this.daten.reihen, this.verz) : []; },
    sicht() { return darstellung(this.route.query.sicht, this.achsen.length); },
    optionen() { return auswertungOptionen(this.daten, this.verz, { sicht: this.sicht, relativ: this.relativ, ereignisse: this.mitKarte ? this.ereignisse : {}, farben: this.farben }); },
    tabelle() { return this.daten ? wertetabelle(this.daten, this.verz, this.farben) : []; },
    codes() { return this.daten ? this.daten.reihen.reduce((s, r) => s + (r.fehlcodes || 0), 0) : 0; },
    marken() {
      if (!this.mitKarte || !this.daten) return [];
      const arten = new Set(this.daten.voelker.flatMap((v) => { const e = this.ereignisse[v.id] || {};
        return [...(e.durchsichten?.length ? ['durchsicht'] : []), ...(e.massnahmen || []).map((m) => m.art), ...(e.varroa?.length ? ['varroa'] : []), ...(e.volk_ereignisse || []).map((x) => x.art)]; }));
      return [...new Map(Object.entries(MARKEN).filter(([a]) => arten.has(a)).map(([, m]) => [m[2], m])).values()];
    },
    rasterText() {
      const s = this.daten?.raster_s;
      return !s ? '' : s >= 86400 ? 'ein Punkt je Tag' : s >= 3600 ? (s === 3600 ? 'ein Punkt je Stunde' : `ein Punkt je ${s / 3600} Stunden`) : `ein Punkt je ${s / 60} Minuten`;
    },
    nachLetztem() { return new Date(Math.ceil((Date.parse(this.angebot.letzter_messwert) + 1) / 3600000) * 3600000).toISOString(); },
  },
  watch: { 'route.schluessel'() { this.aktualisieren(); } },
  methods: {
    zahl, zeitText, vorzeichen,
    farbe(f) { return !f ? 'var(--text2)' : DUNKLE_REIHEN[f] ? `light-dark(${f}, ${DUNKLE_REIHEN[f]})` : f; },
    strichStil(z) { return { borderTopColor: this.farbe(z.farbe), borderTopStyle: Array.isArray(z.strich) ? 'double' : z.strich }; },
    volkUmschalten(id) {
      const neu = this.gewaehlt.includes(id) ? this.gewaehlt.filter((x) => x !== id) : [...this.gewaehlt, id];
      this.meldung = neu.length > MAX_VOELKER ? `Höchstens ${MAX_VOELKER} Völker auf einmal, damit die Farben unterscheidbar bleiben.` : '';
      if (!this.meldung) this.$emit('navigieren', { voelker: neu.length ? neu.join(',') : '0' });
    },
    wertUmschalten(s) {
      const neu = this.werte.includes(s) ? this.werte.filter((x) => x !== s) : [...this.werte, s];
      this.$emit('navigieren', { werte: neu.length ? neu.join(',') : ',' });
    },
    // Bei schnellen Klicks zählt nur die jüngste Anfrage; bis dahin bleibt das alte Diagramm stehen
    async aktualisieren() {
      const lauf = ++this.lauf, aktuell = () => lauf === this.lauf;
      const p = { von: this.zr.von, bis: this.zr.bisIso };
      this.rechnet = true;
      try {
        if (!this.angebot || this.angebotFuer !== p.von + p.bis) {
          const [angebot, katalog] = await Promise.all([holen('auswertung/auswahl', p), this.katalog.length ? this.katalog : holen('messgroessen')]);
          if (!aktuell()) return;
          this.katalog = katalog; this.angebot = angebot; this.angebotFuer = p.von + p.bis; this.ereignisse = {};
        }
        const ids = this.gewaehlt, werte = this.werte;
        if (!ids.length || !werte.length) { this.daten = null; this.fehler = ''; return; }
        const fehlt = ids.filter((i) => !this.ereignisse[i]);
        const [daten, ...neu] = await Promise.all([
          holen('auswertung', { ...p, volk_ids: ids.join(','), reihen: werte.join(','), verdichtung: this.route.query.raster, wert: this.route.query.kennwert, fehlcodes: this.mitCodes ? 'true' : '' }),
          ...fehlt.map((i) => holen(`voelker/${i}/ereignisse`, p))]);
        if (!aktuell()) return;
        this.ereignisse = { ...this.ereignisse, ...Object.fromEntries(fehlt.map((i, n) => [i, neu[n]])) };
        this.daten = daten; this.fehler = '';
      } catch (e) { if (aktuell()) { this.$emit('fehler', e); this.fehler = e.message; } } finally { if (aktuell()) { this.laden = false; this.rechnet = false; } }
    },
  },
  created() { this.angebotFuer = ''; },
  mounted() { this.aktualisieren(); },
});
