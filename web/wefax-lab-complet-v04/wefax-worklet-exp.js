/* HFtools V0.6a-exp — AudioWorklet instrumenté.
 * Le décodeur WEFAX (wefax-core.js) est celui de la V0.5g, inchangé.
 * Différences avec la V0.5g :
 *  - un bloc d'entrée sans canal est remplacé par 128 zéros (le temps est
 *    conservé ; la V0.5g l'ignorait, ce qui raccourcissait silencieusement la
 *    ligne en cours) ; l'événement est compté ;
 *  - sonde de diagnostic facultative (wefax-probe.js) et enregistrement PCM
 *    facultatif du signal exactement remis au décodeur.
 */
import { WefaxDecoder } from './wefax-core.js?v=04a';
import { InputProbe } from './wefax-probe.js?v=06a';
import { CmaEqualizer } from './wefax-cma.js?v=06c';

class WefaxAudioProcessorExp extends AudioWorkletProcessor {
  constructor() {
    super();
    this.decoder = null;
    this.channel = 'mix';
    this.probe = null;
    this.zeros = new Float32Array(128);
    this.nextReport = 0;
    this.port.onmessage = e => {
      const d = e.data || {};
      if (d.type === 'init') {
        this.channel = d.channel || 'mix';
        this.decoder = new WefaxDecoder(
          {...d.options, sampleRate},
          pixels => this.port.postMessage({type: 'line', pixels, frame: this.probe ? this.probe.frames : undefined}, [pixels.buffer]),
          stats => this.port.postMessage({type: 'stats', stats})
        );
        // V0.6c-exp : égaliseur d'échos facultatif, appliqué APRÈS la sonde
        // (le WAV enregistré reste le signal brut) et AVANT le décodeur.
        this.eq = d.options?.echoEq ? new CmaEqualizer({sampleRate, center: Number(d.options.center) || 1900}) : null;
        if (d.diag?.enabled) {
          this.probe = new InputProbe({sampleRate, record: !!d.diag.record, maxRecordSeconds: d.diag.maxRecordSeconds || 600, mode: 'AudioWorklet'});
          this.nextReport = sampleRate;
        }
      }
      if (d.type === 'flush' && this.probe) {
        const last = this.probe.flush();
        if (last) this.port.postMessage({type: 'pcm', chunk: last}, [last.buffer]);
        this.report(true);
      }
    };
  }

  report(final = false) {
    const p = this.probe;
    this.port.postMessage({type: 'diag', final, snapshot: p.snapshot(), events: p.takeEvents(), levels: p.takeLevels(), eq: this.eq ? this.eq.status() : null,
      currentFrame, currentTime});
  }

  process(inputs, outputs) {
    for (const bus of outputs) for (const ch of bus) ch.fill(0); // never echo receiver audio
    if (!this.decoder) return true;
    const channels = inputs[0];
    let mono, empty = false;
    if (!channels?.length) { mono = this.zeros; empty = true; }
    else {
      mono = channels[0];
      if (channels.length > 1 && this.channel !== 'left') {
        if (this.channel === 'right') mono = channels[1];
        else {
          const left = channels[0], right = channels[1];
          mono = new Float32Array(left.length);
          for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;
        }
      }
    }
    if (this.probe) {
      const chunks = this.probe.observe(mono, {currentFrame, empty});
      for (const c of chunks) this.port.postMessage({type: 'pcm', chunk: c}, [c.buffer]);
      if (this.probe.frames >= this.nextReport) { this.report(); this.nextReport += sampleRate; }
    }
    if (this.eq) mono = this.eq.process(mono);
    if (!this.decoder.processBlock(mono)) {
      this.port.postMessage({type: 'limit'});
      this.decoder = null;
    }
    return true;
  }
}
registerProcessor('wefax-audio-processor-exp', WefaxAudioProcessorExp);
