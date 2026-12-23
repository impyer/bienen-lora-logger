// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Checklisten gestalten (Vorbild BEEP „Vorlagen“): eigene Listen aus dem vollständigen Merkmalsbaum zusammenstellen,
// ordnen, benennen, duplizieren, löschen. Benutzte Listen bekommen beim Ändern eine neue Fassung (api/stockkarte.py).
//   #/checklisten?liste=3   Liste 3 geöffnet
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { holen, senden } from '../api.js';
import { gliedern, gruppeVerschieben, umschalten, verschieben } from '../checkliste.js';
import { Zustand } from './komponenten.js';

const ART = { janein: 'ja/nein', zahl: 'Zahl', ganzzahl: 'Zahl', liste: 'Auswahl', mehrfach: 'Mehrfachauswahl', text: 'Text', datum: 'Datum', bewertung: '1–5 Sterne', smileys: 'Smileys' };

export default defineComponent({
  components: { Zustand },
  props: { route: Object },
  emits: ['fehler'],
  data: () => ({ listen: [], katalog: [], vorlagen: [], f: null, stand: '', suche: '', offen: {}, laden: true, fehler: '', meldung: '', laeuft: false, ART }),
  template: `
    <section class="checklisten">
      <div class="kopfzeile"><h1>Checklisten</h1><span class="klein"><a href="#/kontrolle">Kontrolle</a> · <a href="#/stockkarte">Stockkarte</a></span></div>
      <Zustand :laden="laden" :fehler="f ? '' : fehler" />
      <div v-if="!laden" class="listenraster">
        <nav class="karte" aria-label="Checklisten"><h2>Meine Listen</h2>
          <p v-if="!listen.length" class="leer">Noch keine. Mit einer Vorlage beginnen.</p>
          <button v-for="l in listen" :key="l.checkliste_id" class="listenwahl" :class="{ gewaehlt: f?.id === l.checkliste_id }" @click="oeffnen(l)"><strong>{{ l.name }}</strong>
            <small>{{ l.merkmale.length }} Merkmale{{ l.ohne_oeffnen ? ' · ohne Öffnen' : '' }}{{ l.eintraege ? ' · ' + l.eintraege + ' Einträge' : '' }}</small></button>
          <h2>Neu aus Vorlage</h2>
          <button v-for="v in vorlagen" :key="v.name" class="listenwahl vorlage" @click="ausVorlage(v)"><strong>{{ v.name }}</strong><small>{{ v.beschreibung }}</small></button>
          <button class="listenwahl vorlage" @click="ausVorlage({ name: 'Neue Liste', merkmale: [], ohne_oeffnen: false })"><strong>Leere Liste</strong><small>selbst zusammenstellen</small></button>
        </nav>

        <p v-if="!f" class="karte leer">Links eine Liste wählen oder aus einer Vorlage neu anlegen.</p>
        <form v-else @submit.prevent="speichern">
          <div class="karte listenkopf">
            <label>Name <input v-model="f.name" maxlength="60" required aria-label="Name der Checkliste"></label>
            <label class="haken"><input type="checkbox" v-model="f.ohne_oeffnen"> Kontrolle ohne Öffnen der Beute <small class="klein">(zählt nicht als Durchsicht)</small></label>
            <div class="zeile">
              <button type="submit" class="haupt" :disabled="laeuft || !f.codes.length || !geaendert">Speichern</button>
              <button v-if="f.id" type="button" @click="duplizieren">Duplizieren</button>
              <button v-if="f.id" type="button" class="gefahr" @click="loeschen">Löschen</button>
              <span v-if="fehler" class="fehler" role="alert">{{ fehler }}</span>
              <span v-else-if="geaendert" class="klein">noch nicht gespeichert</span>
              <span v-else-if="meldung" class="ok" role="status">{{ meldung }}</span></div>
          </div>
          <div class="editorraster">
            <div class="karte"><h2>Merkmale <small class="klein">{{ anzahl }} zur Auswahl, gegliedert wie in BEEP</small></h2>
              <input type="search" v-model.trim="suche" placeholder="Merkmal suchen, z. B. Weiselzellen" aria-label="Merkmal suchen">
              <ul class="baum">
                <li v-for="z in zeilen" :key="z.code" :class="{ gruppe: z.eingabetyp === 'gruppe' }" :style="{ paddingLeft: z.tiefe * 20 + 'px' }">
                  <button v-if="z.eingabetyp === 'gruppe'" type="button" class="ast" :aria-expanded="z.auf" @click="offen[z.code] = !z.auf"><span aria-hidden="true">{{ z.auf ? '▾' : '▸' }}</span> {{ z.kurz }}<small v-if="z.gewaehlt" class="zaehler">{{ z.gewaehlt }}</small></button>
                  <label v-else :title="z.beschreibung || z.optionen?.join(', ') || ''"><input type="checkbox" :checked="f.codes.includes(z.code)" @change="f.codes = um(z.code)"> {{ z.kurz }}
                    <small>{{ ART[z.eingabetyp] }}{{ z.einheit ? ', ' + z.einheit : '' }}{{ z.eigen ? ' · eigene Ergänzung' : '' }}</small></label></li>
              </ul>
              <p v-if="!zeilen.length" class="leer">Kein Merkmal gefunden.</p>
            </div>
            <div class="karte gewaehltes"><h2>Diese Liste <small class="klein">{{ f.codes.length }} Merkmale</small></h2>
              <p v-if="!f.codes.length" class="leer">Noch nichts angekreuzt.</p>
              <section v-for="(h, hi) in baum" :key="h.name"><h3>{{ h.name }}<span class="pfeile" v-if="baum.length > 1"><button type="button" :disabled="!hi" :aria-label="h.name + ' nach oben'" @click="f.codes = gruppe(h.name, -1)">↑</button><button type="button" :disabled="hi === baum.length - 1" :aria-label="h.name + ' nach unten'" @click="f.codes = gruppe(h.name, 1)">↓</button></span></h3>
                <ol v-for="g in h.gruppen" :key="g.name"><li v-if="g.name" class="klein untergruppe">{{ g.name }}</li>
                  <li v-for="p in flach(g.merkmale)" :key="p.m.code" :style="{ paddingLeft: p.tiefe * 18 + 'px' }"><span>{{ p.tiefe ? '↳ ' : '' }}{{ p.m.name }}</span>
                    <span class="pfeile"><button type="button" :disabled="p.erst" :aria-label="p.m.name + ' nach oben'" @click="f.codes = schieb(p.m.code, -1)">↑</button><button type="button" :disabled="p.letzt" :aria-label="p.m.name + ' nach unten'" @click="f.codes = schieb(p.m.code, 1)">↓</button><button type="button" :aria-label="p.m.name + ' entfernen'" @click="f.codes = um(p.m.code)">✕</button></span></li></ol></section>
              <p class="klein">Eindruck, „braucht Aufmerksamkeit“, Notiz und Erinnerung stehen in jeder Durchsicht von selbst.</p>
            </div>
          </div>
        </form>
      </div>
      <p class="klein herkunft">Merkmale und Gliederung: <a href="https://github.com/beepnl/BEEP" target="_blank" rel="noopener">BEEP</a> (AGPL-3.0, Stand Dezember 2026), gestützt unter anderem auf COLOSS BEEBOOK und den Healthy-B-Werkzeugkasten der EFSA. <a href="https://github.com/impyer/bienen-lora-logger" target="_blank" rel="noopener">Quelltext dieser Oberfläche</a></p>
    </section>`,
  computed: {
    nach() { return new Map(this.katalog.map((m) => [m.code, m])); },
    anzahl() { return this.katalog.filter((m) => m.eingabetyp !== 'gruppe').length; },
    geaendert() { return !!this.f && (!this.f.id || JSON.stringify([this.f.name, this.f.ohne_oeffnen, this.f.codes]) !== this.stand); },
    baum() { return gliedern(this.f.codes.map((c) => this.nach.get(c)).filter(Boolean)); },
    // sichtbare Zeilen des Merkmalsbaums: zugeklappte Äste aus; bei einer Suche nur Treffer mit ihren Ästen
    zeilen() {
      const s = this.suche.toLowerCase(), treffer = new Set(), gewaehlt = {};
      const oben = (m) => { const aus = []; for (let c = m.ueber; c; c = this.nach.get(c).ueber) aus.push(c); return aus; };
      for (const m of this.katalog) {
        if (s && m.eingabetyp !== 'gruppe' && [m.name, m.kurz, m.gruppe, ...(m.optionen || [])].some((t) => t?.toLowerCase().includes(s))) [m.code, ...oben(m)].forEach((c) => treffer.add(c));
        if (this.f.codes.includes(m.code)) oben(m).forEach((c) => { gewaehlt[c] = (gewaehlt[c] || 0) + 1; });
      }
      const aus = [], auf = {};
      for (const m of this.katalog) {
        const pfad = oben(m);
        // Unterfragen erscheinen, sobald ihre Frage angekreuzt ist (oder die Suche sie trifft)
        const sichtbar = s ? treffer.has(m.code) : pfad.every((c) => (this.nach.get(c).eingabetyp === 'gruppe' ? auf[c] : this.f.codes.includes(c)));
        auf[m.code] = s ? true : this.offen[m.code] ?? (pfad.length > 0 && !!gewaehlt[m.code]);
        if (sichtbar) aus.push({ ...m, tiefe: pfad.length, auf: auf[m.code], gewaehlt: gewaehlt[m.code] });
      }
      return aus;
    },
  },
  methods: {
    um(code) { return umschalten(this.f.codes, code, this.nach); },
    schieb(code, r) { return verschieben(this.f.codes, code, r, this.nach); },
    gruppe(name, r) { return gruppeVerschieben(this.f.codes, name, r, this.nach); },
    flach(ms, tiefe = 0) { return ms.flatMap((m, i) => [{ m, tiefe, erst: !i, letzt: i === ms.length - 1 }, ...this.flach(m.kinder, tiefe + 1)]); },
    verwerfen() { return !this.f || !this.geaendert || !this.f.codes.length || window.confirm('Änderungen an „' + this.f.name + '“ verwerfen?'); },
    setzen(f) { this.f = f; this.stand = JSON.stringify([f.name, f.ohne_oeffnen, f.codes]); this.fehler = ''; this.meldung = ''; this.suche = ''; this.offen = {}; },
    oeffnen(l, frage = true) { if (!frage || this.verwerfen()) this.setzen({ id: l.checkliste_id, name: l.name, ohne_oeffnen: l.ohne_oeffnen, codes: l.merkmale.map((m) => m.code) }); },
    freierName(name) { let n = name, i = 2; while (this.listen.some((l) => l.name.toLowerCase() === n.toLowerCase())) n = `${name} ${i++}`; return n; },
    ausVorlage(v) { if (this.verwerfen()) this.setzen({ id: null, name: this.freierName(v.name), ohne_oeffnen: v.ohne_oeffnen, codes: [...v.merkmale] }); },
    duplizieren() { this.setzen({ ...this.f, id: null, name: this.freierName(this.f.name + ' Kopie'), codes: [...this.f.codes] }); },
    async neuLaden() { this.listen = await holen('stockkarte/checklisten'); },
    async speichern() {
      this.fehler = ''; this.laeuft = true;
      try {
        const d = { name: this.f.name, ohne_oeffnen: this.f.ohne_oeffnen, merkmale: this.f.codes };
        const r = this.f.id ? await senden('stockkarte/checklisten/' + this.f.id, d, 'PUT') : await senden('stockkarte/checklisten', d);
        await this.neuLaden();
        this.oeffnen(this.listen.find((l) => l.checkliste_id === r.id), false);
        this.meldung = 'Gespeichert.';
      } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laeuft = false; }
    },
    async loeschen() {
      if (!window.confirm('Checkliste „' + this.f.name + '“ löschen? Schon erfasste Einträge bleiben erhalten.')) return;
      try { await senden('stockkarte/checklisten/' + this.f.id, {}, 'DELETE'); this.f = null; await this.neuLaden(); } catch (e) { this.$emit('fehler', e); this.fehler = e.message; }
    },
  },
  async mounted() {
    try {
      const [listen, k] = await Promise.all([holen('stockkarte/checklisten'), holen('stockkarte/merkmale')]);
      Object.assign(this, { listen, katalog: k.merkmale, vorlagen: k.vorlagen });
      const l = listen.find((x) => String(x.checkliste_id) === this.route.query.liste);
      const v = k.vorlagen.find((x) => x.name === this.route.query.vorlage);
      if (l) this.oeffnen(l); else if (v) this.ausVorlage(v);
    } catch (e) { this.$emit('fehler', e); this.fehler = e.message; } finally { this.laden = false; }
  },
});
