// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Stockkarte erfassen am Handy (Phase C, Teil 2; Vorbild BEEP): Durchsicht mit Checkliste, Maßnahme, Varroa, Aufgabe –
// für mehrere Völker zugleich, mit Uhrzeit (Ortszeit, vorbelegt mit jetzt).
//   #/stockkarte?volk=3                    neu, Volk 3 vorgewählt
//   #/stockkarte?art=durchsicht&id=12      bestehenden Eintrag bearbeiten oder löschen
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen, senden } from '../api.js';
import { jetztOrtszeit, ortszeitNachUtc, zeitText } from '../diagramm.js';
import { istZeitpunkt } from '../kennzahlen.js';
import { gueltigeWerte } from '../checkliste.js';
import { ChecklistenFormular, JaNein, Smileys } from './merkmal.js';
import { Zustand } from './komponenten.js';

const ARTEN = [['durchsicht', 'Durchsicht'], ['massnahme', 'Maßnahme'], ['varroa', 'Varroa'], ['aufgabe', 'Aufgabe']];
const MASSNAHMEN = { behandlung: 'Behandlung', fuetterung: 'Fütterung', ernte: 'Ernte', zarge_auf: 'Zarge auf',
                     zarge_ab: 'Zarge ab', umsetzen: 'Umsetzen', tarieren: 'Waage tarieren', sonstiges: 'Sonstiges' };
const GENAU = { exakt: 'Uhrzeit genau', geschaetzt: 'Uhrzeit geschätzt', nur_datum: 'nur Datum bekannt' };

const heute = (tage = 0) => jetztOrtszeit(Date.now() + tage * 86400000).slice(0, 10);
const ortszeit = (iso) => (iso ? jetztOrtszeit(Date.parse(iso)) : '');

function leer(art = 'durchsicht') {
  const jetzt = jetztOrtszeit();
  return { art, zeit: jetzt, vorgabe: jetzt, genau: 'exakt', notiz: '', werte: {}, eindruck: null, aufmerksamkeit: null, windelTage: 1,
           erinnerung: { text: '', faellig: heute(7) },
           massnahme: { art: 'behandlung', bis: '', mittel: '', menge: '', einheit: '' },
           varroa: { methode: 'windel', von: jetztOrtszeit(Date.now() - 3 * 86400000), milben: '' },
           aufgabe: { faellig: heute(7), text: '' } };
}

export default defineComponent({
  components: { ChecklistenFormular, JaNein, Smileys, Zustand },
  props: { route: Object },
  emits: ['fehler'],
  data: () => ({ staende: [], listen: [], liste: null, aufgaben: [], gewaehlt: [], f: leer(), bearbeiten: null, laden: true,
                 fehler: '', meldung: '', laeuft: false, arten: ARTEN, massnahmen: MASSNAHMEN, genauigkeiten: GENAU }),
  template: `
    <section class="stockkarte">
      <h1>{{ bearbeiten ? 'Eintrag bearbeiten' : 'Stockkarte' }}</h1>
      <Zustand :laden="laden" :fehler="fehler" />
      <p v-if="meldung" class="ok" role="status">{{ meldung }}</p>
      <template v-if="!laden">
        <div v-if="!bearbeiten" class="reiter" role="tablist">
          <button v-for="[a, t] in arten" :key="a" role="tab" :aria-selected="f.art === a" :class="{ aktiv: f.art === a }" @click="f.art = a">{{ t }}</button>
        </div>
        <p v-if="!bearbeiten" class="klein">Alle Völker auf einmal, jedes mit eigenen Werten: <a href="#/kontrolle">Kontrolle</a></p>
        <fieldset v-if="!bearbeiten" class="voelker">
          <legend>Völker</legend>
          <p v-if="!staende.length" class="leer">Noch keine Völker. In der <a href="#/verwaltung">Verwaltung</a> anlegen.</p>
          <div v-for="s in staende" :key="s.id"><strong>{{ s.name }}</strong>
            <label v-for="v in s.voelker" :key="v.id" class="volkwahl"><input type="checkbox" :value="v.id" v-model="gewaehlt"> {{ v.name }}</label>
            <button v-if="s.voelker.length > 1" class="link" @click="alleAmStand(s)">alle</button>
          </div>
        </fieldset>
        <p v-else class="hinweis">{{ bearbeiten.volk || ('Volk ' + bearbeiten.volk_id) }}</p>

        <form @submit.prevent="speichern" class="eingabe">
          <template v-if="f.art !== 'aufgabe'">
            <label>{{ f.art === 'varroa' ? 'Ende (Auszählen)' : f.art === 'massnahme' ? 'Beginn' : 'Zeit' }}
              <input type="datetime-local" v-model="f.zeit" required></label>
            <label>Genauigkeit <select v-model="f.genau"><option v-for="(t, g) in genauigkeiten" :value="g">{{ t }}</option></select></label>
          </template>

          <template v-if="f.art === 'durchsicht'">
            <p v-if="!listen.length && !bearbeiten" class="leer">Noch keine Checkliste. <button type="button" @click="checklisteUebernehmen">Standard-Checkliste übernehmen</button> oder <a href="#/checklisten">selbst zusammenstellen</a></p>
            <label v-if="listen.length && !bearbeiten">Checkliste
              <span class="zeile"><select :value="liste?.version_id" @change="listeWaehlen(Number($event.target.value))" aria-label="Checkliste"><option v-for="l in listen" :key="l.version_id" :value="l.version_id">{{ l.name }}</option></select>
                <a :href="'#/checklisten' + (liste ? '?liste=' + liste.checkliste_id : '')">bearbeiten</a></span></label>
            <ChecklistenFormular v-if="merkmale.length" :merkmale="merkmale" :werte="f.werte" />
            <label v-if="merkmale.some((m) => m.code === 'milben_windel')" class="zeile">Windel lag <input type="number" v-model.number="f.windelTage" min="0.5" max="60" step="0.5" aria-label="Liegedauer in Tagen"> Tage</label>
            <section class="hauptgruppe allgemein"><h2>Allgemein</h2>
              <div class="merkmale">
                <div class="merkmal"><span class="name">Eindruck</span><Smileys v-model="f.eindruck" name="Eindruck" /></div>
                <div class="merkmal"><span class="name">Braucht Aufmerksamkeit</span><JaNein v-model="f.aufmerksamkeit" name="Braucht Aufmerksamkeit" auffaellig /></div></div></section>
          </template>

          <template v-if="f.art === 'massnahme'">
            <label>Art <select v-model="f.massnahme.art" aria-label="Art der Maßnahme"><option v-for="(t, a) in massnahmen" :value="a">{{ t }}</option></select></label>
            <label>Ende <small class="klein">(leer = Zeitpunkt)</small> <input type="datetime-local" v-model="f.massnahme.bis" aria-label="Ende"></label>
            <label>Mittel <input v-model.trim="f.massnahme.mittel" placeholder="z. B. Ameisensäure 60 %" aria-label="Mittel"></label>
            <label>Menge <input type="number" inputmode="decimal" min="0" step="any" v-model.number="f.massnahme.menge" aria-label="Menge">
              <input v-model.trim="f.massnahme.einheit" placeholder="Einheit" size="5" aria-label="Einheit"></label>
          </template>

          <template v-if="f.art === 'varroa'">
            <label>Methode <select v-model="f.varroa.methode" aria-label="Methode"><option value="windel">Windel</option><option value="puderzucker">Puderzucker</option><option value="auswaschung">Auswaschung</option></select></label>
            <label>Beginn (Windel eingelegt bzw. Probe) <input type="datetime-local" v-model="f.varroa.von" required aria-label="Beginn"></label>
            <label>Milben <input type="number" inputmode="numeric" min="0" step="1" v-model.number="f.varroa.milben" required aria-label="Milben"></label>
          </template>

          <template v-if="f.art === 'aufgabe'">
            <label>Fällig am <input type="date" v-model="f.aufgabe.faellig" required aria-label="Fällig am"></label>
            <label>Aufgabe <input v-model.trim="f.aufgabe.text" required placeholder="z. B. Windel auszählen" aria-label="Aufgabe"></label>
          </template>

          <label v-if="f.art !== 'aufgabe'">Notiz <textarea v-model="f.notiz" rows="3" aria-label="Notiz"></textarea></label>
          <label v-if="f.art === 'durchsicht' && !bearbeiten">Erinnerung <span class="zeile"><input v-model.trim="f.erinnerung.text" maxlength="500" placeholder="für die nächste Durchsicht" aria-label="Erinnerung">
            <input type="date" v-model="f.erinnerung.faellig" :required="!!f.erinnerung.text" aria-label="Erinnerung am"></span></label>
          <div class="zeile">
            <button type="submit" class="haupt" :disabled="laeuft || (!bearbeiten && !gewaehlt.length)">Speichern{{ !bearbeiten && gewaehlt.length > 1 ? ' (' + gewaehlt.length + ' Völker)' : '' }}</button>
            <button v-if="bearbeiten" type="button" class="gefahr" @click="loeschen">Löschen</button>
            <a v-if="bearbeiten" :href="'#/volk/' + bearbeiten.volk_id">zum Volk</a>
          </div>
        </form>

        <h2>Offene Aufgaben</h2>
        <p v-if="!aufgaben.length" class="leer">Keine.</p>
        <ul class="aufgaben">
          <li v-for="a in aufgaben" :key="a.id" :class="{ faellig: a.faellig_am <= heute }">
            <label><input type="checkbox" @change="erledigt(a)"> {{ datum(a.faellig_am) }} · {{ a.volk || a.stand }}: {{ a.text }}</label>
          </li>
        </ul>
      </template>
    </section>`,
  computed: {
    heute: () => heute(),
    // beim Bearbeiten die Fassung der Checkliste von damals
    merkmale() { return (this.bearbeiten ? this.bearbeiten.merkmale : this.liste?.merkmale) || []; },
  },
  methods: {
    zeitText,
    datum(t) { return t.slice(8, 10) + '.' + t.slice(5, 7) + '.'; },
    listeWaehlen(version) { this.liste = this.listen.find((l) => l.version_id === version) || null; try { localStorage.setItem('stockkarte.liste', this.liste?.name || ''); } catch { /* privat */ } },
    alleAmStand(s) { this.gewaehlt = [...new Set([...this.gewaehlt, ...s.voelker.map((v) => v.id)])]; },
    utc(text, name) {
      // unveränderte Vorgabe „jetzt“: sekundengenau, damit ein eben angelegtes Volk schon besteht
      if (!this.bearbeiten && text === this.f.vorgabe) return new Date().toISOString();
      const t = ortszeitNachUtc(text);
      if (!t) throw new Error(`${name}: Zeit ungültig (Umstellungsstunde?)`);
      return t;
    },
    nutzlast() {
      const f = this.f;
      if (f.art === 'durchsicht') {
        return { zeit: this.utc(f.zeit, 'Zeit'), zeitgenauigkeit: f.genau, notiz: f.notiz || null, werte: gueltigeWerte(this.merkmale, f.werte),
                 eindruck: f.eindruck, aufmerksamkeit: f.aufmerksamkeit,
                 ...(this.bearbeiten ? {} : { checkliste_version_id: this.liste?.version_id ?? null, windel_tage: f.windelTage || 1,
                   erinnerung: f.erinnerung.text ? { text: f.erinnerung.text, faellig_am: f.erinnerung.faellig } : null }) };
      }
      if (f.art === 'massnahme') {
        const m = f.massnahme;
        return { art: m.art, von: this.utc(f.zeit, 'Beginn'), bis: m.bis ? this.utc(m.bis, 'Ende') : null, zeitgenauigkeit: f.genau,
                 mittel: m.mittel || null, menge: m.menge === '' ? null : m.menge, einheit: m.einheit || null, notiz: f.notiz || null };
      }
      if (f.art === 'varroa') {
        const v = f.varroa;
        return { methode: v.methode, von: this.utc(v.von, 'Beginn'), bis: this.utc(f.zeit, 'Ende'), milben: v.milben,
                 anmerkung: f.notiz || null, zeitgenauigkeit: f.genau };
      }
      return { faellig_am: f.aufgabe.faellig, text: f.aufgabe.text };
    },
    pfad() { return { durchsicht: 'durchsichten', massnahme: 'massnahmen', varroa: 'varroa', aufgabe: 'aufgaben' }[this.f.art]; },
    async speichern() {
      this.fehler = ''; this.meldung = ''; this.laeuft = true;
      try {
        const daten = this.nutzlast();
        if (this.bearbeiten) {
          await senden(`stockkarte/${this.pfad()}/${this.bearbeiten.id}`, daten, 'PUT');
          this.meldung = 'Geändert.';
        } else {
          const r = await senden(`stockkarte/${this.pfad()}`, { ...daten, volk_ids: this.gewaehlt });
          const n = r.ids.length + (r.zaehlungen?.length || 0);
          this.meldung = `Gespeichert (${n} ${n === 1 ? 'Eintrag' : 'Einträge'}).`;
          const art = this.f.art;
          this.f = leer(art);
        }
        this.aufgaben = await holen('stockkarte/aufgaben');
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laeuft = false; }
    },
    async loeschen() {
      if (!window.confirm('Eintrag endgültig löschen?')) return;
      try {
        await senden(`stockkarte/${this.pfad()}/${this.bearbeiten.id}`, {}, 'DELETE');
        location.hash = '#/volk/' + this.bearbeiten.volk_id;
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; }
    },
    async erledigt(a) {
      try {
        await senden(`stockkarte/aufgaben/${a.id}/erledigt`, { zeit: new Date().toISOString(), erledigt: true });
        this.aufgaben = await holen('stockkarte/aufgaben');
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; }
    },
    async checklisteUebernehmen() {
      try {
        await senden('stockkarte/checkliste/standard', { zeit: new Date().toISOString() });
        this.listen = await holen('stockkarte/checklisten');
        this.listeVorwaehlen();
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; }
    },
    listeVorwaehlen() {
      let zuletzt = '';
      try { zuletzt = localStorage.getItem('stockkarte.liste'); } catch { /* privat */ }
      this.liste = this.listen.find((l) => l.name === zuletzt) || this.listen.find((l) => !l.ohne_oeffnen) || this.listen[0] || null;
    },
    eintragLaden(art, e) {
      const f = leer(art);
      f.genau = e.zeitgenauigkeit;
      if (art === 'durchsicht') {
        f.zeit = ortszeit(e.zeit); f.notiz = e.notiz || ''; f.eindruck = e.eindruck; f.aufmerksamkeit = e.aufmerksamkeit;
        for (const w of e.werte) f.werte[w.code] = w.wert;
      } else if (art === 'massnahme') {
        f.zeit = ortszeit(e.von); f.notiz = e.notiz || '';
        Object.assign(f.massnahme, { art: e.art, bis: istZeitpunkt(e.von, e.bis) ? '' : ortszeit(e.bis), mittel: e.mittel || '', menge: e.menge ?? '', einheit: e.einheit || '' });
      } else {
        f.zeit = ortszeit(e.bis); f.notiz = e.anmerkung || '';
        Object.assign(f.varroa, { methode: e.methode, von: ortszeit(e.von), milben: e.milben });
      }
      this.f = f;
    },
  },
  async mounted() {
    try {
      const q = this.route.query;
      const [staende, listen, aufgaben] = await Promise.all([holen('staende'), holen('stockkarte/checklisten'), holen('stockkarte/aufgaben')]);
      this.staende = staende.filter((s) => s.voelker.length);
      this.listen = listen;
      this.listeVorwaehlen();
      this.aufgaben = aufgaben;
      if (q.art && q.id) {
        this.bearbeiten = await holen(`stockkarte/eintrag/${q.art}/${q.id}`);
        this.eintragLaden(q.art, this.bearbeiten);
      } else {
        if (q.volk) this.gewaehlt = [Number(q.volk)];
        if (q.art) this.f.art = q.art;
      }
    } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laden = false; }
  },
});
