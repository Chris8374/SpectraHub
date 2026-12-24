// HFtools V0.6f-exp — aide à l'accord : spectre 1100-2700 Hz et double repère noir / blanc.
//
// Branché en parallèle sur la source audio (AnalyserNode) : ne modifie ni le décodage,
// ni l'enregistrement, ni le diagnostic. Les repères suivent les réglages « Tonalité
// centrale » et « Déviation » (1500 Hz noir / 2300 Hz blanc par défaut).
// L'écart affiché est mesuré sur les pics du spectre près de chaque repère.

const F_MIN = 1100, F_MAX = 2700;
const SEARCH = 250;       // Hz autour de chaque repère
const MIN_SNR = 15;       // dB au-dessus du plancher pour qu'un pic compte (V0.6f : 12 → 15, une bosse de bruit
                          // dans une carte presque sans noir passait le seuil et faussait l'écart)
const MAX_SPACING_ERR = 40; // Hz : écart noir-blanc toléré par rapport à 2 × déviation
const OK_HZ = 20, WARN_HZ = 60;

export class TuningAid {
  constructor(canvas, readout) {
    this.canvas = canvas; this.readout = readout;
    this.ctx = canvas.getContext('2d');
    this.analyser = null; this.timer = null;
    this.center = 1900; this.shift = 400;
    this.offset = null;     // écart lissé (Hz)
  }

  setTargets(center, shift) { this.center = Number(center); this.shift = Number(shift); }

  attach(context, sourceNode) {
    this.detach();
    const a = context.createAnalyser();
    a.fftSize = context.sampleRate > 24000 ? 16384 : 8192;   // ≈ 3 Hz par case
    a.smoothingTimeConstant = 0.6;
    a.minDecibels = -110; a.maxDecibels = -10;
    sourceNode.connect(a);
    this.analyser = a; this.sampleRate = context.sampleRate;
    this.buf = new Float32Array(a.frequencyBinCount);
    this.offset = null;
    this.timer = setInterval(() => this.update(), 125);
  }

  detach() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try { this.analyser?.disconnect(); } catch (_) {}
    this.analyser = null;
  }

  /** Pic interpolé dans [f0 - SEARCH, f0 + SEARCH] ; null si sous le seuil. */
  peak(f0, floor) {
    const bw = this.sampleRate / (2 * this.buf.length);
    const i0 = Math.max(1, Math.floor((f0 - SEARCH) / bw)), i1 = Math.min(this.buf.length - 2, Math.ceil((f0 + SEARCH) / bw));
    let k = i0;
    for (let i = i0; i <= i1; i++) if (this.buf[i] > this.buf[k]) k = i;
    const snr = this.buf[k] - floor;
    if (!(snr >= MIN_SNR)) return null;
    const a = this.buf[k - 1], b = this.buf[k], c = this.buf[k + 1];
    const d = a - 2 * b + c;
    const frac = d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0;
    return {f: (k + frac) * bw, snr};
  }

  update() {
    if (!this.analyser) return;
    this.analyser.getFloatFrequencyData(this.buf);
    const bw = this.sampleRate / (2 * this.buf.length);
    const lo = Math.floor(F_MIN / bw), hi = Math.ceil(F_MAX / bw);
    const band = Array.from(this.buf.subarray(lo, hi)).filter(Number.isFinite).sort((x, y) => x - y);
    const floor = band.length ? band[Math.floor(band.length / 2)] : -110;
    const fb = this.center - this.shift, fw = this.center + this.shift;
    const pb = this.peak(fb, floor), pw = this.peak(fw, floor);
    // Écart commun aux deux tonalités (un mauvais accord du récepteur décale les deux).
    let raw = null;
    if (pb && pw && Math.abs((pw.f - pb.f) - 2 * this.shift) < MAX_SPACING_ERR) raw = ((pb.f - fb) + (pw.f - fw)) / 2;
    else if (pb || pw) { const p = !pw || (pb && pb.snr > pw.snr) ? {p: pb, f0: fb} : {p: pw, f0: fw}; raw = p.p.f - p.f0; }
    // Fading bref : la dernière mesure est maintenue 3 s (24 mises à jour) avant « non repéré ».
    if (raw === null) { this.miss = (this.miss || 0) + 1; if (this.miss > 24) this.offset = null; }
    else if ((this.miss = 0) || true) this.offset = this.offset === null ? raw : this.offset + 0.12 * (raw - this.offset);
    // Pics incohérents entre eux : on ne dessine que le plus fort (celui qui sert à la mesure).
    let db = pb, dw = pw;
    if (pb && pw && Math.abs((pw.f - pb.f) - 2 * this.shift) >= MAX_SPACING_ERR) { if (pb.snr > pw.snr) dw = null; else db = null; }
    this.draw(floor, fb, fw, db, dw);
    this.say();
  }

  say() {
    const o = this.offset;
    let text, cls;
    if (o === null) { text = 'Signal non repéré'; cls = 'none'; }
    else {
      const r = Math.round(o);
      if (Math.abs(o) <= OK_HZ) { text = `Accord OK ${r >= 0 ? '+' : ''}${r} Hz`; cls = 'ok'; }
      else { text = `${r > 0 ? '+' : ''}${r} Hz trop ${r > 0 ? 'haut' : 'bas'}`; cls = Math.abs(o) <= WARN_HZ ? 'warn' : 'bad'; }
    }
    this.readout.textContent = text;
    this.readout.dataset.state = cls;
  }

  draw(floor, fb, fw, pb, pw) {
    const cv = this.canvas, g = this.ctx;
    const W = cv.clientWidth || 300, H = cv.clientHeight || 40, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const x = f => (f - F_MIN) / (F_MAX - F_MIN) * W;
    const bw = this.sampleRate / (2 * this.buf.length);
    // Spectre (plancher → 50 dB au-dessus)
    g.beginPath(); g.moveTo(0, H);
    for (let px = 0; px <= W; px++) {
      const f = F_MIN + px / W * (F_MAX - F_MIN);
      const i0 = Math.floor(f / bw), i1 = Math.max(i0, Math.floor((F_MIN + (px + 1) / W * (F_MAX - F_MIN)) / bw));
      let m = -200; for (let i = i0; i <= i1; i++) if (this.buf[i] > m) m = this.buf[i];
      const v = Math.max(0, Math.min(1, (m - floor + 3) / 38));
      g.lineTo(px, H - 2 - v * (H - 14));
    }
    g.lineTo(W, H); g.closePath();
    g.fillStyle = '#8fb3c7'; g.fill();
    // Repères attendus
    const st = this.readout.dataset.state;
    const colour = st === 'ok' ? '#1f9d55' : st === 'warn' ? '#d98b00' : st === 'bad' ? '#d0342c' : '#5b6b75';
    g.font = '10px system-ui, sans-serif'; g.textBaseline = 'top';
    for (const [f, name, p] of [[fb, 'noir', pb], [fw, 'blanc', pw]]) {
      const xm = Math.round(x(f)) + 0.5;
      g.strokeStyle = '#13283a'; g.lineWidth = 1.5; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(xm, 11); g.lineTo(xm, H); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#13283a';
      const label = W >= 380 ? `${Math.round(f)} ${name}` : `${Math.round(f)}`;
      const tw = g.measureText(label).width;
      g.fillText(label, Math.max(2, Math.min(W - tw - 2, xm - tw / 2)), 0);
      if (p) {   // pic mesuré : triangle
        const xp = x(p.f);
        g.fillStyle = colour; g.beginPath(); g.moveTo(xp - 5, H); g.lineTo(xp + 5, H); g.lineTo(xp, H - 9); g.closePath(); g.fill();
      }
    }
  }
}
