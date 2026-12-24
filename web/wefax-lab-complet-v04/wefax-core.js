/* WEFAX Web v0.4a - audio-FM demodulator and adjustable line clock.
 * No external dependency. Input: PCM float samples. Output: grayscale rows.
 * Manual phasing; APT start/stop auto-detection is not implemented in v0.1.
 */
export class WefaxDecoder {
  constructor(options = {}, onLine = () => {}, onStats = () => {}) {
    this.fs = Number(options.sampleRate || 48000);
    this.lpm = Number(options.lpm || 120);
    this.ioc = Number(options.ioc || 576);
    this.center = Number(options.center || 1900);
    this.shift = Number(options.shift || 400);
    this.width = Math.round(Math.PI * this.ioc);
    this.maxLines = Number(options.maxLines || 3000);
    // Effective raster period. Negative ppm means a slightly shorter line.
    this.linePpm = Number(options.linePpm ?? 0);
    if (!Number.isFinite(this.linePpm) || Math.abs(this.linePpm) > 1500) throw new Error('Correction d’horloge hors limites (±1500 ppm)');
    if (!(this.fs >= 8000 && this.fs <= 384000)) throw new Error('Fréquence audio non prise en charge');
    if (!(this.lpm > 0 && this.shift > 0)) throw new Error('Paramètres WEFAX invalides');

    this.onLine = onLine;
    this.onStats = onStats;
    this.samplesPerPixel = this.fs * 60 / (this.lpm * this.width) * (1 + this.linePpm / 1e6);
    this.line = new Uint8Array(this.width);
    this.pixelIndex = 0;
    this.pixelAccum = 0;
    this.pixelWeight = 0;
    this.pixelPosition = 0;
    this.lineCount = 0;
    this.sampleCount = 0;

    // Complex digital downconversion from an audio FM subcarrier.
    // Two cascaded baseband RC filters suppress the 2*carrier image.
    const w = 2 * Math.PI * this.center / this.fs;
    this.stepCos = Math.cos(w);
    this.stepSin = Math.sin(w);
    this.oscCos = 1;
    this.oscSin = 0;
    this.i1 = this.q1 = this.i2 = this.q2 = 0;
    this.prevI = this.prevQ = 0;
    // V0.6b-exp : netteté sélectionnable. « standard » = filtrage V0.5g inchangé
    // (2 RC à 600 Hz + lissage 210 Hz). « intermediaire » : lissage 500 Hz.
    // « fine » : Butterworth d'ordre 4 à 1000 Hz sur I/Q (forte réjection de
    // l'image à 2 × porteuse) + lissage 800 Hz.
    this.sharpness = ['intermediaire', 'fine'].includes(options.sharpness) ? options.sharpness : 'standard';
    this.filterAlpha = 1 - Math.exp(-2 * Math.PI * 600 / this.fs);
    const smoothHz = this.sharpness === 'fine' ? 800 : this.sharpness === 'intermediaire' ? 500 : 210;
    this.smoothAlpha = 1 - Math.exp(-2 * Math.PI * smoothHz / this.fs);
    if (this.sharpness === 'fine') {
      this.sos = [0.5412, 1.3066].map(Q => {
        const w0 = 2 * Math.PI * 1000 / this.fs, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), a0 = 1 + al;
        return {b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: -2 * c / a0, a2: (1 - al) / a0};
      });
      this.zi = [[0, 0], [0, 0]];
      this.zq = [[0, 0], [0, 0]];
    }
    this.freq = this.center;
    this.rmsSum = 0;
    this.rmsCount = 0;
    this.avgFreqSum = 0;
    this.avgFreqCount = 0;
  }

  processBlock(block) {
    const fsFactor = this.fs / (2 * Math.PI);
    const a = this.filterAlpha;
    const b = this.smoothAlpha;
    const width = this.width;
    for (let n = 0; n < block.length; n++) {
      if (this.lineCount >= this.maxLines) return false;
      const sample = Number.isFinite(block[n]) ? block[n] : 0;
      const iMix = sample * this.oscCos;
      const qMix = -sample * this.oscSin;
      const c = this.oscCos, s = this.oscSin;
      this.oscCos = c * this.stepCos - s * this.stepSin;
      this.oscSin = s * this.stepCos + c * this.stepSin;

      if (this.sos) {
        let xi = iMix, xq = qMix;
        for (let k = 0; k < 2; k++) {
          const f = this.sos[k], zi = this.zi[k], zq = this.zq[k];
          const yi = f.b0 * xi + zi[0]; zi[0] = f.b1 * xi - f.a1 * yi + zi[1]; zi[1] = f.b2 * xi - f.a2 * yi; xi = yi;
          const yq = f.b0 * xq + zq[0]; zq[0] = f.b1 * xq - f.a1 * yq + zq[1]; zq[1] = f.b2 * xq - f.a2 * yq; xq = yq;
        }
        this.i2 = xi;
        this.q2 = xq;
      } else {
        this.i1 += a * (iMix - this.i1);
        this.q1 += a * (qMix - this.q1);
        this.i2 += a * (this.i1 - this.i2);
        this.q2 += a * (this.q1 - this.q2);
      }
      const re = this.i2 * this.prevI + this.q2 * this.prevQ;
      const im = this.q2 * this.prevI - this.i2 * this.prevQ;
      const pow = this.i2 * this.i2 + this.q2 * this.q2;
      if (pow > 1e-11 && this.sampleCount > 0) {
        let f = this.center + Math.atan2(im, re) * fsFactor;
        // Guard against isolated discontinuities in noisy input.
        f = Math.max(this.center - 1500, Math.min(this.center + 1500, f));
        this.freq += b * (f - this.freq);
      }
      this.prevI = this.i2;
      this.prevQ = this.q2;
      this.sampleCount++;
      if ((this.sampleCount & 32767) === 0) {
        const inv = 1 / Math.hypot(this.oscCos, this.oscSin);
        this.oscCos *= inv;
        this.oscSin *= inv;
      }

      let gray = Math.round(127.5 + 127.5 * (this.freq - this.center) / this.shift);
      gray = Math.max(0, Math.min(255, gray));
      // Integrate fractional sample durations into fixed-width pixels.
      // The boundary is a fractional sample: prevent a timebase drift.
      let left = 1;
      while (left > 1e-9) {
        const remaining = this.samplesPerPixel - this.pixelPosition;
        const take = Math.min(left, remaining);
        this.pixelAccum += gray * take;
        this.pixelWeight += take;
        this.pixelPosition += take;
        left -= take;
        if (this.pixelPosition >= this.samplesPerPixel - 1e-9) {
          this.line[this.pixelIndex++] = Math.round(this.pixelAccum / this.pixelWeight);
          this.pixelPosition = 0;
          this.pixelAccum = this.pixelWeight = 0;
          if (this.pixelIndex === width) {
            this.onLine(this.line);
            this.lineCount++;
            this.line = new Uint8Array(width);
            this.pixelIndex = 0;
          }
        }
      }
      this.rmsSum += sample * sample;
      this.rmsCount++;
      this.avgFreqSum += this.freq;
      this.avgFreqCount++;
      if (this.rmsCount >= this.fs / 2) {
        this.onStats({
          rms: Math.sqrt(this.rmsSum / this.rmsCount),
          frequency: this.avgFreqSum / this.avgFreqCount,
          lines: this.lineCount
        });
        this.rmsSum = this.rmsCount = this.avgFreqSum = this.avgFreqCount = 0;
      }
    }
    return true;
  }
}
