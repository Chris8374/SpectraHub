/* HFtools V0.6a-exp — étalonnage de la période des lignes d'un WAV PCM par la
 * mesure P2 (corrélation entre lignes), en pré-analyse sur 240 s au plus.
 * Remplace, dans cette version expérimentale, l'estimateur de la V0.5g qui
 * s'appuyait sur la « marge sombre » et pouvait se tromper de repère sur une
 * mire (mesuré : −250 ppm réels → +121 ppm estimés).
 * Ne renvoie une valeur que si la mesure est VALIDÉE et significative.
 */
import { WefaxDecoder } from './wefax-core.js?v=04a';
import { WefaxDrift } from './wefax-drift.js?v=06a';

export async function estimateClockPpmP2(pcmWav, options, selected, onProgress = () => {}, isCancelled = () => false) {
  const width = Math.round(Math.PI * options.ioc);
  const sampleLimit = Math.min(pcmWav.frames, Math.round(pcmWav.sampleRate * 240));
  let drift = null, rows = 0;
  const probe = new WefaxDecoder({...options, linePpm: 0, sampleRate: pcmWav.sampleRate, maxLines: Math.ceil(240 * options.lpm / 60)},
    row => {
      if (!drift) drift = new WefaxDrift({width, samplesPerPixel: probe.samplesPerPixel, sampleRate: pcmWav.sampleRate, lineSeconds: 60 / options.lpm});
      drift.push(row, rows++);
    });
  let scanned = 0, chunkN = 0;
  for await (const {pcm} of pcmWav.blocks(selected, 32768)) {
    if (isCancelled()) return null;
    const n = Math.min(pcm.length, sampleLimit - scanned);
    if (n <= 0) break;
    probe.processBlock(pcm.subarray(0, n));
    scanned += n;
    if ((++chunkN & 3) === 0) {
      onProgress(Math.round(scanned / sampleLimit * 100));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (scanned >= sampleLimit) break;
  }
  if (!drift) return null;
  const s = drift.summary();
  const result = {summary: s.drift, rows};
  if (!s.drift.validated) return {...result, ppm: null, reason: `mesure ${s.drift.status}`};
  if (Math.abs(s.drift.ppm) < 2 * s.drift.sePpm) return {...result, ppm: 0, reason: 'dérive non significative', sePpm: s.drift.sePpm, method: s.drift.source};
  return {...result, ppm: s.drift.ppm, sePpm: s.drift.sePpm, method: s.drift.source};
}
