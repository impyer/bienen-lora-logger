// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Völkerkontrolle: ein Rundgang über alle Völker auf einem Blatt, je Volk eine Zeile. Die Spalten sind die Merkmale der
// gewählten Checkliste (seiten/checklisten.js), dazu Eindruck, Aufmerksamkeit und Notiz. Alles ist freiwillig, leere Zeilen
// werden nicht gespeichert. Der Milbenfall ist ein Listenpunkt wie jeder andere und führt zu keiner Behandlungsempfehlung.
//   #/kontrolle?stand=1     nur ein Stand
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen, senden } from '../api.js';
import { jetztOrtszeit, ortszeitNachUtc, zahl, zeitText } from '../diagramm.js';
import { kontrollEintraege, kontrollStatus, milbenStatus, schonGezaehlt, vorzeichen } from '../kennzahlen.js';
import { gliedern, WINDEL } from '../checkliste.js';
import { milbenTage } from '../stapel.js';
import { Beutenbild } from './beutenbild.js';
import { Eingabe, JaNein, Smileys } from './merkmal.js';
import { Zustand } from './komponenten.js';

const TAGE = 28, B = 140, H = 34;
const VORGABE = 'Völkerkontrolle';

export default defineComponent({
  components: { Beutenbild, Eingabe, JaNein, Smileys, Zustand },
  props: { route: Object },
  emits: ['fehler'],
  data() {
    const jetzt = jetztOrtszeit(this.route.query.zeit ? Date.parse(this.route.query.zeit) : Date.now());
    return { staende: [], listen: [], liste: null, zeilen: {}, zeit: jetzt, vorgabe: jetzt, tage: 1, laden: true, fehler: '', meldung: '', laeuft: false,
             B, H, TAGE, WINDEL };
  },
  template: `
    <section class="kontrolle">
      <div class="kopfzeile"><h1>Kontrolle</h1><span class="klein">Blasse Werte zeigen den letzten Stand. Gespeichert wird nur, was du einträgst.</span></div>
      <Zustand :laden="laden" :fehler="staende.length ? '' : fehler" />
      <p v-if="!laden && !fehler && !staende.length" class="leer">Keine Völker zu diesem Zeitpunkt. In der <a href="#/verwaltung">Verwaltung</a> anlegen.</p>
      <form v-if="staende.length && liste" @submit.prevent="speichern">
        <div class="karte kontrollkopf">
          <label>Checkliste <select :value="liste.name" @change="waehlen($event.target.value)" aria-label="Checkliste"><option v-for="l in listen" :key="l.name" :value="l.name">{{ l.name }}</option></select>
            <a :href="'#/checklisten?' + (liste.checkliste_id ? 'liste=' + liste.checkliste_id : 'vorlage=' + encodeURIComponent(liste.name))">bearbeiten</a></label>
          <label>Kontrolliert am <input type="datetime-local" v-model="zeit" @change="neuLaden" required></label>
          <label v-if="mitWindel">Windel lag <input type="number" inputmode="decimal" v-model.number="tage" min="0.5" max="60" step="0.5" required aria-label="Liegedauer in Tagen"> {{ tage === 1 ? 'Tag' : 'Tage' }}</label>
          <button type="button" @click="restGut">Übrige: Eindruck gut</button>
        </div>
        <div v-for="s in staende" :key="s.id" class="karte kontrollstand">
          <h2>{{ s.name }}</h2>
          <div class="blattrahmen"><table class="kontrollblatt">
            <thead><tr><th>Volk</th><th v-if="mitWindel">Milbenfall, {{ TAGE }} Tage</th><th v-for="m in spalten" :key="m.code" :title="m.beschreibung || ''">{{ m.name }}</th><th>Eindruck</th><th>Aufmerksam</th><th>Notiz</th></tr></thead>
            <tbody>
              <tr v-for="v in s.voelker" :key="v.id" :class="{ eingetragen: hat(v.id) }">
                <td class="kv-volk"><div><Beutenbild :beute="v.beute" :koenigin="v.koenigin" :mass="0.36" />
                  <span><a :href="'#/volk/' + v.id"><strong>{{ v.name }}</strong></a>
                    <small :class="'t-' + status(v)[0]">{{ status(v)[1] }}</small>
                    <small v-if="v.verlauf.gewicht_7 !== null" title="Summe der Tagesbilanzen der letzten 7 Tage ohne Tage mit Eingriff">{{ zahl(v.gewicht_kg, 1) }} kg, {{ vorzeichen(v.verlauf.gewicht_7) }} in {{ v.verlauf.gewicht_tage }} T</small></span></div></td>
                <td v-if="mitWindel" class="kv-verlauf">
                  <svg v-if="v.verlauf.milben.length" :viewBox="'0 0 ' + B + ' ' + H" :width="B" :height="H" role="img" :aria-label="trendText(v)">
                    <line x1="0" :y1="H - 0.5" :x2="B" :y2="H - 0.5" />
                    <rect v-for="(b, i) in balken(v, s)" :key="i" :x="b.x" :y="b.y" :width="B / TAGE - 1.2" :height="b.h" :class="b.stufe"><title>{{ b.text }}</title></rect></svg>
                  <small>{{ trendText(v) }}</small></td>
                <td v-for="m in spalten" :key="m.code" :class="'kv-' + m.eingabetyp"><span class="kv-name">{{ m.name }}</span>
                  <a v-if="m.code === WINDEL && gezaehlt(v)" class="gezaehlt" :href="'#/stockkarte?art=varroa&id=' + gezaehlt(v).id" :title="'Zählung bis ' + zeitText(gezaehlt(v).bis) + ' berichtigen'">{{ gezaehlt(v).milben }} erfasst</a>
                  <Eingabe v-else :m="m" :name="v.name + ': ' + m.name" :platzhalter="zuletzt(v, m)" :title="wann(v, m)" v-model="zeile(v.id).werte[m.code]" @keydown.enter.prevent="weiter($event)" />
                  <template v-if="zeile(v.id).werte[m.code] === true"><label v-for="k in unter(m)" :key="k.code" class="kv-unter" v-show="offen(v.id, k)"><small>{{ k.name }}</small><Eingabe :m="k" :name="v.name + ': ' + k.name" v-model="zeile(v.id).werte[k.code]" /></label></template></td>
                <td class="kv-eindruck"><span class="kv-name">Eindruck</span><Smileys v-model="zeile(v.id).eindruck" :name="v.name + ': Eindruck'" /></td>
                <td class="kv-achtung"><span class="kv-name">Braucht Aufmerksamkeit</span><JaNein v-model="zeile(v.id).aufmerksamkeit" :name="v.name + ': braucht Aufmerksamkeit'" auffaellig /></td>
                <td class="kv-notiz"><span class="kv-name">Notiz</span><input v-model="zeile(v.id).notiz" maxlength="4000" :aria-label="v.name + ': Notiz'"></td>
              </tr>
            </tbody>
          </table></div>
        </div>
        <div class="speicherleiste">
          <button type="submit" class="haupt" :disabled="laeuft || !eintraege.length">Speichern{{ eintraege.length ? ' (' + eintraege.length + (eintraege.length === 1 ? ' Volk)' : ' Völker)') : '' }}</button>
          <span v-if="fehler" class="fehler" role="alert">{{ fehler }}</span>
          <span v-else-if="meldung && !eintraege.length" class="ok" role="status">{{ meldung }}</span>
          <span v-else class="klein">{{ eintraege.length ? 'noch nicht gespeichert' : 'noch nichts eingetragen' }}</span>
        </div>
      </form>
    </section>`,
  computed: {
    merkmale() { return this.liste?.merkmale || []; },
    spalten() { return gliedern(this.merkmale).flatMap((h) => h.gruppen.flatMap((g) => g.merkmale)); },
    mitWindel() { return this.merkmale.some((m) => m.code === WINDEL); },
    eintraege() { return kontrollEintraege(this.zeilen, this.merkmale); },
    bezug() { const t = ortszeitNachUtc(this.zeit); return t ? Date.parse(t) : Date.now(); },
  },
  methods: {
    zahl, zeitText, vorzeichen,
    // unveränderte Vorgabe „jetzt“: sekundengenau, damit ein eben angelegtes Volk schon besteht
    zeitpunkt() { return this.zeit === this.vorgabe && !this.route.query.zeit ? new Date().toISOString() : ortszeitNachUtc(this.zeit); },
    zeile(id) { return this.zeilen[id]; },
    hat(id) { return this.eintraege.some((e) => e.volk_id === id); },
    status(v) { return kontrollStatus(v.kontrolle, this.bezug); },
    // letzter Wert als blasser Anhalt im Feld (nur Zahl und Auswahl), sonst im Hinweistext
    zuletzt(v, m) { const w = v.verlauf.letzte_werte[m.code]; return w && ['zahl', 'ganzzahl', 'liste'].includes(m.eingabetyp) ? String(w.wert) : ''; },
    wann(v, m) { const w = v.verlauf.letzte_werte[m.code]; return w ? `zuletzt ${w.wert === true ? 'ja' : w.wert === false ? 'nein' : w.wert} am ${zeitText(w.zeit).slice(0, 6)}` : null; },
    unter(m) { return m.kinder.flatMap((k) => [k, ...this.unter(k)]); },
    offen(id, k) { const w = this.zeilen[id].werte, nach = new Map(this.merkmale.map((x) => [x.code, x])); for (let e = k.eltern; e && nach.has(e); e = nach.get(e).eltern) if (w[e] !== true) return false; return true; },
    leereZeile() { return { werte: {}, eindruck: null, aufmerksamkeit: null, notiz: '' }; },
    leeren() { for (const id of Object.keys(this.zeilen)) this.zeilen[id] = this.leereZeile(); },
    waehlen(name) {
      const vorher = this.liste;
      if (vorher && this.eintraege.length && !window.confirm('Eingaben verwerfen und die Checkliste wechseln?')) { this.liste = null; this.$nextTick(() => { this.liste = vorher; }); return; }
      this.liste = this.listen.find((l) => l.name === name) || this.listen[0];
      this.leeren();
      try { localStorage.setItem('kontrolle.liste', this.liste.name); } catch { /* privat */ }
    },
    gezaehlt(v) { return schonGezaehlt(v.verlauf.milben, this.bezug, this.tage || 1); },
    restGut() { for (const z of Object.values(this.zeilen)) if (z.eindruck === null && !z.aufmerksamkeit) z.eindruck = 3; },
    trendText(v) {
      const { milben_7: a, milben_vorher: b } = v.verlauf;
      if (a === null) return v.varroa ? 'zuletzt ' + zeitText(v.varroa.bis).slice(0, 6) : 'keine Zählung';
      return `Ø ${zahl(a, 1)}/Tag` + (b === null ? '' : `, davor ${zahl(b, 1)}`);
    },
    // ein Balken je Tag; gemeinsamer Maßstab je Stand, mindestens 10/Tag, damit kleine Werte klein aussehen
    balken(v, s) {
      const max = Math.max(10, ...s.voelker.flatMap((x) => x.verlauf.milben.map((m) => m.milben_pro_tag)));
      const ab = this.bezug - TAGE * 86400000;
      return milbenTage(v.verlauf.milben).filter(([t]) => t >= ab).map(([t, m]) => {
        const h = Math.max(m > 0 ? 1.5 : 0.8, (m / max) * (H - 2));
        return { x: Math.min(TAGE - 1, Math.floor((t - ab) / 86400000)) * (B / TAGE), y: H - 1 - h, h, stufe: milbenStatus({ milben_pro_tag: m })[0],
                 text: `${zeitText(t).slice(0, 6)} ${zahl(m, 1)} Milben/Tag` };
      });
    },
    // Enter springt zur nächsten Milbenzahl, damit das Blatt von oben nach unten getippt werden kann
    weiter(e) {
      const f = [...this.$el.querySelectorAll('.kv-ganzzahl > .zahlfeld input, .kv-zahl > .zahlfeld input')].filter((x) => x.closest('td').cellIndex === e.target.closest('td')?.cellIndex), n = f[f.indexOf(e.target) + 1];
      if (n) n.focus(); else e.target.blur?.();
    },
    // eigene Listen; die Vorlage „Völkerkontrolle“ steht auch ohne Einrichtung bereit und wird beim ersten Speichern angelegt
    async holenListen(name) {
      const [listen, k] = await Promise.all([holen('stockkarte/checklisten'), holen('stockkarte/merkmale')]);
      if (!listen.some((l) => l.ohne_oeffnen)) {
        const v = k.vorlagen.find((x) => x.name === VORGABE), nach = new Map(k.merkmale.map((m) => [m.code, m]));
        if (!listen.some((l) => l.name === VORGABE)) listen.unshift({ ...v, version_id: null, merkmale: v.merkmale.map((c) => nach.get(c)) });
      }
      this.listen = listen;
      let zuletzt = name;
      if (!zuletzt) try { zuletzt = localStorage.getItem('kontrolle.liste'); } catch { /* privat */ }
      this.liste = listen.find((l) => l.name === zuletzt) || listen.find((l) => l.ohne_oeffnen) || listen[0];
    },
    async holenBlatt() {
      const alle = await holen('stockkarte/kontrolle', { zeit: this.zeitpunkt() });
      const nur = Number(this.route.query.stand);
      this.staende = nur ? alle.filter((s) => s.id === nur) : alle;
      const zeilen = {};
      for (const v of this.staende.flatMap((s) => s.voelker))
        zeilen[v.id] = this.zeilen[v.id] || this.leereZeile();
      this.zeilen = zeilen;
    },
    async neuLaden() {
      if (!ortszeitNachUtc(this.zeit)) return;
      this.fehler = '';
      try { await this.holenBlatt(); } catch (e) { this.$emit('fehler', e); this.fehler = e.message; }
    },
    async speichern() {
      this.fehler = ''; this.meldung = ''; this.laeuft = true;
      try {
        const zeit = this.zeitpunkt();
        if (!zeit) throw new Error('Zeit ungültig (Umstellungsstunde?)');
        const r = await senden('stockkarte/kontrolle', { zeit, windel_tage: this.tage || 1, eintraege: this.eintraege, checkliste_version_id: this.liste.version_id });
        this.meldung = 'Gespeichert: ' + [r.zaehlungen && `${r.zaehlungen} ${r.zaehlungen === 1 ? 'Zählung' : 'Zählungen'}`,
          r.kontrollen && `${r.kontrollen} ${r.kontrollen === 1 ? 'Kontrolle' : 'Kontrollen'}`].filter(Boolean).join(', ') + '.';
        this.leeren();
        if (!this.liste.version_id) await this.holenListen(this.liste.name);      // Vorlage ist jetzt eine eigene Liste
        if (this.zeit === this.vorgabe && !this.route.query.zeit) this.zeit = this.vorgabe = jetztOrtszeit();
        await this.holenBlatt();
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laeuft = false; }
    },
  },
  async mounted() {
    try { await Promise.all([this.holenListen(), this.holenBlatt()]); } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laden = false; }
  },
});
