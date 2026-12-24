/* HFtools SSTV V0.2c — égaliseur d’échos repris SANS MODIFICATION du WEFAX (wefax-cma.js, V0.6c-exp).
   Utilisé en option (Réglages ▸ Corriger l’image), uniquement pour le dessin de l’image : la recherche VIS reste sur
   l’audio non égalisé. Centre utilisé en SSTV : 1700 Hz (bande 1100-2300 Hz). */
/* HFtools V0.6c-exp — égaliseur d'échos aveugle (CMA normalisé), facultatif.
 *
 * Un signal WEFAX est une FM : son amplitude devrait être constante. Les échos
 * de la pièce (haut-parleur → micro) et la courbe de réponse du haut-parleur
 * et du micro la font fluctuer et déforment la fréquence instantanée à chaque
 * transition noir/blanc (traînées, détails dédoublés, bruit dans le blanc).
 * Le CMA adapte un filtre de 12 ms pour rendre l'amplitude de nouveau
 * constante, ce qui annule en grande partie ces échos.
 *
 * Chaîne : mélange à la porteuse → Butterworth 4 à 1100 Hz → décimation vers
 * ~8 kHz → CMA (96 coefficients complexes à 8 kHz) → interpolation →
 * remodulation à la fréquence d'origine. Le décodeur reçoit donc un audio
 * réel ordinaire ; ses filtres ne changent pas. Latence fixe d'environ 1 ms.
 * Le temps est conservé échantillon pour échantillon (aucun saut de ligne).
 */
export class CmaEqualizer {
  constructor({sampleRate, center = 1900, ms = 12, mu = 0.002, refTaps = 6}) {
    this.fs = sampleRate;
    this.D = Math.max(1, Math.round(sampleRate / 8000));
    this.fsd = sampleRate / this.D;
    this.N = Math.max(16, Math.round(ms * 1e-3 * this.fsd));
    this.mu = mu;
    this.REF = Math.min(refTaps, this.N - 1);
    this.sc = Math.cos(2 * Math.PI * center / sampleRate);
    this.ss = Math.sin(2 * Math.PI * center / sampleRate);
    this.oc = 1; this.os = 0;      // oscillateur de démodulation
    this.rc = 1; this.rs = 0;      // oscillateur de remodulation
    this.sos = [0.5412, 1.3066].map(Q => {
      const w0 = 2 * Math.PI * 1100 / sampleRate, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), a0 = 1 + al;
      return {b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0};
    });
    this.zi = [[0, 0], [0, 0]]; this.zq = [[0, 0], [0, 0]];
    this.phase = 0;                                    // position dans la période de décimation
    this.xr = new Float64Array(2 * this.N); this.xi = new Float64Array(2 * this.N); this.xp = 0;  // ligne à retard (doublée)
    this.wr = new Float64Array(this.N); this.wi = new Float64Array(this.N); this.wr[this.REF] = 1;
    this.nx = 0;                                       // énergie dans la ligne à retard
    this.p = 0;                                        // puissance (CAG lente)
    this.yPrevR = 0; this.yPrevI = 0; this.yCurR = 0; this.yCurI = 0;
    this.resets = 0; this.samples = 0;
    this.errAcc = 0; this.errN = 0; this.lastErr = null;
  }

  _decimated(ir, iq) {
    // CAG lente, initialisée sur le premier échantillon non nul.
    const pw = ir * ir + iq * iq;
    // CAG : moyenne exacte pendant le premier quart de seconde, puis lente.
    this.dn = (this.dn || 0) + 1;
    const warm = this.dn <= this.fsd / 4;
    // Saut de niveau (reprise après un silence, choc) : la CAG rattrape vite et
    // l'adaptation est suspendue, pour éviter toute divergence.
    const jump = !warm && (pw > 100 * this.p || pw < 0.001 * this.p);
    if (warm) this.p += (pw - this.p) / this.dn;
    else this.p += (pw - this.p) * (jump ? 0.05 : 0.0005);
    if (jump) this.hold = Math.round(this.fsd * 0.02);   // 20 ms sans adaptation
    const g = 1 / Math.sqrt(this.p + 1e-15);
    const ar = ir * g, ai = iq * g, N = this.N;
    // ligne à retard circulaire doublée : x[k] pour k = 0..N-1 = plus récent → plus ancien
    this.xp = (this.xp + N - 1) % N;
    const oldR = this.xr[this.xp], oldI = this.xi[this.xp];
    this.xr[this.xp] = this.xr[this.xp + N] = ar;
    this.xi[this.xp] = this.xi[this.xp + N] = ai;
    this.nx += ar * ar + ai * ai - oldR * oldR - oldI * oldI;
    if (this.nx < 0) this.nx = 0;
    let sr = 0, si = 0;
    const base = this.xp, wr = this.wr, wi = this.wi, xr = this.xr, xi = this.xi;
    for (let t = 0; t < N; t++) { const a = xr[base + t], b = xi[base + t]; sr += wr[t] * a + wi[t] * b; si += wr[t] * b - wi[t] * a; }
    const mod = sr * sr + si * si, e = mod - 1;
    // Pendant l'initialisation, sans signal ou juste après un saut de niveau :
    // ni contrôle de divergence ni adaptation (les coefficients ne bougent pas).
    if (warm || this.p < 1e-12) return [sr, si];
    if (this.hold > 0) { this.hold--; return [sr, si]; }
    if (!(mod < 100)) {            // sécurité : divergence → retour au filtre neutre
      wr.fill(0); wi.fill(0); wr[this.REF] = 1; this.resets++; (this.resetAt ||= []).push(+(this.samples / this.fs).toFixed(2));
      return [ar, ai];
    }
    const k = this.mu / (1e-3 + this.nx), er = sr * e * k, ei = si * e * k;
    for (let t = 0; t < N; t++) { const a = xr[base + t], b = xi[base + t]; wr[t] -= er * a + ei * b; wi[t] -= er * b - ei * a; }
    this.errAcc += e * e; this.errN++;
    if (this.errN >= this.fsd) { this.lastErr = Math.sqrt(this.errAcc / this.errN); this.errAcc = 0; this.errN = 0; }
    return [sr, si];
  }

  /** Égalise un bloc d'audio réel ; renvoie un bloc de même longueur. */
  process(block) {
    const out = new Float32Array(block.length);
    for (let n = 0; n < block.length; n++) {
      const x = Number.isFinite(block[n]) ? block[n] : 0;
      let xi = x * this.oc, xq = -x * this.os;
      const c = this.oc, s = this.os;
      this.oc = c * this.sc - s * this.ss; this.os = s * this.sc + c * this.ss;
      for (let t = 0; t < 2; t++) {
        const f = this.sos[t], a = this.zi[t], b = this.zq[t];
        const yi = f.b0 * xi + a[0]; a[0] = f.b1 * xi - f.a1 * yi + a[1]; a[1] = f.b2 * xi - f.a2 * yi; xi = yi;
        const yq = f.b0 * xq + b[0]; b[0] = f.b1 * xq - f.a1 * yq + b[1]; b[1] = f.b2 * xq - f.a2 * yq; xq = yq;
      }
      if (this.phase === 0) {
        this.yPrevR = this.yCurR; this.yPrevI = this.yCurI;
        [this.yCurR, this.yCurI] = this._decimated(xi, xq);
      }
      // interpolation linéaire entre les deux dernières sorties décimées (latence d'une période)
      const f = this.phase / this.D;
      const yr = this.yPrevR + (this.yCurR - this.yPrevR) * f, yi = this.yPrevI + (this.yCurI - this.yPrevI) * f;
      out[n] = 0.5 * (yr * this.rc - yi * this.rs);
      const rc = this.rc, rs = this.rs;
      this.rc = rc * this.sc - rs * this.ss; this.rs = rs * this.sc + rc * this.ss;
      if (++this.phase === this.D) this.phase = 0;
      if ((++this.samples & 8191) === 0) {
        let g = 1 / Math.hypot(this.oc, this.os); this.oc *= g; this.os *= g;
        g = 1 / Math.hypot(this.rc, this.rs); this.rc *= g; this.rs *= g;
      }
    }
    return out;
  }

  status() { return {resetAt: (this.resetAt || []).slice(0, 10), taps: this.N, decimation: this.D, residualError: this.lastErr === null ? null : +this.lastErr.toFixed(3), resets: this.resets}; }
}
