/* HFtools NAVTEX V0.2h — aide à l'accord, adaptée de l'aide WEFAX V0.6f (wefax-tuning.js).
 *
 * Branchée en parallèle sur la source micro (AnalyserNode) : ne modifie ni le décodage, ni l'enregistrement,
 * ni le diagnostic. Spectre 400-2700 Hz ; repère la paire de tonalités FSK NAVTEX (écart 170 Hz).
 *  - Tonalité centrale fixée dans les réglages : repères à centre ± 85 Hz, écart mesuré entre le signal et ces repères.
 *  - Mode automatique : avant la synchro, affiche la paire repérée et vérifie qu'elle est dans la plage de recherche
 *    du décodeur (500-2550 Hz) ; ensuite, repères sur le centre choisi par le décodeur et alerte en cas de dérive.
 * Script classique (pas de module), comme navtex-app.js.
 */
(function () {
  const F_MIN = 400, F_MAX = 2700;
  const HALF = 85;            // demi-écart FSK NAVTEX (Hz)
  const MIN_SNR = 12;         // dB au-dessus du plancher pour qu'une tonalité compte
  const SPACING_TOL = 25;     // Hz : tolérance sur l'écart de 170 Hz entre les deux tonalités
  const OK_HZ = 15, WARN_HZ = 40;
  const RANGE_LO = 500, RANGE_HI = 2550;   // plage de recherche du centre en mode automatique

  class NavtexTuning {
    constructor(canvas, readout) {
      this.canvas = canvas; this.readout = readout; this.g = canvas.getContext('2d');
      this.analyser = null; this.timer = null; this.manual = null; this.lockCenter = null;
      this.pair = null; this.miss = 0;
    }
    /** value : « auto » ou une fréquence en Hz (réglage « Tonalité audio centrale »). */
    setManual(value) { const v = Number(value); this.manual = value !== 'auto' && Number.isFinite(v) ? v : null; }
    /** Centre utilisé par le décodeur (null tant que la synchro n'est pas acquise). */
    setLock(centerHz) { this.lockCenter = Number.isFinite(+centerHz) && centerHz ? +centerHz : null; }
    attach(context, sourceNode) {
      this.detach();
      const a = context.createAnalyser();
      a.fftSize = context.sampleRate > 24000 ? 16384 : 8192;   // ≈ 3 Hz par case
      a.smoothingTimeConstant = 0.5;
      a.minDecibels = -110; a.maxDecibels = -10;
      sourceNode.connect(a);
      this.analyser = a; this.sampleRate = context.sampleRate;
      this.buf = new Float32Array(a.frequencyBinCount);
      this.pair = null; this.miss = 0;
      this.timer = setInterval(() => this.update(), 125);
    }
    detach() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      try { this.analyser?.disconnect(); } catch (_) {}
      this.analyser = null; this.pair = null;
      this.readout.textContent = 'Accord : —'; this.readout.dataset.state = 'none';
    }
    _bw() { return this.sampleRate / (2 * this.buf.length); }
    /** Niveau maximal (dB) et position interpolée dans [f - w, f + w]. */
    _peak(f, w) {
      const bw = this._bw(), i0 = Math.max(1, Math.floor((f - w) / bw)), i1 = Math.min(this.buf.length - 2, Math.ceil((f + w) / bw));
      let k = i0; for (let i = i0; i <= i1; i++) if (this.buf[i] > this.buf[k]) k = i;
      const a = this.buf[k - 1], b = this.buf[k], c = this.buf[k + 1], d = a - 2 * b + c;
      const frac = d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0;
      return {f: (k + frac) * bw, db: b};
    }
    /** Paire FSK la plus nette : deux tonalités à 170 Hz l'une de l'autre, toutes deux au-dessus du seuil. */
    _findPair(floor, near) {
      let best = null;
      const lo = near ? near - 60 : F_MIN + HALF, hi = near ? near + 60 : F_MAX - HALF;
      for (let fc = lo; fc <= hi; fc += 5) {
        const l = this._peak(fc - HALF, 8), h = this._peak(fc + HALF, 8);
        const s = Math.min(l.db, h.db) - floor;
        if (s >= MIN_SNR && (!best || s > best.snr)) best = {snr: s, l, h};
      }
      if (!best) return null;
      // affinage : pics réels autour des deux tonalités, écart vérifié
      const l = this._peak(best.l.f, 12), h = this._peak(best.h.f, 12);
      if (Math.abs((h.f - l.f) - 2 * HALF) > SPACING_TOL) return null;
      // Centre : barycentre de la puissance au-dessus du plancher sur ± 170 Hz (le spectre FSK est symétrique autour
      // de son centre) ; bien plus stable que la position des deux maxima, que la modulation fait sautiller.
      let c = (l.f + h.f) / 2; const bw = this._bw(), fl = Math.pow(10, floor / 10);
      for (let it = 0; it < 3; it++) {
        let sw = 0, sf = 0;
        for (let i = Math.max(1, Math.floor((c - 2 * HALF) / bw)); i <= Math.min(this.buf.length - 1, Math.ceil((c + 2 * HALF) / bw)); i++) {
          const w = Math.max(0, Math.pow(10, this.buf[i] / 10) - 2 * fl); sw += w; sf += w * i * bw;
        }
        if (sw > 0) c = sf / sw;
      }
      return {lo: c - HALF, hi: c + HALF, center: c, spacing: h.f - l.f, snr: best.snr};
    }
    update() {
      if (!this.analyser) return;
      this.analyser.getFloatFrequencyData(this.buf);
      const bw = this._bw(), lo = Math.floor(F_MIN / bw), hi = Math.ceil(F_MAX / bw);
      const band = Array.from(this.buf.subarray(lo, hi)).filter(Number.isFinite).sort((x, y) => x - y);
      const floor = band.length ? band[Math.floor(band.length / 2)] : -110;
      const target = this.manual ?? this.lockCenter;
      // Avec un centre de référence, la paire est cherchée autour de lui (± 60 Hz) puis, à défaut, sur toute la bande.
      const raw = (target && this._findPair(floor, target)) || this._findPair(floor, null);
      // Fading bref : la dernière mesure est maintenue 3 s (24 mises à jour) avant « non repéré ».
      if (!raw) { if (++this.miss > 24) this.pair = null; }
      else {
        this.miss = 0;
        // lissage (≈ 1 s) ; nouvelle mesure prise telle quelle seulement en cas de saut franc (autre signal)
        if (this.pair && Math.abs(raw.center - this.pair.center) < 80) {
          const c = this.pair.center + 0.15 * (raw.center - this.pair.center), sp = this.pair.spacing + 0.15 * (raw.spacing - this.pair.spacing);
          this.pair = {...raw, center: c, lo: c - HALF, hi: c + HALF, spacing: sp};
        } else this.pair = raw;
      }
      this.say(target);
      this.draw(floor, target, raw);
    }
    say(target) {
      const p = this.pair; let text, cls;
      if (!p) { text = 'Aucun signal NAVTEX repéré'; cls = 'none'; }
      else if (!this.manual && target) {
        // Automatique et synchro acquise : le décodeur a choisi son centre (pas de 10 Hz) et tolère quelques dizaines
        // de hertz ; on signale seulement un signal qui s'en éloigne (dérive du récepteur).
        const c = Math.round(p.center), o = p.center - target;
        if (Math.abs(o) <= 30) { text = `Calé · signal ${c} Hz · décodeur ${Math.round(target)} Hz`; cls = 'ok'; }
        else { text = `Signal ${c} Hz, décodeur ${Math.round(target)} Hz : dérive`; cls = Math.abs(o) <= 60 ? 'warn' : 'bad'; }
      }
      else if (target) {
        const o = p.center - target, r = Math.round(o);
        if (Math.abs(o) <= OK_HZ) { text = `Accord OK ${r >= 0 ? '+' : ''}${r} Hz`; cls = 'ok'; }
        else if (Math.abs(o) > 60 && this.manual) { text = `Signal vers ${Math.round(p.center)} Hz, attendu ${Math.round(target)} Hz`; cls = 'bad'; }
        else { text = `${r > 0 ? '+' : ''}${r} Hz trop ${r > 0 ? 'haut' : 'bas'}`; cls = Math.abs(o) <= WARN_HZ ? 'warn' : 'bad'; }
      } else {
        const c = Math.round(p.center);
        if (c < RANGE_LO || c > RANGE_HI) { text = `Signal vers ${c} Hz : hors de la plage 500-2550 Hz`; cls = 'bad'; }
        else { text = `Signal FSK vers ${c} Hz · écart ${Math.round(p.spacing)} Hz`; cls = 'ok'; }
      }
      this.readout.textContent = text; this.readout.dataset.state = cls;
    }
    draw(floor, target, raw) {
      const cv = this.canvas, g = this.g;
      const W = cv.clientWidth || 300, H = cv.clientHeight || 40, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const x = f => (f - F_MIN) / (F_MAX - F_MIN) * W, bw = this._bw();
      // Spectre (plancher → 38 dB au-dessus)
      g.beginPath(); g.moveTo(0, H);
      for (let px = 0; px <= W; px++) {
        const f = F_MIN + px / W * (F_MAX - F_MIN);
        const i0 = Math.floor(f / bw), i1 = Math.max(i0, Math.floor((F_MIN + (px + 1) / W * (F_MAX - F_MIN)) / bw));
        let m = -200; for (let i = i0; i <= i1; i++) if (this.buf[i] > m) m = this.buf[i];
        const v = Math.max(0, Math.min(1, (m - floor + 3) / 38));
        g.lineTo(px, H - 2 - v * (H - 4));
      }
      g.lineTo(W, H); g.closePath(); g.fillStyle = '#8fb3c7'; g.fill();
      const st = this.readout.dataset.state;
      const colour = st === 'ok' ? '#1f9d55' : st === 'warn' ? '#d98b00' : st === 'bad' ? '#d0342c' : '#5b6b75';
      g.font = '10px system-ui, sans-serif'; g.textBaseline = 'top';
      // Repères attendus : centre ± 85 Hz (centre réglé, ou centre du décodeur une fois synchronisé)
      if (target) {
        for (const f of [target - HALF, target + HALF]) {
          const xm = Math.round(x(f)) + 0.5;
          g.strokeStyle = '#13283a'; g.lineWidth = 1.5; g.setLineDash([4, 3]);
          g.beginPath(); g.moveTo(xm, 0); g.lineTo(xm, H); g.stroke(); g.setLineDash([]);
        }
        // pas d'étiquette sur le spectre : la fréquence est donnée dans la ligne de texte (V0.2h)
      }
      // Tonalités mesurées : triangles
      const p = this.pair;
      if (p) for (const f of [p.lo, p.hi]) {
        const xp = x(f); g.fillStyle = colour;
        g.beginPath(); g.moveTo(xp - 5, H); g.lineTo(xp + 5, H); g.lineTo(xp, H - 9); g.closePath(); g.fill();
      }
    }
  }
  window.NavtexTuning = NavtexTuning;
})();
