// HFtools WEFAX — détection des signaux APT de début et de fin de transmission dans les lignes décodées.
//
// Signal de début : alternance noir/blanc à 300 Hz (IOC 576) ou 675 Hz (IOC 288), environ 5 s.
// Signal de fin   : alternance à 450 Hz, environ 5 s.
// Dans une ligne de durée T, une alternance à f Hz donne f·T périodes : à 120 LPM (T = 0,5 s),
// 150 périodes pour 300 Hz, 225 pour 450 Hz, 337,5 pour 675 Hz. On mesure la part de la puissance
// (hors moyenne) de la ligne concentrée autour de ces fréquences (± 2 cases). Une ligne « tonale »
// dépasse SCORE_MIN ; il faut MIN_SECONDS de lignes tonales consécutives (une ligne manquée tolérée).
// Lecture seule : les lignes ne sont pas modifiées. Aucun changement du démodulateur.

import { phasingSignature } from './wefax-drift.js?v=06a';

const SCORE_MIN = 0.3;
const PHASING_ROWS = 10;     // lignes de phasage cohérentes (≈ 5 s) pour signaler un début par le phasage
const PHASING_TOL = 6;       // px : dispersion admise de la position de l'impulsion
const MIN_SECONDS = 3;

function dftPowerBand(x, k0, half) {
  // Puissance de la DFT de x (déjà centré) sur les cases [k0-half, k0+half].
  const n = x.length;
  let p = 0;
  for (let k = Math.max(1, Math.round(k0 - half)); k <= Math.round(k0 + half); k++) {
    let re = 0, im = 0;
    const w = 2 * Math.PI * k / n;
    // récurrence trigonométrique (rapide, suffisante ici)
    const cw = Math.cos(w), sw = Math.sin(w);
    let c = 1, s = 0;
    for (let i = 0; i < n; i++) {
      re += x[i] * c; im -= x[i] * s;
      const c2 = c * cw - s * sw; s = s * cw + c * sw; c = c2;
    }
    p += re * re + im * im;
  }
  return p;
}

/** Part de la puissance d'une ligne aux fréquences APT. */
export function aptScores(row, lineSeconds) {
  const n = row.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += row[i];
  mean /= n;
  const x = new Float64Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) { x[i] = row[i] - mean; total += x[i] * x[i]; }
  if (total < n * 4) return {start576: 0, start288: 0, stop: 0};   // ligne quasi uniforme
  const tot = total * n / 2;   // Parseval : somme |X_k|² (k = 1..n/2) = n/2 · Σ x²
  const band = f => Math.min(1, dftPowerBand(x, f * lineSeconds, 2) / tot);
  return {start576: band(300), start288: band(675), stop: band(450)};
}

/**
 * Suit les lignes et signale :
 *  - {type:'start', ioc, endRow}  à la fin d'un signal de début (endRow = première ligne après le signal) ;
 *  - {type:'stop', startRow}      dès qu'un signal de fin est confirmé (startRow = première ligne du signal) ;
 *  - {type:'phasing', firstRow}   dès que PHASING_ROWS lignes de phasage cohérentes se suivent (second déclencheur,
 *    utile quand le signal de début est manqué : réception prise en cours, égaliseur en cours de recalage…).
 */
export class AptWatcher {
  constructor(lineSeconds) {
    this.lineSeconds = lineSeconds;
    this.minRows = Math.ceil(MIN_SECONDS / lineSeconds);
    this.reset();
  }
  reset() {
    this.run = {kind: null, first: -1, count: 0, miss: 0};
    this.stopFired = false;
    this.ph = {first: -1, count: 0, miss: 0, center: null, fired: false};
  }
  _phasing(row, y) {
    const sig = phasingSignature(row), p = this.ph, w = row.length;
    const near = sig && p.center !== null && Math.abs(((sig.center - p.center + 1.5 * w) % w) - w / 2) <= PHASING_TOL;
    if (sig && (p.count === 0 || near)) {
      if (p.count === 0) { p.first = y; p.center = sig.center; }
      p.count++; p.miss = 0;
    } else if (p.count && p.miss < 2) { p.miss++; }
    else { this.ph = {first: sig ? y : -1, count: sig ? 1 : 0, miss: 0, center: sig ? sig.center : null, fired: false}; }
    if (this.ph.count >= PHASING_ROWS && !this.ph.fired) { this.ph.fired = true; return {type: 'phasing', firstRow: this.ph.first, rows: this.ph.count}; }
    return null;
  }
  /** @returns événement ou null */
  push(row, y) {
    const phEv = this._phasing(row, y);
    const s = aptScores(row, this.lineSeconds);
    let kind = null;
    if (s.start576 >= SCORE_MIN) kind = 'start576';
    else if (s.start288 >= SCORE_MIN) kind = 'start288';
    else if (s.stop >= SCORE_MIN) kind = 'stop';
    const r = this.run;
    let ev = null;
    if (kind && kind === r.kind) { r.count++; r.miss = 0; }
    else if (!kind && r.kind && r.miss === 0 && r.count >= 2) { r.miss = 1; }   // une ligne manquée tolérée
    else {
      // Fin d'une suite : un signal de début confirmé se termine ici.
      if (r.kind && r.kind.startsWith('start') && r.count >= this.minRows) {
        ev = {type: 'start', ioc: r.kind === 'start288' ? 288 : 576, endRow: y - r.miss, firstRow: r.first, rows: r.count};
      }
      if (kind) { this.run = {kind, first: y, count: 1, miss: 0}; }
      else this.run = {kind: null, first: -1, count: 0, miss: 0};
      if (kind !== 'stop') this.stopFired = false;
    }
    if (this.run.kind === 'stop' && this.run.count >= this.minRows && !this.stopFired) {
      this.stopFired = true;
      ev = {type: 'stop', startRow: this.run.first, rows: this.run.count};
    }
    return ev || phEv;
  }
}
