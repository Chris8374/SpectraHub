/* HFtools V0.6a-exp — P1 : calage horizontal sécurisé.
 *
 * Le calage horizontal ne modifie pas la géométrie : il fait seulement tourner
 * l'image pour placer un repère confirmé près du bord gauche. Il ne s'appuie
 * que sur deux repères, testés de façon stricte :
 *
 *  1. Phasage WEFAX : lignes presque uniformes portant UNE impulsion de 12 à
 *     40 ms (signature de phasingSignature). Il faut au moins 10 lignes de
 *     phasage sur 14, alignées à ±3 px après correction de dérive.
 *  2. Marge sombre persistante (cartes NOAA et similaires) : bande sombre étroite
 *     restant à ±5 px de sa position pendant au moins 192 lignes (≈ 96 s), après
 *     correction de dérive. Un bord de cercle ou un trait de mire, qui se
 *     déplace ou s'interrompt, ne remplit pas cette condition.
 *
 * Aucune pente n'est estimée ici (voir wefax-drift.js). Une fois un repère
 * confirmé, il est conservé : seul un phasage confirmé peut remplacer une marge.
 * Les preuves sont gardées en coordonnées brutes ; la position du repère est
 * recalculée avec la correction de dérive en vigueur, pour rester cohérente
 * si celle-ci est affinée.
 */
import { phasingSignature } from './wefax-drift.js?v=06a';

const TARGET_X = 80;          // position d'affichage du repère (comme la V0.5g)
const PH_WINDOW = 14, PH_MIN = 10, PH_TOL = 3;
const MG_BLOCK = 16, MG_MIN_BLOCKS = 12, MG_TOL = 5;

function wrap(x, w) { return ((x % w) + w) % w; }
function circMean(xs, w) {
  let c = 0, s = 0;
  for (const x of xs) { const a = 2 * Math.PI * x / w; c += Math.cos(a); s += Math.sin(a); }
  return wrap(Math.atan2(s, c) * w / (2 * Math.PI), w);
}
function circDev(x, ref, w) { let d = wrap(x - ref, w); if (d > w / 2) d -= w; return d; }

export class SafeSync {
  constructor(width) {
    this.width = width;
    this.phasing = [];        // {y, c} centres bruts des lignes de phasage
    this.margin = [];         // {y, x} positions brutes de la marge (par bloc de 16 lignes)
    this.anchor = null;       // {source, confidence, row, evidence}
    this.log = [];
    this.lastY = -1;
  }

  _note(row, text) {
    this.log.push({row, text});
    if (this.log.length > 200) this.log.shift();
  }

  /**
   * corr(y) : correction appliquée (px) ; test(y) : meilleure estimation, même
   * non validée, utilisée seulement pour éprouver la persistance d'un repère.
   */
  push(row, y, corr = () => 0, test = corr) {
    this.lastY = y;
    const w = this.width;
    const sig = phasingSignature(row);
    if (sig) this.phasing.push({y, c: sig.center});
    if (this.phasing.length > 400) this.phasing.shift();
    let changed = false;

    // 1) Phasage
    const recent = this.phasing.filter(p => p.y > y - PH_WINDOW);
    if (recent.length >= PH_MIN) {
      const xs = recent.map(p => p.c + test(p.y));
      const m = circMean(xs, w);
      const dev = xs.map(x => Math.abs(circDev(x, m, w)));
      const spread = Math.sqrt(dev.reduce((a, d) => a + d * d, 0) / dev.length);
      if (spread <= PH_TOL) {
        const conf = Math.min(1, recent.length / PH_WINDOW) * Math.max(0, 1 - spread / (2 * PH_TOL));
        if (!this.anchor || this.anchor.source !== 'phasage') {
          if (this.anchor) this._note(y, `marge remplacée par le phasage (plus fiable)`);
          this.anchor = {source: 'phasage', confidence: conf, row: y};
          this._note(y, `phasage confirmé (${recent.length} lignes, dispersion ${spread.toFixed(1)} px)`);
          changed = true;
        } else this.anchor.confidence = Math.max(this.anchor.confidence, conf);
      }
    }

    // 2) Marge sombre persistante (seulement sans phasage confirmé)
    if ((y + 1) % MG_BLOCK === 0 && (!this.anchor || this.anchor.source !== 'phasage')) {
      const cand = this._marginCandidate(y, test);
      if (cand) this.margin.push(cand); else this.margin.push({y: y - MG_BLOCK / 2, x: null});
      if (this.margin.length > 200) this.margin.shift();
      const last = this.margin.slice(-MG_MIN_BLOCKS);
      if (last.length === MG_MIN_BLOCKS) {
        const present = last.filter(b => b.x !== null);
        if (present.length >= MG_MIN_BLOCKS - 1) {
          const xs = present.map(b => b.x + test(b.y));
          const m = circMean(xs, w);
          const maxDev = Math.max(...xs.map(x => Math.abs(circDev(x, m, w))));
          if (maxDev <= MG_TOL && !this.anchor) {
            const score = present.reduce((a, b) => a + b.score, 0) / present.length;
            this.anchor = {source: 'marge', confidence: Math.min(1, score / 130) * (1 - maxDev / (2 * MG_TOL)), row: y};
            this._note(y, `marge sombre confirmée sur ${present.length * MG_BLOCK} lignes (écart max ${maxDev.toFixed(1)} px)`);
            changed = true;
          } else if (maxDev > MG_TOL && !this.anchor && y - (this._lastReject ?? -1e9) >= 160) {
            this._lastReject = y;
            this._note(y, `repère sombre non confirmé : écart ${maxDev.toFixed(0)} px > ${MG_TOL} px sur 192 lignes (motif de l’image ou marge instable)`);
          }
        }
      }
    }
    return changed;
  }

  _marginCandidate(y, corr) {
    // Profil moyen des 16 dernières lignes, chacune recalée par la correction en vigueur.
    const w = this.width, avg = new Float64Array(w);
    const rows = this._rows;
    if (!rows) return null;
    let n = 0;
    for (let k = 0; k < MG_BLOCK; k++) {
      const yy = y - k, r = rows(yy);
      if (!r) continue;
      const sh = Math.round(corr(yy));
      for (let x = 0; x < w; x++) avg[wrap(x + sh, w)] += r[x];
      n++;
    }
    if (n < MG_BLOCK / 2) return null;
    for (let x = 0; x < w; x++) avg[x] /= n;
    const P = new Float64Array(3 * w + 1);
    for (let x = 0; x < 3 * w; x++) P[x + 1] = P[x] + avg[x % w];
    const mean = (c, h) => (P[Math.ceil(c + h)] - P[Math.floor(c - h)]) / (Math.ceil(c + h) - Math.floor(c - h));
    let best = {score: -Infinity};
    for (let x = 0; x < w; x += 1) {
      const c = x + w, center = mean(c, 12), flank = (mean(c - 60, 12) + mean(c + 60, 12)) / 2;
      const score = flank - center;
      if (score > best.score) best = {score, x, center, flank};
    }
    if (best.score < 65 || !(best.center < 115 && best.flank > 125)) return null;
    // Position brute équivalente au centre du bloc.
    const yMid = y - MG_BLOCK / 2;
    return {y: yMid, x: wrap(best.x - corr(yMid), w), score: best.score};
  }

  /** Fournit l'accès aux lignes brutes (pour le profil de marge). */
  attachRows(getRow) { this._rows = getRow; }

  /** Décalage d'affichage (px) pour placer le repère à TARGET_X, ou 0. */
  offset(corr = () => 0) {
    if (!this.anchor) return 0;
    const w = this.width;
    let xs;
    if (this.anchor.source === 'phasage') xs = this.phasing.map(p => p.c + corr(p.y));
    else xs = this.margin.filter(b => b.x !== null).slice(-MG_MIN_BLOCKS).map(b => b.x + corr(b.y));
    if (!xs.length) return 0;
    const x = circMean(xs, w);
    let off = wrap(TARGET_X - x, w);
    if (off > w / 2) off -= w;
    return off;
  }

  /**
   * Positions brutes de la marge confirmée (pour la mesure de dérive P2).
   * Vide tant qu'aucune marge n'est confirmée : seul un repère persistant,
   * qui n'est pas un motif d'image, sert à mesurer la dérive.
   */
  anchorPoints() {
    if (!this.anchor || this.anchor.source !== 'marge') return [];
    return this.margin.filter(b => b.x !== null).map(b => ({y: b.y, x: b.x}));
  }

  label() {
    if (!this.anchor) return null;
    const pct = Math.round(100 * this.anchor.confidence);
    return `${this.anchor.source === 'phasage' ? 'Phasage' : 'Marge'} ${pct} %`;
  }

  summary() {
    return {
      anchor: this.anchor ? {source: this.anchor.source, confidence: +this.anchor.confidence.toFixed(2), row: this.anchor.row} : null,
      phasingRowsSeen: this.phasing.length,
      log: this.log.slice(-40)
    };
  }
}
