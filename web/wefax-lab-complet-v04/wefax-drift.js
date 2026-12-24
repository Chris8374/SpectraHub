/* HFtools V0.6a-exp — P2 : mesure de la dérive d'horloge et des ruptures.
 *
 * Principe : deux lignes WEFAX voisines contiennent des structures communes
 * (traits, bords, textes). Une erreur de période décale ces structures d'une
 * quantité presque constante par ligne (dérive) ; une perte ou un ajout
 * d'échantillons les décale brusquement entre deux lignes (rupture).
 *
 *  - Dérive : décalage entre la ligne y-8 et la ligne y (corrélation circulaire
 *    normalisée des contours), médiane robuste sur une fenêtre glissante.
 *    Elle n'est « validée » que si l'incertitude est faible et si les deux
 *    moitiés de la fenêtre concordent.
 *  - Rupture : saut entre deux lignes adjacentes, confirmé par des comparaisons
 *    de part et d'autre (lignes strictement avant / strictement après) et par
 *    la cohérence interne des lignes avant et des lignes après.
 *
 * Ce module ne modifie jamais les lignes reçues ; il fournit des mesures et une
 * correction géométrique que l'affichage peut appliquer ou ignorer.
 * Aucune dépendance au DOM : utilisable dans Node pour les tests.
 */

const K_DRIFT = 8;           // paires courtes : estimation grossière (sensible au contenu)
const R_DRIFT = 24;          // recherche ± px pour la paire courte (≈ ±1600 ppm)
const K_FINE = 32;           // paires longues : seules les structures verticales persistantes
const B_FINE = 4;            // comptent ; moyenne de 4 lignes à chaque extrémité
const R_FINE = 12;           // recherche ± px autour de la prédiction grossière
const R_NEAR = 6;            // recherche rapide ± px entre lignes voisines
const R_JUMP = 220;          // recherche étendue ± px (ruptures)
const MIN_CORR = 0.5;        // corrélation minimale d'une mesure
const MIN_PROM = 0.12;       // marge du pic sur le second pic (hors ±3 px)
const MAX_SE_PPM = 15;       // incertitude maximale pour valider
const JUMP_MIN_PX = 3;       // taille minimale d'une rupture
const LOOKAHEAD = 4;         // lignes nécessaires après une rupture candidate

function prep(row) {
  // Contours horizontaux : lissage sur 5 pixels puis différence sur 3 pixels
  // (réduit le bruit de démodulation sans déplacer les contours).
  const w = row.length, sm = new Float32Array(w), f = new Float32Array(w);
  let acc = 0;
  for (let k = -2; k <= 2; k++) acc += row[(k + w) % w];
  for (let x = 0; x < w; x++) { sm[x] = acc / 5; acc += row[(x + 3) % w] - row[(x - 2 + w) % w]; }
  let mean = 0;
  for (let x = 0; x < w; x++) { f[x] = sm[(x + 3) % w] - sm[x]; mean += f[x]; }
  mean /= w;
  let e = 0;
  for (let x = 0; x < w; x++) { f[x] -= mean; e += f[x] * f[x]; }
  return {f, e};
}

function average(list) {
  const w = list[0].f.length, f = new Float32Array(w);
  for (const it of list) for (let x = 0; x < w; x++) f[x] += it.f[x];
  let e = 0; for (let x = 0; x < w; x++) e += f[x] * f[x];
  return {f, e};
}

// Corrélation circulaire normalisée de b par rapport à a, pour s dans [center-R, center+R].
// Retourne le décalage s (sous-pixel) tel que b[x] ≈ a[x - s].
function xcorr(A, B, R, center = 0) {
  const a = A.f, b = B.f, w = a.length;
  if (A.e <= 0 || B.e <= 0) return null;
  const norm = Math.sqrt(A.e * B.e);
  const n = 2 * R + 1, cc = new Float64Array(n);
  const c0 = Math.round(center);
  for (let k = 0; k < n; k++) {
    const s = c0 + k - R;
    const sh = ((s % w) + w) % w;
    let acc = 0;
    // b[x] vs a[x - s]
    let ia = (w - sh) % w;
    for (let x = 0; x < w; x++) {
      acc += b[x] * a[ia];
      if (++ia === w) ia = 0;
    }
    cc[k] = acc / norm;
  }
  let i = 0;
  for (let k = 1; k < n; k++) if (cc[k] > cc[i]) i = k;
  let second = -Infinity;
  for (let k = 0; k < n; k++) if (Math.abs(k - i) > 3 && cc[k] > second) second = cc[k];
  let sub = 0;
  if (i > 0 && i < n - 1) {
    const l = cc[i - 1], c = cc[i], r = cc[i + 1], den = l - 2 * c + r;
    if (den < 0) sub = Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / den));
  }
  const edge = i === 0 || i === n - 1;
  return {shift: c0 + i - R + sub, corr: cc[i], prom: cc[i] - (second === -Infinity ? 0 : second), edge};
}

/**
 * Signature stricte d'une ligne de phasage WEFAX : ligne presque uniforme
 * (≥ 85 % au niveau de fond) avec UNE seule impulsion de l'autre niveau,
 * large de 2,5 à 8 % de la ligne (≈ 12 à 40 ms pour une ligne de 500 ms).
 * Les motifs d'une mire ou d'une carte ne remplissent pas ces conditions.
 * Retourne {center, width, polarity} ou null.
 */
export function phasingSignature(row) {
  const w = row.length, sm = new Float32Array(w);
  let acc = 0; const H = 4;
  for (let k = -H; k <= H; k++) acc += row[(k + w) % w];
  for (let x = 0; x < w; x++) { sm[x] = acc / (2 * H + 1); acc += row[(x + H + 1) % w] - row[(x - H + w) % w]; }
  const hist = new Uint32Array(256); for (let x = 0; x < w; x++) hist[Math.max(0, Math.min(255, Math.round(sm[x])))]++;
  let c = 0, m = 0; for (; m < 256; m++) { c += hist[m]; if (c >= w / 2) break; }
  let polarity; if (m < 100) polarity = 1; else if (m > 155) polarity = -1; else return null;
  let bg = 0; const isPulse = new Uint8Array(w);
  for (let x = 0; x < w; x++) { const d = (sm[x] - m) * polarity; if (Math.abs(sm[x] - m) < 45) bg++; if (d > 90) isPulse[x] = 1; }
  if (bg < 0.85 * w) return null;
  let start = 0; while (start < w && isPulse[start]) start++;       // commencer hors impulsion
  if (start === w) return null;
  const runs = []; let len = 0, runStart = -1, total = 0;
  for (let k = 1; k <= w; k++) {
    const x = (start + k) % w;
    if (isPulse[x]) { if (len === 0) runStart = x; len++; total++; }
    else if (len) { runs.push({s: runStart, len}); len = 0; }
  }
  if (!runs.length) return null;
  runs.sort((a, b) => b.len - a.len);
  const main = runs[0];
  if (main.len < 0.025 * w || main.len > 0.08 * w) return null;
  if (total - main.len > 0.01 * w) return null;
  return {center: (main.s + main.len / 2) % w, width: main.len, polarity};
}

function median(a) {
  if (!a.length) return NaN;
  const s = Float64Array.from(a).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export class WefaxDrift {
  /**
   * @param {object} o width (px), samplesPerPixel, sampleRate, lineSeconds
   */
  constructor({width, samplesPerPixel, sampleRate, lineSeconds = 0.5}) {
    this.width = width;
    this.samplesPerPixel = samplesPerPixel;
    this.sampleRate = sampleRate;
    this.lineSeconds = lineSeconds;
    this.feats = [];              // anneau des contours récents (index = y)
    this.energy = [];
    this.meas = [];               // {y, d (px/ligne), corr}
    this.ruptures = [];           // validées
    this.rejected = [];           // candidates écartées (diagnostic)
    this.pending = [];            // candidates en attente de lignes
    this.lastY = -1;
    this.rowsMeasurable = 0;
    this.rowsSeen = 0;
    this.applied = null;          // {ppm, pxPerLine, fromRow, se}
    this.appliedHistory = [];
    this.estimate = {status: 'mesure', ppm: NaN, pxPerLine: NaN, sePpm: NaN, n: 0, validated: false};
    this.blindSpans = [];         // intervalles sans mesure possible (contenu uniforme ou bruit)
    this._blindStart = -1;
    this.version = 0;             // incrémenté à chaque changement de correction
  }

  _feat(y) { return this.feats[y]; }

  push(row, y = this.lastY + 1) {
    this.lastY = y;
    this.rowsSeen++;
    this.feats[y] = prep(row);
    this.phasingRows = this.phasingRows || new Map();
    const sig = phasingSignature(row);
    if (sig) { this.phasingRows.set(y, true); (this.phasingCenters ||= []).push({y, c: sig.center}); }
    if (this.phasingRows.size > 4000) this.phasingRows.clear();
    // Ne conserver qu'une fenêtre de contours (mémoire bornée).
    const drop = y - (K_FINE + B_FINE + LOOKAHEAD + 12);
    if (drop >= 0) this.feats[drop] = undefined;

    const d0 = Number.isFinite(this.estimate.pxPerLine) ? this.estimate.pxPerLine : 0;

    // 1) Ruptures : comparaison y-1 → y (rupture à la frontière des lignes) et
    //    y-2 → y (rupture au milieu de la ligne y-1, qui est alors « mixte »).
    let near = null;
    for (const gap of [1, 2]) {
      const a = this._feat(y - gap), b = this._feat(y);
      if (!a || !b) continue;
      let m = xcorr(a, b, R_NEAR, d0 * gap);
      if (gap === 1) near = m;
      const suspicious = !m || m.corr < MIN_CORR || m.edge || Math.abs(m.shift - d0 * gap) >= JUMP_MIN_PX;
      if (!suspicious) continue;
      const wide = xcorr(a, b, R_JUMP, d0 * gap);
      if (gap === 1 && wide && wide.corr >= MIN_CORR) near = wide;
      if (wide && wide.corr >= MIN_CORR && wide.prom >= MIN_PROM && Math.abs(wide.shift - d0 * gap) >= JUMP_MIN_PX) {
        const row = gap === 1 ? y : y - 1;   // première ligne touchée
        const J = wide.shift - d0 * gap;
        const dup = this.pending.find(c => Math.abs(c.y - row) <= 1 && Math.abs(c.J - J) <= 3);
        if (dup) { if (wide.corr > dup.corr1) Object.assign(dup, {y: Math.min(dup.y, row), J, corr1: wide.corr}); }
        else this.pending.push({y: row, J, corr1: wide.corr});
      }
    }
    const measurable = near && near.corr >= MIN_CORR;
    if (measurable) this.rowsMeasurable++;
    if (!measurable && this._blindStart < 0) this._blindStart = y;
    if (measurable && this._blindStart >= 0) {
      if (y - this._blindStart >= 4) this.blindSpans.push([this._blindStart, y - 1]);
      this._blindStart = -1;
    }

    // 2) Paires courtes (estimation grossière) : moyenne de 4 lignes à chaque
    //    extrémité pour résister au bruit de démodulation des cartes HF.
    if (y >= K_DRIFT + 3) {
      const A = [], Bl = [];
      for (let k = 0; k < 4; k++) { A.push(this._feat(y - K_DRIFT - k)); Bl.push(this._feat(y - k)); }
      if (A.every(Boolean) && Bl.every(Boolean) && !this._crossesRupture(y - K_DRIFT - 3, y)) {
        const m = xcorr(average(A), average(Bl), R_DRIFT, d0 * K_DRIFT);
        if (m && !m.edge && m.corr >= 0.35 && m.prom >= 0.1) {
          let ph = true;
          for (let k = 0; k < 4 && ph; k++) ph = this.phasingRows.get(y - k) && this.phasingRows.get(y - K_DRIFT - k);
          this.meas.push({y, span: K_DRIFT + 3, d: m.shift / K_DRIFT, corr: m.corr, ph: !!ph});
          if (this.meas.length > 6000) this.meas.splice(0, this.meas.length - 6000);
        }
      }
    }
    // 2b) Paires longues (mesure fine, sans biais de contenu mesurable), centrées
    //     sur l'estimation grossière : n'utilisent que des lignes d'image.
    const coarse = this._coarse();
    if (coarse !== null && y >= K_FINE + B_FINE) {
      const A = [], Bl = [];
      for (let k = 0; k < B_FINE; k++) { A.push(this._feat(y - K_FINE - k)); Bl.push(this._feat(y - k)); }
      if (A.every(Boolean) && Bl.every(Boolean) && !this._crossesRupture(y - K_FINE - B_FINE + 1, y)) {
        const center = coarse * K_FINE;
        const m = xcorr(average(A), average(Bl), R_FINE, center);
        if (m && !m.edge && m.corr >= 0.25 && m.prom >= 0.08)
          (this.fine ||= []).push({y, span: K_FINE + B_FINE, d: m.shift / K_FINE, corr: m.corr});
        if (this.fine && this.fine.length > 6000) this.fine.splice(0, this.fine.length - 6000);
      }
    }

    // 3) Validation des ruptures candidates dont les lignes suivantes sont arrivées.
    //    Deux candidates distantes de moins de 7 lignes sont regroupées : leurs
    //    lignes « avant » et « après » se chevauchent, elles sont validées
    //    ensemble (saut total) puis rapportées comme un groupe.
    let changed = false;
    this.pending.sort((a, b) => a.y - b.y);
    for (let i = 0; i + 1 < this.pending.length; i++) {
      const a = this.pending[i], b = this.pending[i + 1];
      if (b.y - a.y < 7) {
        const mem = [...(a.members || [{row: a.y, px: +a.J.toFixed(1)}]), ...(b.members || [{row: b.y, px: +b.J.toFixed(1)}])];
        // Une même rupture vue deux fois (ligne mixte) : garder la mesure la plus grande.
        b.members = mem.filter((m, k) => !mem.some((o, j) => j !== k && Math.abs(o.row - m.row) <= 1 && Math.abs(o.px) > Math.abs(m.px)));
        b.first = Math.min(a.first ?? a.y, b.first ?? b.y); b.y = Math.max(a.y, b.y);
        b.corr1 = Math.min(a.corr1, b.corr1); b.cluster = true;
        this.pending.splice(i, 1); i--;
      }
    }
    this.pending = this.pending.filter(c => {
      if (y < (c.last ?? c.y) + LOOKAHEAD) return true;
      changed = this._validateRupture(c) || changed;
      return false;
    });

    // 4) Estimation de dérive.
    changed = this._updateEstimate() || changed;
    if (changed) this.version++;
    return changed;
  }

  /** Dérive mesurée sur une marge confirmée par P1 (positions brutes par bloc de 16 lignes). */
  _marginEstimate() {
    const pts = this.anchorProvider ? this.anchorProvider() : [];
    if (pts.length < 8) return null;
    const W = this.width;
    // Déroulement circulaire autour du premier point.
    let prev = pts[0].x; const P = pts.map(p => { let x = p.x; while (x - prev > W / 2) x -= W; while (prev - x > W / 2) x += W; prev = x; return {y: p.y, x}; });
    const fit = a => { const n = a.length; let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const p of a) { sx += p.y; sy += p.x; sxx += p.y * p.y; sxy += p.y * p.x; }
      const d = n * sxx - sx * sx; const b = d ? (n * sxy - sx * sy) / d : 0; return {b, a: (sy - b * sx) / n, sxx: sxx - sx * sx / n}; };
    let f = fit(P);
    const kept = P.filter(p => Math.abs(p.x - f.a - f.b * p.y) <= 6);
    if (kept.length < 8) return null;
    f = fit(kept);
    const res = kept.map(p => p.x - f.a - f.b * p.y);
    const sigma = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / Math.max(1, kept.length - 2));
    const seSlope = sigma / Math.sqrt(Math.max(1e-9, f.sxx));
    const span = kept[kept.length - 1].y - kept[0].y;
    const ppm = f.b / W * 1e6, sePpm = Math.hypot(seSlope / W * 1e6, 1);
    const validated = span >= 192 && sePpm <= 6 && Math.abs(ppm) <= 1500;
    return {n: kept.length, ppm, pxPerLine: f.b, sePpm, span, validated, status: validated ? 'validée' : 'mesure', halvesPpm: null};
  }

  _coarse() {
    const im = this.meas.filter(m => !m.ph).slice(-200);
    if (im.length >= 8) return median(im.map(m => m.d));
    const ph = this.meas.filter(m => m.ph);
    return ph.length >= 8 ? median(ph.map(m => m.d)) : null;
  }

  _crossesRupture(a, b) {
    return this.ruptures.some(r => r.row >= a && r.row - 1 <= b) || this.pending.some(c => c.y >= a && c.y - 1 <= b);
  }

  _validateRupture(c) {
    const first = c.first ?? c.y, last = c.y;
    const y = first, d = Number.isFinite(this.estimate.pxPerLine) ? this.estimate.pxPerLine : 0;
    // Ignore une candidate collée à une rupture déjà validée (même événement).
    if (this.ruptures.some(r => Math.abs(r.row - y) <= 2 && Math.abs(r.px - c.J) <= 3)) return false;
    let J1 = c.J;
    if (c.cluster) {
      // Groupe : le saut total se mesure directement entre la dernière ligne sûre
      // avant le groupe et la première ligne sûre après.
      const a = this._feat(first - 2), b = this._feat(last + 1);
      const span = last + 1 - (first - 2);
      const m = a && b ? xcorr(a, b, R_JUMP, d * span) : null;
      if (m && m.corr >= 0.35) J1 = m.shift - d * span;
    }
    // Lignes strictement avant (≤ first-2) contre lignes strictement après (≥ last+1) :
    // les lignes first-1 … last peuvent être mixtes et sont ignorées.
    const J = [];
    for (let k = 0; k <= 3; k++) {
      const a = this._feat(first - 2 - k), b = this._feat(last + 1 + k);
      if (!a || !b) continue;
      const span = (last + 1 + k) - (first - 2 - k);
      const m = xcorr(a, b, 10, J1 + d * span);
      // La paire la plus proche (k = 0) doit être nette ; les paires plus
      // espacées, où le contenu a davantage changé, confirment seulement.
      if (m && !m.edge && m.corr >= 0.2) J.push({j: m.shift - d * span, k, corr: m.corr});
    }
    // Cohérence interne : lignes avant entre elles, lignes après entre elles.
    const before = this._feat(first - 4) && this._feat(first - 2) ? xcorr(this._feat(first - 4), this._feat(first - 2), 6, 2 * d) : null;
    const after = this._feat(last + 1) && this._feat(last + 3) ? xcorr(this._feat(last + 1), this._feat(last + 3), 6, 2 * d) : null;
    const stableBefore = before && before.corr >= 0.4 && Math.abs(before.shift - 2 * d) < 2;
    const stableAfter = after && after.corr >= 0.4 && Math.abs(after.shift - 2 * d) < 2;
    // Comparaison de blocs (4 lignes moyennées de chaque côté) : plus robuste
    // quand le contenu change vite au voisinage de la rupture.
    {
      const A = [], Bk = [];
      for (let k = 0; k < 4; k++) { A.push(this._feat(first - 2 - k)); Bk.push(this._feat(last + 1 + k)); }
      if (A.every(Boolean) && Bk.every(Boolean)) {
        const span = (last + 1 + 1.5) - (first - 2 - 1.5);
        const m = xcorr(average(A), average(Bk), 10, J1 + d * span);
        if (m && !m.edge && m.corr >= 0.2) J.push({j: m.shift - d * span, k: 'bloc', corr: m.corr});
      }
    }
    const agreeK = J.filter(o => Math.abs(o.j - J1) <= (o.k === 0 ? 2.5 : 3.5));
    const agree = agreeK.map(o => o.j);
    // Confirmation : deux comparaisons concordantes dont une nette (corr ≥ 0,40),
    // ou trois comparaisons concordantes (contenu qui change vite autour de la rupture).
    const confirmed = (agree.length >= 2 && agreeK.some(o => o.corr >= 0.4)) || agree.length >= 3;
    const ok = confirmed && stableBefore && stableAfter && Math.abs(J1) >= JUMP_MIN_PX;
    if (!ok) {
      this.rejected.push({row: y, px: +J1.toFixed(1), reason:
        !confirmed ? 'non confirmée de part et d’autre' : !stableBefore ? 'lignes précédentes instables' : 'lignes suivantes instables',
        checks: J.map(o => ({k: o.k, px: +o.j.toFixed(1), corr: +o.corr.toFixed(2)}))});
      if (this.rejected.length > 400) this.rejected.shift();
      return false;
    }
    const px = median(agree);
    if (Math.abs(px) < JUMP_MIN_PX) {
      this.rejected.push({row: y, px: +px.toFixed(1), reason: 'saut confirmé inférieur au seuil'});
      return false;
    }
    const samples = px * this.samplesPerPixel;
    const rupture = {
      row: y,
      px: +px.toFixed(2),
      samples: Math.round(samples),
      ms: +(samples / this.sampleRate * 1000).toFixed(2),
      kind: px < 0 ? 'perte' : 'ajout',
      timeS: +(y * this.lineSeconds).toFixed(2),
      corr: +c.corr1.toFixed(2),
      confirmations: agree.length
    };
    if (c.cluster) { rupture.group = c.members; rupture.lastRow = last; }
    this.ruptures.push(rupture);
    // Retire les mesures de dérive qui enjambent cette rupture.
    this.meas = this.meas.filter(m => !(m.y >= first - 1 && m.y - m.span < last + 1));
    if (this.fine) this.fine = this.fine.filter(m => !(m.y >= first - 1 && m.y - m.span < last + 1));
    return true;
  }

  _stats(list, overlap) {
    const ds = list.map(m => m.d), n = ds.length, W = this.width;
    const med = median(ds);
    const mad = median(ds.map(v => Math.abs(v - med))) * 1.4826;
    const nEff = Math.max(1, n / overlap); // paires chevauchantes : mesures corrélées
    const sePx = (mad || 0.01) / Math.sqrt(nEff);
    const half = n >> 1;
    const h1 = median(ds.slice(0, half)) / W * 1e6, h2 = median(ds.slice(half)) / W * 1e6;
    return {n, pxPerLine: med, ppm: med / W * 1e6, sePpm: sePx / W * 1e6, halvesPpm: [h1, h2]};
  }

  _updateEstimate() {
    // Deux sources séparées :
    //  - « phasage » : paires de lignes de phasage, sans biais de contenu ;
    //  - « image » : paires de lignes d'image ; le contenu (diagonales) ajoute un
    //    biais local, d'où une incertitude systématique minimale de 8 ppm et une
    //    estimation cumulée (pas de fenêtre glissante courte).
    const ph = this.meas.filter(m => m.ph), im = this.fine || [];
    const P = ph.length >= 8 ? this._stats(ph, K_DRIFT) : null;
    const I = im.length >= 8 ? this._stats(im, 8) : null;
    if (P) { P.validated = P.n >= 16 && P.sePpm <= 5; P.status = P.validated ? 'validée' : 'mesure'; }
    if (I) {
      // Biais résiduel mesuré sur mire et cartes : ≤ 2 ppm → plancher de 3 ppm.
      const stat = I.sePpm; I.sePpm = Math.hypot(stat, 3); I.statSePpm = stat;
      const agree = Math.abs(I.halvesPpm[0] - I.halvesPpm[1]) <= Math.max(15, 3 * I.sePpm);
      I.status = I.n < 40 ? 'mesure' : I.sePpm > 10 ? 'incertaine' : !agree ? 'instable' : Math.abs(I.ppm) > 1500 ? 'hors plage' : 'validée';
      I.validated = I.status === 'validée';
    }
    const M = this._marginEstimate();
    // Source retenue : parmi les mesures validées, la plus précise ; sinon la
    // meilleure mesure en cours (affichée, jamais appliquée).
    const cands = [[P, 'phasage'], [M, 'marge'], [I, 'image']].filter(([e]) => e);
    const valid = cands.filter(([e]) => e.validated).sort((a, b) => a[0].sePpm - b[0].sePpm);
    let best = null, source = null;
    if (valid.length) [best, source] = valid[0];
    else if (cands.length) [best, source] = cands.sort((a, b) => a[0].sePpm - b[0].sePpm)[0];
    const est = best ? {status: best.status, ppm: best.ppm, pxPerLine: best.pxPerLine, sePpm: best.sePpm, n: best.n,
      validated: !!best.validated, source, halvesPpm: best.halvesPpm} :
      {status: 'mesure', ppm: NaN, pxPerLine: NaN, sePpm: NaN, n: 0, validated: false, source: null};
    est.byPhasing = P ? {n: P.n, ppm: P.ppm, sePpm: P.sePpm, validated: P.validated} : null;
    est.byImage = I ? {n: I.n, ppm: I.ppm, sePpm: I.sePpm, statSePpm: I.statSePpm, validated: I.validated, status: I.status} : null;
    est.byMargin = M ? {n: M.n, ppm: M.ppm, sePpm: M.sePpm, spanRows: M.span, validated: M.validated} : null;
    if (P && P.validated && I && I.validated && Math.abs(P.ppm - I.ppm) > 3 * Math.hypot(P.sePpm, I.sePpm))
      est.disagreement = +(I.ppm - P.ppm).toFixed(1);
    this.estimate = est;
    // Correction appliquée : uniquement une estimation validée, et seulement si
    // elle diffère nettement de la précédente (pas de retouches répétées).
    // Une estimation validée mais non significativement différente de zéro
    // (|ppm| < 2 σ) n'est pas appliquée : corriger serait ajouter du bruit.
    est.significant = est.validated && Math.abs(est.ppm) >= 2 * est.sePpm;
    if (est.validated && !est.significant && !this.applied) est.status = 'validée (≈ 0, non appliquée)';
    if (est.validated && est.significant) {
      const prev = this.applied;
      const better = prev && est.sePpm < prev.se / 2;
      const keepPhasing = prev && prev.source === 'phasage' && source !== 'phasage' && Math.abs(est.ppm - prev.ppm) <= 3 * Math.hypot(est.sePpm, prev.se);
      const minStep = Math.max(2, 2 * est.sePpm);
      if (!keepPhasing && (!prev || better || Math.abs(est.ppm - prev.ppm) > minStep)) {
        this.applied = {ppm: est.ppm, pxPerLine: est.pxPerLine, se: est.sePpm, fromRow: this.lastY, source};
        this.appliedHistory.push({row: this.lastY, ppm: +est.ppm.toFixed(1), sePpm: +est.sePpm.toFixed(1), source});
        return true;
      }
    }
    return false;
  }

  /** Somme des ruptures validées jusqu'à la ligne y incluse (px). */
  cumulativeRupture(y) {
    let s = 0;
    for (const r of this.ruptures) if (r.row <= y) s += r.px;
    return s;
  }

  /**
   * Correction horizontale (px) à appliquer à la ligne y pour annuler la dérive
   * validée et/ou les ruptures validées. Positive = déplacer vers la droite.
   */
  correction(y, {drift = true, ruptures = false} = {}) {
    let c = 0;
    if (drift && this.applied) c -= this.applied.pxPerLine * y;
    if (ruptures) c -= this.cumulativeRupture(y);
    return c;
  }

  /**
   * Correction de test (meilleure estimation disponible, même non validée).
   * Sert UNIQUEMENT à éprouver la persistance d'un repère (P1) ; elle n'est
   * jamais appliquée à l'image.
   */
  testCorrection(y) {
    const d = Number.isFinite(this.estimate.pxPerLine) ? this.estimate.pxPerLine : 0;
    return -d * y - this.cumulativeRupture(y);
  }

  summary() {
    const e = this.estimate;
    return {
      rowsSeen: this.rowsSeen,
      rowsMeasurable: this.rowsMeasurable,
      measurableFraction: this.rowsSeen ? +(this.rowsMeasurable / this.rowsSeen).toFixed(3) : 0,
      drift: {
        status: e.status, validated: e.validated,
        ppm: Number.isFinite(e.ppm) ? +e.ppm.toFixed(1) : null,
        sePpm: Number.isFinite(e.sePpm) ? +e.sePpm.toFixed(1) : null,
        pxPerLine: Number.isFinite(e.pxPerLine) ? +e.pxPerLine.toFixed(4) : null,
        measuredLineMs: Number.isFinite(e.ppm) ? +(this.lineSeconds * 1000 * (1 + e.ppm * 1e-6)).toFixed(4) : null,
        n: e.n, source: e.source,
        halvesPpm: e.halvesPpm ? e.halvesPpm.map(v => +v.toFixed(1)) : null,
        byPhasing: e.byPhasing ? {n: e.byPhasing.n, ppm: +e.byPhasing.ppm.toFixed(1), sePpm: +e.byPhasing.sePpm.toFixed(1), validated: e.byPhasing.validated} : null,
        byImage: e.byImage ? {n: e.byImage.n, ppm: +e.byImage.ppm.toFixed(1), sePpm: +e.byImage.sePpm.toFixed(1), status: e.byImage.status} : null,
        byMargin: e.byMargin ? {n: e.byMargin.n, ppm: +e.byMargin.ppm.toFixed(1), sePpm: +e.byMargin.sePpm.toFixed(1), spanRows: e.byMargin.spanRows, validated: e.byMargin.validated} : null,
        disagreementPpm: e.disagreement ?? null
      },
      applied: this.applied ? {ppm: +this.applied.ppm.toFixed(1), sePpm: +this.applied.se.toFixed(1), fromRow: this.applied.fromRow, source: this.applied.source} : null,
      appliedHistory: this.appliedHistory,
      ruptures: this.ruptures,
      rejectedCandidates: this.rejected.length,
      rejectedSample: this.rejected.slice(-20),
      blindSpans: this.blindSpans.slice(-50)
    };
  }
}
