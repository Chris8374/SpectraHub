/* HFtools V0.6a-exp — P0 : sonde d'entrée audio (diagnostic de réception).
 *
 * Observe le signal exactement tel qu'il est remis au décodeur WEFAX, bloc par
 * bloc, sans le modifier. Utilisée dans l'AudioWorklet et dans le mode de
 * compatibilité (ScriptProcessor). Aucune dépendance au DOM.
 *
 * Ce qui est OBSERVABLE depuis le navigateur :
 *  - quanta AudioWorklet non traités (saut de currentFrame) ;
 *  - blocs d'entrée sans canal (entrée inactive : temps conservé par des zéros) ;
 *  - rappels ScriptProcessor manqués (saut de playbackTime) ;
 *  - silences numériques insérés (suites d'échantillons exactement nuls) ;
 *  - blocs exactement répétés (duplication) ;
 *  - écrêtage, niveau, nombre exact d'échantillons reçus.
 * Ce qui ne l'est PAS (voir le rapport) : pertes en amont du navigateur
 * masquées par le système (pilote audio, Bluetooth, lecteur de la source),
 * ajustements internes de rééchantillonnage. Elles n'apparaissent que comme
 * ruptures dans l'image (P2).
 */

const SILENCE_MIN = 64;          // échantillons nuls consécutifs pour signaler un silence
const MAX_EVENTS = 2000;

export class InputProbe {
  constructor({sampleRate, record = false, maxRecordSeconds = 600, chunkFrames = 16384, mode = 'worklet'}) {
    this.sampleRate = sampleRate;
    this.mode = mode;
    this.frames = 0;                 // échantillons remis au décodeur
    this.blocks = 0;
    this.events = [];
    this.counts = {quantaGaps: 0, framesMissing: 0, emptyInput: 0, emptyFrames: 0, callbackGaps: 0,
      callbackFramesMissing: 0, silences: 0, silenceFrames: 0, repeatedBlocks: 0, clipped: 0};
    this.zeroRun = 0; this.zeroRunStart = 0;
    this.prevBlock = null;
    this.expectFrame = null;         // currentFrame attendu (worklet)
    this.expectTime = null;          // playbackTime attendu (ScriptProcessor)
    this.levelAcc = 0; this.levelPeak = 0; this.levelN = 0; this.levels = [];
    this.record = record;
    this.recordLimit = Math.round(maxRecordSeconds * sampleRate);
    this.recorded = 0;
    this.recordTruncated = false;
    this.chunkFrames = chunkFrames;
    this.chunk = record ? new Int16Array(chunkFrames) : null;
    this.chunkFill = 0;
  }

  _event(type, data) {
    if (this.events.length < MAX_EVENTS) this.events.push({type, frame: this.frames, timeS: +(this.frames / this.sampleRate).toFixed(3), ...data});
  }

  /**
   * Enregistre un bloc AVANT son passage au décodeur.
   * meta : {currentFrame} (worklet) ou {playbackTime} (ScriptProcessor), {empty:true} si bloc sans canal.
   * Retourne la liste des morceaux PCM 16 bits complétés (pour l'enregistrement).
   */
  observe(mono, meta = {}) {
    const n = mono.length, out = [];
    // Continuité de la cadence de rendu
    if (meta.currentFrame !== undefined) {
      if (this.expectFrame !== null && meta.currentFrame !== this.expectFrame) {
        const missing = meta.currentFrame - this.expectFrame;
        this.counts.quantaGaps++; this.counts.framesMissing += missing;
        this._event('quanta non traités', {frames: missing, ms: +(missing / this.sampleRate * 1000).toFixed(2)});
      }
      this.expectFrame = meta.currentFrame + n;
    }
    if (meta.playbackTime !== undefined) {
      // playbackTime fluctue d'un quantum (±128) d'un rappel à l'autre (mesuré
      // sous Chrome). On suit donc l'écart CUMULÉ entre le temps annoncé et le
      // nombre d'échantillons reçus ; seul un saut d'au moins un demi-bloc est
      // compté comme rappel manqué.
      const pos = Math.round(meta.playbackTime * this.sampleRate);
      if (this.expectTime === null) { this.spBase = pos - this.frames; this.spDev = 0; this.expectTime = 0; }
      const dev = pos - this.spBase - this.frames;
      if (Math.abs(dev - this.spDev) >= Math.max(512, n / 2)) {
        const missing = dev - this.spDev;
        this.counts.callbackGaps++; this.counts.callbackFramesMissing += missing;
        this._event('rappel audio manqué', {frames: missing, ms: +(missing / this.sampleRate * 1000).toFixed(2)});
        this.spDev = dev;
      }
    }
    if (meta.empty) {
      this.counts.emptyInput++; this.counts.emptyFrames += n;
      if (this.counts.emptyInput <= 50 || this.counts.emptyInput % 100 === 0)
        this._event('entrée sans canal (zéros insérés)', {frames: n});
    }
    // Blocs répétés à l'identique (non nuls)
    if (this.prevBlock && this.prevBlock.length === n && !meta.empty) {
      let same = true, energy = 0;
      for (let i = 0; i < n; i++) { if (mono[i] !== this.prevBlock[i]) { same = false; break; } energy += mono[i] * mono[i]; }
      if (same && energy > 0) { this.counts.repeatedBlocks++; this._event('bloc répété à l’identique', {frames: n}); }
    }
    if (!this.prevBlock || this.prevBlock.length !== n) this.prevBlock = new Float32Array(n);
    this.prevBlock.set(mono);

    for (let i = 0; i < n; i++) {
      const v = mono[i];
      // Silences numériques
      if (v === 0) { if (this.zeroRun++ === 0) this.zeroRunStart = this.frames + i; }
      else if (this.zeroRun) {
        if (this.zeroRun >= SILENCE_MIN && !meta.empty) {
          this.counts.silences++; this.counts.silenceFrames += this.zeroRun;
          if (this.events.length < MAX_EVENTS) this.events.push({type: 'silence numérique', frame: this.zeroRunStart,
            timeS: +(this.zeroRunStart / this.sampleRate).toFixed(3), frames: this.zeroRun, ms: +(this.zeroRun / this.sampleRate * 1000).toFixed(2)});
        }
        this.zeroRun = 0;
      }
      const a = v < 0 ? -v : v;
      if (a >= 0.999) this.counts.clipped++;
      if (a > this.levelPeak) this.levelPeak = a;
      this.levelAcc += v * v;
      // Enregistrement PCM 16 bits
      if (this.record) {
        if (this.recorded < this.recordLimit) {
          this.chunk[this.chunkFill++] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
          this.recorded++;
          if (this.chunkFill === this.chunkFrames) { out.push(this.chunk); this.chunk = new Int16Array(this.chunkFrames); this.chunkFill = 0; }
        } else if (!this.recordTruncated) { this.recordTruncated = true; this._event('enregistrement arrêté (durée maximale)', {}); }
      }
    }
    this.levelN += n;
    if (this.levelN >= this.sampleRate) {
      const rms = Math.sqrt(this.levelAcc / this.levelN);
      this.levels.push([+(this.frames / this.sampleRate).toFixed(1), +(20 * Math.log10(Math.max(1e-7, rms))).toFixed(1), +(20 * Math.log10(Math.max(1e-7, this.levelPeak))).toFixed(1)]);
      if (this.levels.length > 3600) this.levels.shift();
      this.levelAcc = 0; this.levelPeak = 0; this.levelN = 0;
    }
    this.frames += n;
    this.blocks++;
    return out;
  }

  /** Dernier morceau partiel de l'enregistrement. */
  flush() {
    if (!this.record || !this.chunkFill) return null;
    const last = this.chunk.slice(0, this.chunkFill);
    this.chunkFill = 0;
    return last;
  }

  snapshot() {
    return {mode: this.mode, sampleRate: this.sampleRate, frames: this.frames, blocks: this.blocks,
      seconds: +(this.frames / this.sampleRate).toFixed(3), counts: {...this.counts},
      recorded: this.recorded, recordTruncated: this.recordTruncated};
  }

  /** Événements depuis le dernier appel (vidés). */
  takeEvents() { const e = this.events; this.events = []; return e; }
  takeLevels() { const l = this.levels; this.levels = []; return l; }
}

/** Fabrique un fichier WAV PCM 16 bits mono à partir de morceaux Int16Array. */
export function makeWav(chunks, sampleRate) {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const buf = new ArrayBuffer(44 + total * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, total * 2, true);
  let o = 44;
  for (const c of chunks) { new Int16Array(buf, o, c.length).set(c); o += c.length * 2; }
  return buf;
}
