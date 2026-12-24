/* HFtools V0.6a-exp — P0 : collecte du diagnostic de réception côté page,
 * et rapport exportable. Désactivable : quand il est désactivé, rien n'est
 * mesuré ni conservé (à part les compteurs de lignes déjà présents en V0.5g).
 */
import { makeWav } from './wefax-probe.js?v=06a';

export const APP_VERSION = 'HFtools WEFAX V0.7a';

export class ReceptionDiag {
  constructor() { this.reset({enabled: false}); }

  reset({enabled, record = false, maxRecordSeconds = 600, path = '—'} = {}) {
    this.stopMonitors?.();
    this.enabled = enabled;
    this.record = enabled && record;
    this.maxRecordSeconds = maxRecordSeconds;
    this.path = path;
    this.startedWall = new Date();
    this.t0 = performance.now();
    this.events = [];          // événements page + sonde, horodatés
    this.probeSnapshot = null;
    this.levels = [];
    this.pcm = [];
    this.pcmFrames = 0;
    this.sampleRate = null;
    this.input = null;         // réglages réellement appliqués à la piste
    this.context = null;
    this.lineWall = [];        // instants d'arrivée des lignes (ms)
    this.lineFrames = [];      // position en échantillons de chaque ligne (si connue)
    this.renders = {count: 0, full: 0, maxMs: 0, totalMs: 0};
    this.loop = {checks: 0, over100: 0, over500: 0, maxLagMs: 0};
    this.clockPoints = [];     // [ms page, frames reçues] pour la cadence audio
    this.notes = [];
    this.stopMonitors = null;
  }

  now() { return +(performance.now() - this.t0).toFixed(1); }

  event(type, data = {}) {
    if (!this.enabled) return;
    if (this.events.length < 4000) this.events.push({type, tMs: this.now(), ...data});
  }

  startMonitors() {
    if (!this.enabled) return;
    // Retard de la boucle d'événements du fil principal (surcharge, mise en veille).
    let last = performance.now();
    const timer = setInterval(() => {
      const t = performance.now(), lag = t - last - 200;
      last = t;
      this.loop.checks++;
      if (lag > this.loop.maxLagMs) this.loop.maxLagMs = +lag.toFixed(0);
      if (lag > 100) this.loop.over100++;
      if (lag > 500) { this.loop.over500++; this.event('fil principal bloqué', {ms: +lag.toFixed(0)}); }
    }, 200);
    const vis = () => this.event(document.visibilityState === 'hidden' ? 'page en arrière-plan' : 'page au premier plan');
    const hide = () => this.event('page masquée (pagehide)');
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', hide);
    this.stopMonitors = () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', hide);
      this.stopMonitors = null;
    };
  }

  describeTrack(stream, requested) {
    if (!this.enabled || !stream) return;
    const track = stream.getAudioTracks()[0];
    if (!track) return;
    const safe = f => { try { return f(); } catch (e) { return `indisponible (${e.name})`; } };
    this.input = {
      label: track.label || '(sans nom)',
      requested,
      settings: safe(() => track.getSettings()),
      constraints: safe(() => track.getConstraints()),
      capabilities: typeof track.getCapabilities === 'function' ? safe(() => track.getCapabilities()) : 'non fourni par ce navigateur'
    };
    for (const ev of ['mute', 'unmute', 'ended']) track.addEventListener(ev, () => this.event(`piste audio : ${ev}`));
  }

  describeContext(ctx, engine) {
    if (!this.enabled || !ctx) return;
    this.sampleRate = ctx.sampleRate;
    this.context = {sampleRate: ctx.sampleRate, engine, state: ctx.state,
      baseLatency: ctx.baseLatency ?? 'non fourni', outputLatency: ctx.outputLatency ?? 'non fourni'};
    ctx.addEventListener?.('statechange', () => this.event(`moteur audio : ${ctx.state}`));
  }

  onProbe(msg) {
    if (!this.enabled) return;
    this.probeSnapshot = msg.snapshot;
    if (msg.eq) this.eqStatus = msg.eq;
    if (msg.levels?.length) { this.levels.push(...msg.levels); if (this.levels.length > 3600) this.levels.splice(0, this.levels.length - 3600); }
    for (const {type, ...rest} of msg.events || []) this.event(`audio : ${type}`, rest);
    if (msg.snapshot && !msg.final) this.clockPoints.push([performance.now(), msg.snapshot.frames]);
    if (this.clockPoints.length > 7200) this.clockPoints.shift();
  }

  onPcm(chunk) {
    if (!this.record) return;
    this.pcm.push(chunk);
    this.pcmFrames += chunk.length;
  }

  onLine(index, frame) {
    if (!this.enabled) return;
    this.lineWall.push(performance.now());
    if (frame !== undefined) this.lineFrames.push(frame);
    if (this.lineWall.length > 4000) this.lineWall.shift();
  }

  onRender(ms, full) {
    if (!this.enabled) return;
    this.renders.count++; if (full) this.renders.full++;
    this.renders.totalMs += ms; if (ms > this.renders.maxMs) this.renders.maxMs = +ms.toFixed(1);
  }

  /** Cadence audio comparée à l'horloge de la page (indicatif). */
  audioClockPpm() {
    const p = this.clockPoints;
    if (p.length < 30 || !this.sampleRate) return null;
    const n = p.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [t, f] of p) { const x = (t - p[0][0]) / 1000, y = f - p[0][1]; sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const rate = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return {ppm: +((rate / this.sampleRate - 1) * 1e6).toFixed(0), spanS: +((p[n - 1][0] - p[0][0]) / 1000).toFixed(0)};
  }

  lineTiming() {
    const w = this.lineWall;
    if (w.length < 10) return null;
    const d = []; for (let i = 1; i < w.length; i++) d.push(w[i] - w[i - 1]);
    d.sort((a, b) => a - b);
    return {lines: w.length, medianMs: +d[d.length >> 1].toFixed(1), p99Ms: +d[Math.floor(d.length * 0.99)].toFixed(1), maxMs: +d[d.length - 1].toFixed(1)};
  }

  wavBlob() {
    if (!this.pcm.length || !this.sampleRate) return null;
    return new Blob([makeWav(this.pcm, this.sampleRate)], {type: 'audio/wav'});
  }

  /**
   * Classe chaque rupture mesurée dans l'image selon ce que le navigateur a vu
   * autour du même instant (± une ligne).
   */
  classifyRuptures(ruptures, lineSeconds) {
    const audio = this.events.filter(e => e.type.startsWith('audio : ') && e.timeS !== undefined);
    const page = this.events.filter(e => /bloqué|arrière-plan|masquée|piste audio|moteur audio/.test(e.type));
    return ruptures.map(r => {
      const t = r.row * lineSeconds;
      const near = audio.filter(e => Math.abs(e.timeS - t) <= lineSeconds * 1.5);
      let lineWallT = null;
      if (this.lineWall.length > r.row) lineWallT = this.lineWall[r.row] - this.t0;
      const nearPage = lineWallT === null ? [] : page.filter(e => Math.abs(e.tMs - lineWallT) <= 2500);
      let verdict;
      if (this.path === 'fichier') verdict = 'présente dans le fichier lu (antérieure à la lecture)';
      else if (near.length) verdict = 'constatée dans le navigateur : ' + [...new Set(near.map(e => e.type.replace('audio : ', '')))].join(', ');
      else if (!this.enabled) verdict = 'diagnostic désactivé : origine non observable';
      else verdict = 'non observée dans le navigateur : en amont (système Android, Bluetooth, source ou lecteur)';
      return {...r, verdict, pageEventsNearby: nearPage.map(e => e.type)};
    });
  }

  report({settings, drift, sync, ruptures, lineSeconds, rows, source}) {
    const classified = this.classifyRuptures(ruptures, lineSeconds);
    const timing = this.lineTiming(), clock = this.audioClockPpm();
    const probe = this.probeSnapshot;
    const L = [];
    const fmt = (v) => v === null || v === undefined ? '—' : String(v).replace('.', ',');
    L.push(`${APP_VERSION} — rapport de diagnostic de réception`);
    L.push(`Date : ${this.startedWall.toISOString()}  ·  Chemin : ${this.path}  ·  Source : ${source || '—'}`);
    L.push(`Navigateur : ${navigator.userAgent}`);
    L.push(`Lignes reçues : ${rows}  ·  diagnostic ${this.enabled ? 'activé' : 'désactivé'}  ·  enregistrement ${this.record ? 'activé' : 'désactivé'}`);
    L.push('');
    L.push('1. Réglages');
    L.push(`   Netteté du démodulateur : ${settings.sharpness || 'standard'} · égaliseur d’échos : ${settings.echoEq ? 'activé' : 'désactivé'}${this.eqStatus ? ` (${this.eqStatus.taps} coefficients, erreur résiduelle ${this.eqStatus.residualError}, réinitialisations ${this.eqStatus.resets})` : ''}`);
    L.push(`   IOC ${settings.ioc} · ${settings.lpm} LPM · centre ${settings.center} Hz · déviation ±${settings.shift} Hz · horloge appliquée au découpage des lignes ${settings.linePpm} ppm · mode compatibilité ${settings.compat ? 'oui' : 'non'}`);
    L.push(`   Corrections automatiques : ${settings.auto ? 'activées' : 'désactivées'} (calage ${settings.autoOffset ? 'oui' : 'non'}, dérive ${settings.autoDrift ? 'oui' : 'non'}, ruptures ${settings.autoRupt ? 'oui' : 'non'}) · manuel : décalage ${settings.offset} px, inclinaison ${settings.slant} px/ligne`);
    L.push('');
    L.push('2. Entrée audio (valeurs réellement appliquées par le navigateur)');
    if (this.context) L.push(`   Contexte audio : ${this.context.sampleRate} Hz · moteur ${this.context.engine} · latence de base ${this.context.baseLatency} · latence de sortie ${this.context.outputLatency}`);
    if (this.input) {
      L.push(`   Piste : ${this.input.label}`);
      L.push(`   Demandé : ${JSON.stringify(this.input.requested)}`);
      L.push(`   Appliqué : ${JSON.stringify(this.input.settings)}`);
    } else L.push('   (pas de piste micro : lecture de fichier ou diagnostic désactivé)');
    L.push('');
    L.push('3. Continuité du signal remis au décodeur (observé dans le navigateur)');
    if (probe) {
      const c = probe.counts;
      L.push(`   Échantillons reçus : ${probe.frames} (${fmt(probe.seconds)} s à ${probe.sampleRate} Hz), ${probe.blocks} blocs`);
      L.push(`   Quanta non traités : ${c.quantaGaps} (${c.framesMissing} échantillons) · rappels manqués (compatibilité) : ${c.callbackGaps} (${c.callbackFramesMissing} échantillons)`);
      L.push(`   Blocs sans canal (zéros insérés, temps conservé) : ${c.emptyInput} · silences numériques ≥ 64 éch. : ${c.silences} (${c.silenceFrames} éch.) · blocs répétés : ${c.repeatedBlocks} · écrêtage : ${c.clipped} éch.`);
    } else L.push('   Sonde inactive.');
    if (clock) L.push(`   Cadence audio / horloge de la page : ${clock.ppm} ppm sur ${clock.spanS} s (indicatif : la page ne voit pas l'horloge du matériel)`);
    if (timing) L.push(`   Arrivée des lignes à l'écran : médiane ${fmt(timing.medianMs)} ms, 99 % < ${fmt(timing.p99Ms)} ms, max ${fmt(timing.maxMs)} ms`);
    L.push(`   Fil principal : ${this.loop.over100} retards > 100 ms, ${this.loop.over500} > 500 ms, max ${this.loop.maxLagMs} ms · rendus : ${this.renders.count} (${this.renders.full} complets), max ${this.renders.maxMs} ms`);
    L.push('');
    L.push('4. Dérive d\'horloge mesurée dans l\'image (P2)');
    const d = drift.drift;
    L.push(`   État : ${d.status} · ${fmt(d.ppm)} ± ${fmt(d.sePpm)} ppm · source ${d.source || '—'} · ${d.n} mesures · période de ligne mesurée ${fmt(d.measuredLineMs)} ms`);
    if (d.byPhasing) L.push(`   Par le phasage : ${fmt(d.byPhasing.ppm)} ± ${fmt(d.byPhasing.sePpm)} ppm (${d.byPhasing.n} mesures)`);
    if (d.byImage) L.push(`   Par le contenu de l'image : ${fmt(d.byImage.ppm)} ± ${fmt(d.byImage.sePpm)} ppm (${d.byImage.n} mesures, ${d.byImage.status})`);
    if (d.byMargin) L.push(`   Par la marge confirmée : ${fmt(d.byMargin.ppm)} ± ${fmt(d.byMargin.sePpm)} ppm (${d.byMargin.n} blocs sur ${d.byMargin.spanRows} lignes${d.byMargin.validated ? ', validée' : ''})`);
    L.push(`   Correction appliquée : ${drift.applied ? `${fmt(drift.applied.ppm)} ppm (source ${drift.applied.source}, depuis la ligne ${drift.applied.fromRow})` : 'aucune'}`);
    L.push(`   Lignes mesurables : ${Math.round(100 * drift.measurableFraction)} % · intervalles sans mesure possible : ${drift.blindSpans.length}`);
    L.push('');
    L.push('5. Ruptures ponctuelles mesurées dans l\'image (P2)');
    if (!classified.length) L.push('   Aucune rupture validée.');
    for (const r of classified) L.push(`   ligne ${r.row} (t ≈ ${fmt(r.timeS)} s) : ${r.px > 0 ? '+' : ''}${fmt(r.px)} px = ${r.samples > 0 ? '+' : ''}${r.samples} échantillons (${fmt(r.ms)} ms, ${r.kind}) → ${r.verdict}${r.repairedRow != null ? ` · ligne ${r.repairedRow} réparée à l’affichage` : ''}`);
    L.push(`   Candidates écartées (non confirmées) : ${drift.rejectedCandidates}`);
    L.push('');
    L.push('6. Calage horizontal (P1)');
    L.push(`   Repère : ${sync.anchor ? `${sync.anchor.source}, confiance ${Math.round(100 * sync.anchor.confidence)} %, confirmé ligne ${sync.anchor.row}` : 'aucun repère confirmé (aucun calage automatique appliqué)'}`);
    for (const l of sync.log.slice(-10)) L.push(`   ligne ${l.row} : ${l.text}`);
    L.push('');
    L.push('7. Événements (extrait)');
    for (const e of this.events.slice(0, 150)) L.push(`   ${String(e.tMs).padStart(9)} ms  ${e.type}${e.frames !== undefined ? ` · ${e.frames} éch.` : ''}${e.ms !== undefined ? ` · ${e.ms} ms` : ''}${e.timeS !== undefined ? ` · t audio ${e.timeS} s` : ''}`);
    if (this.events.length > 150) L.push(`   … ${this.events.length - 150} autres événements dans la partie JSON.`);
    L.push('');
    L.push('8. Ce que ce rapport ne peut pas voir');
    L.push('   Pertes ou ajouts masqués avant le navigateur (pilote audio Android, liaison Bluetooth, lecteur de la source, rééchantillonnage interne) :');
    L.push('   ils ne laissent ni trou de cadence, ni silence, ni bloc répété ; ils n\'apparaissent que comme ruptures dans l\'image (section 5).');
    L.push('   Un WAV enregistré ici permet de rejouer exactement la même réception hors ligne.');
    L.push('');
    L.push('--- JSON ---');
    L.push(JSON.stringify({version: APP_VERSION, startedAt: this.startedWall.toISOString(), path: this.path, source, settings,
      context: this.context, input: this.input, probe, audioClock: clock, lineTiming: timing, loop: this.loop, renders: this.renders,
      echoEqualizer: this.eqStatus || null, drift, sync, ruptures: classified, events: this.events, levels: this.levels, recording: {frames: this.pcmFrames, sampleRate: this.sampleRate}}, null, 1));
    return L.join('\n');
  }
}

/* Ajoute des blocs tEXt (Latin-1) à un PNG sans toucher aux pixels. */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function pngWithText(blob, entries) {
  const src = new Uint8Array(await blob.arrayBuffer());
  const chunks = [];
  for (const [key, value] of Object.entries(entries)) {
    const text = `${key}\0${String(value)}`.replace(/[^\x00-\xff]/g, '?');
    const data = Uint8Array.from(text, ch => ch.charCodeAt(0));
    const chunk = new Uint8Array(12 + data.length), v = new DataView(chunk.buffer);
    v.setUint32(0, data.length);
    chunk.set([0x74, 0x45, 0x58, 0x74], 4); chunk.set(data, 8);
    v.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
    chunks.push(chunk);
  }
  const ihdrEnd = 8 + 25;  // signature + bloc IHDR (13 octets de données)
  const total = src.length + chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  out.set(src.subarray(0, ihdrEnd), 0);
  let o = ihdrEnd; for (const c of chunks) { out.set(c, o); o += c.length; }
  out.set(src.subarray(ihdrEnd), o);
  return new Blob([out], {type: 'image/png'});
}
