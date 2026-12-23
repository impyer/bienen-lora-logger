// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Eingabefelder der Checklisten nach dem Vorbild von BEEP (beepnl/beep-vue-app, MIT): ja/nein, Sterne, Smileys, Zahl,
// Auswahl, Mehrfachauswahl, Datum, Text. Noch einmal antippen löscht die Angabe. Dazu das Formular mit aufklappbaren
// Hauptgruppen; Unterpunkte erscheinen erst nach „ja“. Bedienlogik und Farben nach BEEP, Code und Symbole sind eigene.
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { auswahlGruppen, gliedern } from '../checkliste.js';

const MUND = { 1: 'M8 16.5q4-4 8 0', 2: 'M8.5 15.5h7', 3: 'M8 14q4 4.5 8 0' };
const SMILEY = [[1, 'schlecht'], [2, 'mittel'], [3, 'gut']];

export const Smileys = defineComponent({
  props: { modelValue: {}, name: String },
  emits: ['update:modelValue'],
  data: () => ({ SMILEY, MUND }),
  template: `<span class="smileys" role="group" :aria-label="name">
    <button v-for="[n, t] in SMILEY" :key="n" type="button" :class="['s' + n, { aktiv: modelValue === n }]" :aria-pressed="modelValue === n" :aria-label="t" :title="t" @click="$emit('update:modelValue', modelValue === n ? null : n)">
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><circle class="auge" cx="8.7" cy="9.3" r="1.4"/><circle class="auge" cx="15.3" cy="9.3" r="1.4"/><path :d="MUND[n]"/></svg></button></span>`,
});

export const JaNein = defineComponent({
  props: { modelValue: {}, name: String, auffaellig: Boolean },
  emits: ['update:modelValue'],
  template: `<span class="janein" :class="{ auffaellig }" role="group" :aria-label="name">
    <button type="button" class="ja" :class="{ aktiv: modelValue === true }" :aria-pressed="modelValue === true" @click="$emit('update:modelValue', modelValue === true ? null : true)">ja</button>
    <button type="button" class="nein" :class="{ aktiv: modelValue === false }" :aria-pressed="modelValue === false" @click="$emit('update:modelValue', modelValue === false ? null : false)">nein</button></span>`,
});

export const Eingabe = defineComponent({
  components: { JaNein, Smileys },
  props: { m: Object, modelValue: {}, name: String, platzhalter: { default: '' } },
  emits: ['update:modelValue'],
  template: `
    <JaNein v-if="m.eingabetyp === 'janein'" :modelValue="modelValue" :name="name" :auffaellig="m.auffaellig" @update:modelValue="setzen" />
    <span v-else-if="m.eingabetyp === 'bewertung'" class="sterne" role="group" :aria-label="name">
      <button v-for="n in 5" :key="n" type="button" :class="{ aktiv: n <= modelValue }" :aria-pressed="modelValue === n" :aria-label="n + ' von 5'" @click="setzen(modelValue === n ? null : n)"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="m12 2.6 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9Z"/></svg></button></span>
    <Smileys v-else-if="m.eingabetyp === 'smileys'" :modelValue="modelValue" :name="name" @update:modelValue="setzen" />
    <select v-else-if="m.eingabetyp === 'liste'" :value="modelValue ?? ''" :aria-label="name" @change="setzen($event.target.value || null)">
      <option value="">{{ platzhalter ? '(' + platzhalter + ')' : '–' }}</option>
      <template v-for="g in gruppen" :key="g.name"><optgroup v-if="g.name" :label="g.name"><option v-for="[w, t] in g.punkte" :key="w" :value="w">{{ t }}</option></optgroup>
        <option v-else v-for="[w, t] in g.punkte" :key="'o' + w" :value="w">{{ t }}</option></template></select>
    <span v-else-if="m.eingabetyp === 'mehrfach'" class="mehrfach" role="group" :aria-label="name">
      <label v-for="o in m.optionen" :key="o"><input type="checkbox" :checked="wahl.includes(o)" @change="umschalten(o)"> {{ o }}</label></span>
    <span v-else-if="['zahl', 'ganzzahl'].includes(m.eingabetyp)" class="zahlfeld"><input type="number" :inputmode="m.eingabetyp === 'zahl' ? 'decimal' : 'numeric'" :min="m.einheit === '°C' ? undefined : 0" :max="m.einheit === '%' ? 100 : undefined"
      :step="m.eingabetyp === 'zahl' ? 'any' : 1" :value="modelValue ?? ''" :placeholder="platzhalter" :aria-label="name" @input="setzen($event.target.value === '' ? null : Number($event.target.value))"><small v-if="m.einheit">{{ m.einheit }}</small></span>
    <input v-else-if="m.eingabetyp === 'datum'" type="date" :value="modelValue ?? ''" :aria-label="name" @input="setzen($event.target.value || null)">
    <textarea v-else rows="2" maxlength="2000" :value="modelValue ?? ''" :aria-label="name" @input="setzen($event.target.value)"></textarea>`,
  computed: {
    gruppen() { return auswahlGruppen(this.m.optionen); },
    wahl() { return Array.isArray(this.modelValue) ? this.modelValue : this.modelValue ? String(this.modelValue).split('; ') : []; },
  },
  methods: {
    setzen(w) { this.$emit('update:modelValue', w); },
    umschalten(o) { const w = this.wahl.includes(o) ? this.wahl.filter((x) => x !== o) : [...this.wahl, o]; this.setzen(w.length ? w : null); },
  },
});

// Ein Merkmal mit Name, Erklärung und Unterpunkten; werte wird direkt geändert
export const Merkmal = defineComponent({
  name: 'Merkmal',
  components: { Eingabe },
  props: { m: Object, werte: Object },
  data: () => ({ info: false }),
  template: `
    <div class="merkmal" :class="{ breit: m.eingabetyp === 'text', auf: m.kinder.length && werte[m.code] === true }">
      <span class="name">{{ m.name }} <button v-if="m.beschreibung" type="button" class="info" :aria-expanded="info" :aria-label="'Erklärung zu ' + m.name" @click="info = !info">i</button></span>
      <Eingabe :m="m" :name="m.name" :modelValue="werte[m.code]" @update:modelValue="werte[m.code] = $event" />
      <p v-if="info" class="klein erklaerung">{{ m.beschreibung }} <a v-if="m.quelle" :href="m.quelle" target="_blank" rel="noopener">Quelle</a></p>
      <div v-if="m.kinder.length && werte[m.code] === true" class="unterpunkte"><Merkmal v-for="k in m.kinder" :key="k.code" :m="k" :werte="werte" /></div>
    </div>`,
});

export const ChecklistenFormular = defineComponent({
  components: { Merkmal },
  props: { merkmale: Array, werte: Object },
  data: () => ({ zu: {} }),
  template: `
    <section v-for="h in baum" :key="h.name" class="hauptgruppe">
      <h2><button type="button" :aria-expanded="!zu[h.name]" @click="zu[h.name] = !zu[h.name]">{{ h.name }}<span aria-hidden="true">{{ zu[h.name] ? '+' : '–' }}</span></button></h2>
      <div v-show="!zu[h.name]"><fieldset v-for="g in h.gruppen" :key="g.name"><legend v-if="g.name">{{ g.name }}</legend>
        <div class="merkmale"><Merkmal v-for="m in g.merkmale" :key="m.code" :m="m" :werte="werte" /></div></fieldset></div>
    </section>`,
  computed: { baum() { return gliedern(this.merkmale); } },
});
