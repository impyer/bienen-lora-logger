// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Philipp Schnabel
// Beute als Bild: Zargen in ihren Farben, Absperrgitter, Futterzarge und Königinnenfarbe (Zeichnungsdaten: ../beute.js)
import { defineComponent } from '../vendor/vue.esm-browser.prod.js';
import { ARTEN, aufbauText, beutenbild, koeniginFarbe } from '../beute.js';

export const Beutenbild = defineComponent({
  props: { beute: Object, koenigin: Object, mass: { type: Number, default: 1 }, gewaehlt: { type: Number, default: -1 }, waehlbar: Boolean },
  emits: ['zarge'],
  template: `
    <svg class="beute" :class="{ waehlbar }" :width="b.breite + 2 * b.rand" :height="b.hoehe + 1" :viewBox="[-b.rand, 0, b.breite + 2 * b.rand, b.hoehe + 1].join(' ')"
         :role="waehlbar ? 'group' : 'img'" :aria-label="text">
      <title v-if="!waehlbar">{{ text }}</title>
      <g v-for="t in b.teile" :key="t.i" :class="{ gewaehlt: t.i === gewaehlt }" :data-zarge="t.i" @pointerdown="waehlbar && $emit('zarge', t.i, $event)">
        <rect v-if="waehlbar && t.h < 12" :x="t.x" :y="t.y - 7" :width="t.b" :height="t.h + 14" fill="transparent" />
        <rect :class="t.art" :x="t.x" :y="t.y" :width="t.b" :height="t.h" :rx="t.i === 0 ? 2 : 0" :style="{ fill: t.farbe }" />
        <g v-if="t.art === 'gitter'" class="symbol" :transform="'translate(' + (t.b + 3 * mass) + ',' + (t.y + t.h / 2) + ') scale(' + mass + ')'">
          <path d="M2 4V-3l3 2.6L7.5 -4.6l2.5 4.2 3 -2.6V4ZM1 -6.5 14 6.5" /></g>
        <g v-if="t.art === 'futter'" class="symbol" :transform="'translate(' + (t.b / 2) + ',' + t.y + ') scale(' + mass + ')'">
          <path d="M-6 -11H6V-3a3 3 0 0 1 -3 3H-3a3 3 0 0 1 -3 -3ZM-6 -7H6" /></g>
      </g>
      <circle v-if="koenigin && brut" class="koenigin" :cx="b.breite / 2" :cy="brut.y + brut.h / 2" :r="5.5 * mass" :fill="farbe" />
      <rect v-if="!b.teile.length" class="unbekannt" x="1" y="1" :width="b.breite - 2" :height="b.hoehe" rx="2" />
    </svg>`,
  computed: {
    b() { return beutenbild(this.beute, { mass: this.mass }); },
    brut() { return [...this.b.teile].reverse().find((t) => t.art === 'brut') || null; },
    farbe() { return koeniginFarbe(this.koenigin); },
    text() {
      const k = this.koenigin ? `Königin ${[this.koenigin.farbe, this.koenigin.jahrgang].filter(Boolean).join(' ')}` : '';
      return [aufbauText(this.beute?.zargen) || 'Aufbau unbekannt', k].filter(Boolean).join(', ');
    },
  },
  data: () => ({ arten: ARTEN }),
});
