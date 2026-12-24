import { createFaxView } from './fax-view.js?v=05c';
import { WefaxDecoder } from './wefax-core.js?v=04a';
import { ScreenAwake } from './screen-awake.js?v=05a';
// V0.6a-exp : P2 (dérive/ruptures), P1 (calage sécurisé), P0 (diagnostic).
import { WefaxDrift } from './wefax-drift.js?v=06a';
import { SafeSync } from './wefax-sync-safe.js?v=06a';
import { estimateClockPpmP2 } from './wefax-calibration-p2.js?v=06a';
import { InputProbe } from './wefax-probe.js?v=06a';
import { ReceptionDiag, APP_VERSION, pngWithText } from './wefax-diag.js?v=06a';
import { CmaEqualizer } from './wefax-cma.js?v=06c';
import { repairRuptureRows } from './wefax-repair.js?v=06e';
import { TuningAid } from './wefax-tuning.js?v=06f2';
import { renderStations } from './wefax-stations.js?v=06e';
import { AptWatcher } from './wefax-apt.js?v=07a';
import { galleryAdd, galleryList, galleryGet, galleryRemove, galleryClear, thumbnail, makeZip, downloadBlob } from './wefax-gallery.js?v=07a';

const $ = id => document.getElementById(id);
const ui = Object.fromEntries([
  'device','permissions','channel','start','stop','file','decodeFile','ioc','lpm','center','shift',
  'offset','offsetOut','slant','slantOut','invert','resetCorrections','save','clear','resumeAudio','state',
  'wakeIndicator','level','tone','tuningWrap','tuningCanvas','tuningOut','tuningShow','stationsSettings','stationList','autoMode','autoMaxMin','autoSettings','galleryList','galleryCount','galleryExportAll','galleryClear','lines','syncState','clockPpm','autoClockFile','clockState','autoSync','imageMeta','image','empty','dot','message','meterFill','lastLine','lastLineWrap','compatMode','zoom','canvasScroll',
  'autoOffset','autoDrift','autoRupt','syncDetail','diagEnabled','diagRecord','diagMaxRec','diagSummary','diagReport','diagWav',
  'sharpness','echoEq','quickOffset','qoRange','qoOut','qoMinus10','qoMinus1','qoPlus1','qoPlus10','qoReset'
].map(id => [id, $(id)]));
const ctx2d = ui.image.getContext('2d', {willReadFrequently: false});
const tuning = new TuningAid(ui.tuningCanvas, ui.tuningOut);
const faxView = createFaxView({image:ui.image,scroll:ui.canvasScroll,paper:document.getElementById('faxPaper'),orientation:document.getElementById('viewOrientation'),getLineCount:()=>rows.length});
const MAX_LINES = 3000;
const lastLine2d = ui.lastLine.getContext('2d');
let audioHealthTimer = null;
let lastStatsAt = 0;
let warnedNoAudio = false;
let startAttempt = 0;
let rows = [];
let running = false;
let audioContext = null;
let mediaStream = null;
let sourceNode = null;
let workletNode = null;
let cancelFile = false;
let renderQueued = false;
let renderedRows = 0;
let needsCompleteRender = false;
let startedAt = null;
let recordedSource = '';
// V0.6a-exp : estimateurs P2/P1 et diagnostic P0.
let drift = null;
let safeSync = null;
let currentSampleRate = null;
let currentLinePpm = 0;
let spProbe = null;
let spReportAt = 0;
let workletFlushed = null;
const diag = new ReceptionDiag();
const lineSeconds = () => 60 / Number(ui.lpm.value);
// Correction automatique (px) de la ligne y : dérive validée et, si demandé, ruptures validées.
function autoCorr(y) {
  if (!ui.autoSync.checked || !drift) return 0;
  return drift.correction(y, {drift: ui.autoDrift.checked, ruptures: ui.autoRupt.checked});
}
function ensureEstimators(width) {
  if (drift || !currentSampleRate) return;
  const spp = currentSampleRate * lineSeconds() / width * (1 + currentLinePpm / 1e6);
  drift = new WefaxDrift({width, samplesPerPixel: spp, sampleRate: currentSampleRate, lineSeconds: lineSeconds()});
  safeSync = new SafeSync(width);
  safeSync.attachRows(y => rows[y]);
  // Une marge confirmée par P1 (repère persistant) sert aussi à mesurer la dérive (P2).
  drift.anchorProvider = () => safeSync.anchorPoints();
}
// La mise en veille n'est bloquee que pendant une reception microphone.
// Le decodeur WEFAX, le traitement WAV et l'export PNG ne sont pas modifies.
const screenAwake = new ScreenAwake(ui.wakeIndicator, {
  onReturnToForeground: () => {
    if (!running || !mediaStream) return;
    if (!audioContext || audioContext.state !== 'running') {
      ui.resumeAudio.hidden = false;
      state('Audio suspendu');
      notice('Retour au premier plan : audio suspendu. Toucher « Activer audio » pour reprendre ; les lignes manquantes ne peuvent pas être récupérées.', 'error');
    } else {
      notice('Retour au premier plan : vérifier que le compteur de lignes progresse. Une interruption audio pendant la veille n’est pas récupérable.', 'idle');
    }
  }
});

function notice(message, type = 'idle') {
  ui.message.textContent = message;
  ui.dot.className = `status-dot ${type === 'error' ? 'error' : type === 'active' ? 'active' : ''}`;
}
function state(s) { ui.state.textContent = s; }
function setRunning(yes) {
  running = yes;
  ui.start.disabled = yes;
  ui.decodeFile.disabled = yes;
  ui.permissions.disabled = yes;
  ui.stop.disabled = !yes;
  if (!yes) ui.resumeAudio.hidden = true;
  ui.ioc.disabled = yes;
  ui.lpm.disabled = yes;
  ui.center.disabled = yes;
  ui.shift.disabled = yes;
  ui.channel.disabled = yes;
  ui.device.disabled = yes;
  ui.compatMode.disabled = yes;
  ui.clockPpm.disabled = yes;
  ui.autoClockFile.disabled = yes;
  ui.sharpness.disabled = yes;
  ui.echoEq.disabled = yes;
  // V0.6a-exp : le diagnostic se choisit avant la réception.
  ui.diagEnabled.disabled = yes;
  ui.diagRecord.disabled = yes || !ui.diagEnabled.checked;
  ui.diagMaxRec.disabled = yes || !ui.diagEnabled.checked;
}
function config() {
  return {
    linePpm: Number(ui.clockPpm.value),
    ioc: Number(ui.ioc.value), lpm: Number(ui.lpm.value),
    center: Number(ui.center.value), shift: Number(ui.shift.value), maxLines: MAX_LINES,
    sharpness: ui.sharpness.value,
    echoEq: ui.echoEq.checked
  };
}
function validateConfig() {
  const c = config();
  if (!Number.isFinite(c.linePpm) || Math.abs(c.linePpm) > 1500) throw Error('Correction d’horloge invalide (±1500 ppm).');
  if (!(c.center >= 500 && c.center <= 5000)) throw Error('La fréquence centrale doit être comprise entre 500 et 5 000 Hz.');
  return c;
}
function resetCorrectionInputs() {
  ui.offset.min = -Math.round(Math.PI * Number(ui.ioc.value) / 2);
  ui.offset.max = Math.round(Math.PI * Number(ui.ioc.value) / 2);
  ui.qoRange.min = ui.offset.min;
  ui.qoRange.max = ui.offset.max;
  ui.offset.value = '0';
  ui.slant.value = '0';
  ui.invert.checked = false;
  updateCorrectionLabels();
}
function updateCorrectionLabels() {
  ui.offsetOut.textContent = `${ui.offset.value} px`;
  // V0.6b-exp : le recalage rapide sous la carte reflète le même réglage.
  ui.qoRange.value = ui.offset.value;
  ui.qoOut.textContent = `${ui.offset.value} px`;
  ui.slantOut.textContent = `${Number(ui.slant.value).toFixed(2).replace('.', ',')} px/ligne`;
}
function resetImage() {
  rows = [];
  renderedRows = 0;
  needsCompleteRender = false;
  ui.image.style.display = 'none';
  ui.quickOffset.hidden = true;
  ui.empty.style.display = 'flex';
  ui.image.width = Math.round(Math.PI * Number(ui.ioc.value));
  ui.image.height = 1;
  ui.canvasScroll.style.setProperty('--fax-width', ui.image.width + 'px');
  ui.lines.textContent = '0';
  ui.level.textContent = '—';
  ui.meterFill.style.width = '0%';
  ui.lastLineWrap.hidden = true;
  ui.lastLine.width = ui.image.width;
  ui.lastLine.height = 1;
  ui.tone.textContent = '—';
  ui.clockState.textContent = '0 ppm';
  ui.imageMeta.textContent = 'En attente d’un signal WEFAX';
  ui.save.disabled = true;
  startedAt = null;
  recordedSource = '';
  resetCorrectionInputs();
  drift = null;
  safeSync = null;
  offsetCache.key = null;
  repairedRows = new Map();
  updateSyncLabel();
  faxView.refresh();
}
function fmtPpm(v) { return `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}`; }
function updateSyncLabel() {
  // Synchro : repère horizontal confirmé (P1) et sa confiance.
  if (!ui.autoSync.checked) ui.syncState.textContent = 'Manuelle';
  else if (!ui.autoOffset.checked) ui.syncState.textContent = 'Calage désactivé';
  else ui.syncState.textContent = safeSync?.label() || 'Recherche';
  // Horloge : dérive mesurée (P2), validée ou non, et correction appliquée.
  const e = drift?.estimate;
  if (e && Number.isFinite(e.ppm) && !e.validated) {
    ui.clockState.textContent = `${fmtPpm(e.ppm)} ±${Math.round(e.sePpm)} ppm (mesure)`;
  } else if (e && e.validated) {
    const applied = drift.applied && ui.autoSync.checked && ui.autoDrift.checked;
    ui.clockState.textContent = `${fmtPpm(e.ppm)} ±${Math.round(Math.max(1, e.sePpm))} ppm ${applied ? '✓' : e.significant ? '(non appliquée)' : '(≈ 0)'}`;
  }
  if (ui.syncDetail) {
    const s = drift ? drift.summary() : null;
    const parts = [];
    if (s) {
      const d = s.drift;
      parts.push(`Dérive : ${d.ppm === null ? 'en mesure' : `${fmtPpm(d.ppm)} ± ${String(Math.max(0.1, d.sePpm)).replace('.', ',')} ppm, ${d.status}${d.source ? `, source ${d.source}` : ''}`}.`);
      parts.push(`Correction appliquée : ${s.applied && ui.autoSync.checked && ui.autoDrift.checked ? `${fmtPpm(s.applied.ppm)} ppm` : 'aucune'}.`);
      parts.push(`Ruptures validées : ${s.ruptures.length}${s.ruptures.length ? ` (dernière ligne ${s.ruptures.at(-1).row}, ${s.ruptures.at(-1).px > 0 ? '+' : ''}${String(s.ruptures.at(-1).px).replace('.', ',')} px)` : ''}${ui.autoRupt.checked ? ', compensées' : ', non compensées'}.`);
      parts.push(`Lignes mesurables : ${Math.round(100 * s.measurableFraction)} %.`);
    }
    const a = safeSync?.anchor;
    parts.push(`Repère : ${a ? `${a.source}, confiance ${Math.round(100 * a.confidence)} %` : 'aucun repère confirmé'}.`);
    ui.syncDetail.textContent = parts.join(' ');
  }
}
function updateStats(s) {
  lastStatsAt = Date.now();
  const db = 20 * Math.log10(Math.max(1e-7, s.rms));
  ui.level.textContent = db.toFixed(0) + ' dB';
  ui.tone.textContent = Math.round(s.frequency) + ' Hz';
  ui.meterFill.style.width = Math.max(0, Math.min(100, (db + 70) / 60 * 100)) + '%';
}
function showLastLine(line) {
  const w = line.length;
  if (ui.lastLine.width !== w) ui.lastLine.width = w;
  const imageData = lastLine2d.createImageData(w, 1);
  const data = imageData.data;
  for (let i = 0; i < w; i++) {
    const v = line[i];
    const j = i * 4;
    data[j] = data[j + 1] = data[j + 2] = v;
    data[j + 3] = 255;
  }
  lastLine2d.putImageData(imageData, 0, 0);
  ui.lastLineWrap.hidden = false;
}
function receiveLine(line, frame) {
  if (rows.length >= MAX_LINES) return;
  if (!(line instanceof Uint8Array)) line = new Uint8Array(line);
  rows.push(line);
  const y = rows.length - 1;
  ensureEstimators(line.length);
  if (!autoReplay) diag.onLine(y, frame);
  if (drift) {
    // P2 puis P1. Les lignes reçues ne sont jamais modifiées.
    const before = autoSnapshot();
    drift.push(line, y);
    safeSync.push(line, y, autoCorr, yy => drift.testCorrection(yy));
    if (autoSnapshot() !== before) {
      needsCompleteRender = true;
      queueRender();
    }
  }
  if (rows.length % 16 === 0) { updateSyncLabel(); updateDiagSummary(); }
  ui.lines.textContent = String(rows.length);
  ui.imageMeta.textContent = `${rows[0].length} × ${rows.length} px · IOC ${ui.ioc.value} · ${ui.lpm.value} LPM`;
  ui.save.disabled = false;
  ui.empty.style.display = 'none';
  ui.image.style.display = 'block';
  ui.quickOffset.hidden = false;
  showLastLine(line);
  queueRender();
  if (autoState !== 'off' && !autoReplay) { autoOnLine(line); return; }
  if (rows.length === MAX_LINES && running) {
    notice('Limite de 3 000 lignes atteinte. Réception interrompue.', 'idle');
    stopInput();
  }
}
const offsetCache = {key: null, value: 0};
let repairedRows = new Map();
// Empreinte de l'état des corrections automatiques : un changement impose un rendu complet.
function autoSnapshot() {
  if (!drift) return '';
  return `${drift.applied ? drift.applied.ppm.toFixed(3) : '-'}|${drift.ruptures.length}|${safeSync?.anchor ? safeSync.anchor.source : '-'}`;
}
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {renderQueued = false; drawImage();});
}
// Mise à jour incrémentale : ne pas reconstruire 2 millions de pixels à chaque ligne.
// Réserve la hauteur du canvas par blocs de 64 lignes ; la mise à jour complète
// n'est nécessaire que lors d'un agrandissement ou d'une correction manuelle.
function drawImage() {
  if (!rows.length) return;
  const w = rows[0].length, h = rows.length;
  const targetHeight = Math.min(MAX_LINES, Math.ceil(h / 64) * 64);
  if (ui.image.width !== w || ui.image.height !== targetHeight) {
    ui.image.width = w;
    ui.image.height = targetHeight;
    needsCompleteRender = true;
  }
  const begin = needsCompleteRender ? 0 : renderedRows;
  if (begin >= h) return;
  const img = ctx2d.createImageData(w, h - begin);
  const data = img.data;
  const t0 = performance.now();
  const fullRender = begin === 0;
  // Manuel (inchangé) + automatique : calage horizontal P1 et dérive/ruptures P2 validées.
  // Le décalage automatique n'est recalculé qu'au rendu complet : les lignes
  // ajoutées ensuite utilisent la même valeur (pas de marche entre groupes de lignes).
  if (fullRender || offsetCache.key === null) {
    offsetCache.value = ui.autoSync.checked && ui.autoOffset.checked && safeSync ? safeSync.offset(autoCorr) : 0;
    offsetCache.key = autoSnapshot();
  }
  const autoOffset = offsetCache.value;
  const offset = Number(ui.offset.value) + autoOffset;
  const slant = Number(ui.slant.value);
  const invert = ui.invert.checked;
  // V0.6e : la ligne qui contient une rupture validée est remplacée, à l'affichage
  // seulement, par la moyenne de ses voisines (si elle s'en écarte nettement).
  if (fullRender) {
    repairedRows = ui.autoSync.checked && ui.autoRupt.checked && drift && drift.ruptures.length
      ? repairRuptureRows(rows, drift.ruptures, yy => offset + slant * yy + autoCorr(yy)) : new Map();
  }
  for (let y = begin; y < h; y++) {
    const fix = repairedRows.get(y);
    const row = fix ? fix.row : rows[y];
    const shift = fix ? 0 : Math.round(offset + slant * y + autoCorr(y));
    const modShift = ((shift % w) + w) % w;
    const rowStart = (y - begin) * w * 4;
    for (let x = 0; x < w; x++) {
      const sourceX = (x + w - modShift) % w;
      const v = invert ? 255 - row[sourceX] : row[sourceX];
      const idx = rowStart + x * 4;
      data[idx] = data[idx+1] = data[idx+2] = v;
      data[idx+3] = 255;
    }
  }
  ctx2d.putImageData(img, 0, begin);
  renderedRows = h;
  needsCompleteRender = false;
  diag.onRender(performance.now() - t0, fullRender);
  faxView.refresh();
}

async function listInputs(askPermission = false) {
  if (!navigator.mediaDevices?.enumerateDevices) {
    notice('Capture audio indisponible. Ouvrir la page en HTTPS, ou sur localhost.', 'error');
    return;
  }
  let tempStream;
  try {
    if (askPermission) {
      tempStream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
    }
    const previous = ui.device.value;
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    ui.device.replaceChildren(new Option('Périphérique par défaut', ''));
    devices.filter(device => device.deviceId).forEach((device,i) => ui.device.add(new Option(device.label || `Entrée audio ${i + 1}`, device.deviceId)));
    if ([...ui.device.options].some(o => o.value === previous)) ui.device.value = previous;
    if (askPermission) notice(`${devices.length} entrée(s) audio détectée(s). Choisir le microphone ou l’interface ligne/USB.`);
  } catch (err) {
    notice(`Accès aux entrées audio refusé ou indisponible : ${err.message}`, 'error');
  } finally {
    tempStream?.getTracks().forEach(track => track.stop());
  }
}
// La sélection stricte d’un périphérique peut devenir invalide sur mobile.
// On conserve les préférences de capture et on revient à l’entrée par défaut
// seulement lorsque la source demandée n’est pas disponible.
async function openAudioInput() {
  const preferredId = ui.device.value;
  const options = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    channelCount: {ideal: 1}
  };
  if (preferredId) options.deviceId = {exact: preferredId};
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: options, video: false});
    return {stream, fallback: false, requested: options};
  } catch (err) {
    if (!['NotFoundError', 'OverconstrainedError'].includes(err.name)) throw err;
    // getUserMedia({audio:true}) évite notamment un deviceId périmé.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
      return {stream, fallback: true, requested: {audio: true}};
    } catch (retryError) {
      throw retryError;
    }
  }
}
function explainAudioError(err) {
  if (['NotFoundError', 'OverconstrainedError'].includes(err.name))
    return 'Aucune entrée audio utilisable. Vérifier qu’un microphone est disponible sur cet appareil, puis actualiser les entrées.';
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(err.name))
    return 'Accès au microphone refusé ou bloqué. Autoriser le microphone pour ce site dans le navigateur et les réglages de l’appareil.';
  if (['NotReadableError', 'TrackStartError', 'AbortError'].includes(err.name))
    return 'Le microphone est détecté mais ne peut pas être ouvert. Fermer les applications qui utilisent déjà le son et réessayer.';
  return err.message || String(err);
}
async function stopInput() {
  f5pgpWefaxSdrStopInternal(); // Aucun PCM SDR après le stop du moteur WEFAX.
  autoOnStop();
  screenAwake.stop();
  // P0 : récupérer la fin de l'enregistrement et le dernier état de la sonde.
  if (workletNode && workletNode.port && diag.enabled && !workletFlushed) {
    workletFlushed = new Promise(resolve => { diag._flushResolve = resolve; setTimeout(resolve, 400); });
    try { workletNode.port.postMessage({type: 'flush'}); } catch (_) {}
    await workletFlushed;
  }
  if (spProbe) {
    const last = spProbe.flush();
    if (last) diag.onPcm(last);
    diag.onProbe({final: true, snapshot: spProbe.snapshot(), events: spProbe.takeEvents(), levels: spProbe.takeLevels()});
    spProbe = null;
  }
  diag.stopMonitors?.();
  ++startAttempt;
  cancelFile = true;
  if (audioHealthTimer) clearInterval(audioHealthTimer);
  audioHealthTimer = null;
  const contextToClose = audioContext;
  audioContext = null;
  try { workletNode?.disconnect(); } catch (_) {}
  try { sourceNode?.disconnect(); } catch (_) {}
  tuning.detach();
  ui.tuningWrap.hidden = true;
  if (workletNode) workletNode.onaudioprocess = null;
  workletNode = null;
  sourceNode = null;
  mediaStream?.getTracks().forEach(track => track.stop());
  mediaStream = null;
  if (contextToClose) { try { await contextToClose.close(); } catch (_) {} }
  setRunning(false);
  workletFlushed = null;
  state(rows.length ? 'Terminé' : 'Prêt');
  updateSyncLabel();
  updateDiagSummary();
}
// Sur iOS Safari, AudioContext doit être créé et activé pendant le clic
// (avant tout await, notamment avant la permission getUserMedia).
// On ne bloque jamais sur une promesse resume() qui peut rester en attente.
function tryResumeAudio() {
  const context = audioContext;
  if (!context) return;
  try {
    const promise = context.resume();
    promise?.catch(err => notice(`Activation audio : ${err.name || 'Erreur'} — ${err.message}`, 'error'));
  } catch (err) {
    notice(`Activation audio impossible : ${err.message}`, 'error');
  }
  setTimeout(() => {
    if (context !== audioContext || !running) return;
    const active = context.state === 'running';
    ui.resumeAudio.hidden = active;
    state(active ? 'Écoute en direct' : 'Audio suspendu');
    if (active) notice(`Microphone et moteur audio actifs (${Math.round(context.sampleRate)} Hz).`, 'active');
    else notice(`Microphone accessible, mais moteur audio ${context.state}. Appuyer sur « Activer audio » ; garder l’application au premier plan.`, 'error');
  }, 450);
}
async function startLive() {
  if (running) return;
  const attempt = ++startAttempt;
  try {
    const options = validateConfig();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Error('Capture micro indisponible : ouvrir le site en HTTPS (pas HTTP).');
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) throw Error('Web Audio indisponible dans ce navigateur.');
    resetImage();
    autoBegin();
    diag.reset({enabled: ui.diagEnabled.checked, record: ui.diagRecord.checked,
      maxRecordSeconds: Number(ui.diagMaxRec.value) * 60, path: 'réception en direct'});
    currentLinePpm = options.linePpm;
    state('Connexion…');
    ui.clockState.textContent = `${options.linePpm >= 0 ? '+' : ''}${options.linePpm} ppm (manuel)`;
    // IMPORTANT : ces deux appels restent synchrones dans le geste utilisateur.
    audioContext = new AudioCtor();
    const context = audioContext;
    currentSampleRate = context.sampleRate;
    const unlock = context.resume();
    unlock?.catch(() => {}); // diagnostiqué ensuite sans attente infinie
    const {stream, fallback, requested} = await openAudioInput();
    if (attempt !== startAttempt) {stream.getTracks().forEach(track => track.stop()); return;}
    mediaStream = stream;
    diag.describeTrack(stream, requested);
    if (fallback) ui.device.value = '';
    // AudioWorklet est privilégié. Le mode compatibilité utilise ScriptProcessor
    // comme repli lorsqu'il est absent ou que le chargement échoue.
    let useLegacy = ui.compatMode.checked || !window.AudioWorkletNode || !context.audioWorklet;
    if (!useLegacy) {
      try {
        await context.audioWorklet.addModule(new URL('./wefax-worklet-exp.js?v=06a', import.meta.url));
        workletNode = new AudioWorkletNode(context, 'wefax-audio-processor-exp', {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1]
        });
        workletNode.port.onmessage = event => {
          if (event.data.type === 'line') receiveLine(event.data.pixels, event.data.frame);
          if (event.data.type === 'stats') updateStats(event.data.stats);
          if (event.data.type === 'diag') { diag.onProbe(event.data); if (event.data.final) diag._flushResolve?.(); }
          if (event.data.type === 'pcm') diag.onPcm(event.data.chunk);
          if (event.data.type === 'limit') {
            notice('Limite de lignes atteinte.'); stopInput();
          }
        };
        workletNode.onprocessorerror = () => {
          notice('Traitement AudioWorklet interrompu. Relancer avec le « Mode audio de compatibilité ».', 'error');
        };
        workletNode.port.postMessage({type: 'init', options, channel: ui.channel.value,
          diag: {enabled: diag.enabled, record: diag.record, maxRecordSeconds: diag.maxRecordSeconds}});
      } catch (error) {
        console.warn('AudioWorklet indisponible ; repli audio activé :', error);
        useLegacy = true;
        try { workletNode?.disconnect(); } catch (_) {}
        workletNode = null;
      }
    }
    if (useLegacy) {
      if (typeof context.createScriptProcessor !== 'function') {
        throw Error('Ni AudioWorklet ni le moteur audio de compatibilité ne sont disponibles.');
      }
      const decoder = new WefaxDecoder({...options, sampleRate: context.sampleRate}, receiveLine, updateStats);
      const spEq = options.echoEq ? new CmaEqualizer({sampleRate: context.sampleRate, center: options.center}) : null;
      workletNode = context.createScriptProcessor(2048, 2, 1);
      spProbe = diag.enabled ? new InputProbe({sampleRate: context.sampleRate, record: diag.record,
        maxRecordSeconds: diag.maxRecordSeconds, mode: 'ScriptProcessor'}) : null;
      spReportAt = context.sampleRate;
      workletNode.onaudioprocess = event => {
        event.outputBuffer.getChannelData(0).fill(0); // Ne rien diffuser
        const buffer = event.inputBuffer;
        const a = buffer.getChannelData(0);
        const b = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
        const channel = ui.channel.value;
        let input = a;
        if (b && channel === 'right') input = b;
        if (b && channel === 'mix') {
          input = new Float32Array(a.length);
          for (let i = 0; i < a.length; i++) input[i] = (a[i] + b[i]) * 0.5;
        }
        if (spProbe) {
          for (const c of spProbe.observe(input, {playbackTime: event.playbackTime})) diag.onPcm(c);
          if (spProbe.frames >= spReportAt) {
            spReportAt += context.sampleRate;
            diag.onProbe({snapshot: spProbe.snapshot(), events: spProbe.takeEvents(), levels: spProbe.takeLevels(), eq: spEq ? spEq.status() : null});
          }
        }
        if (!decoder.processBlock(spEq ? spEq.process(input) : input)) {
          notice('Nombre maximal de lignes atteint.');
          stopInput();
        }
      };
    }
    sourceNode = context.createMediaStreamSource(mediaStream);
    sourceNode.connect(workletNode);
    // V0.6e : aide à l'accord, branchée en parallèle (n'affecte pas le décodage).
    tuning.setTargets(ui.center.value, ui.shift.value);
    if (ui.tuningShow.checked) { tuning.attach(context, sourceNode); ui.tuningWrap.hidden = false; }
    workletNode.connect(context.destination); // sortie 100 % silencieuse
    setRunning(true);
    diag.describeContext(context, useLegacy ? 'ScriptProcessor (compatibilité)' : 'AudioWorklet');
    diag.startMonitors();
    screenAwake.start(); // La demande est facultative : un refus ne coupe jamais le microphone.
    recordedSource = fallback ? 'Microphone par défaut (repli)' :
      (mediaStream.getAudioTracks()[0]?.label || ui.device.selectedOptions[0]?.textContent || 'Entrée par défaut');
    startedAt = new Date();
    lastStatsAt = Date.now();
    warnedNoAudio = false;
    audioHealthTimer = setInterval(() => {
      if (!running || audioContext !== context || warnedNoAudio) return;
      if (context.state === 'running' && Date.now() - lastStatsAt > 4000) {
        warnedNoAudio = true;
        notice('Microphone autorisé, mais aucun échantillon traité. Dans « Réglages du WEFAX », essayer le mode audio de compatibilité puis relancer.', 'error');
      }
    }, 2000);
    context.onstatechange = () => {
      if (audioContext !== context || !running) return;
      const active = context.state === 'running';
      ui.resumeAudio.hidden = active;
      state(active ? 'Écoute en direct' : 'Audio suspendu');
      if (!active) notice(`Moteur audio ${context.state}. Appuyer sur « Activer audio ».`, 'error');
    };
    if (context.state !== 'running') {
      ui.resumeAudio.hidden = false;
      state('Activation audio…');
      notice('Microphone ouvert. Si les lignes ne progressent pas, appuyer sur « Activer audio ».', 'idle');
      tryResumeAudio();
    } else {
      state('Écoute en direct');
      notice(`Microphone ouvert (${Math.round(context.sampleRate)} Hz), moteur ${useLegacy ? 'compatibilité' : 'AudioWorklet'} actif.`, 'active');
    }
    listInputs(false);
  } catch (err) {
    await stopInput();
    const detail = err.name ? ` (${err.name}${err.message ? ': ' + err.message : ''})` : '';
    notice(`Impossible de démarrer l’écoute : ${explainAudioError(err)}${detail}`, 'error');
  }
}
// Panneau de réglages modal : conserve tous les contrôles et leurs identifiants.
// Aucun changement du moteur audio, de la synchronisation ni de l'export.
const settingsDialog = $('settingsDialog');
const settingsToggle = $('settingsToggle');
const settingsClose = $('settingsClose');
settingsToggle.addEventListener('click', () => {
  settingsDialog.showModal();
  document.body.classList.add('settings-modal-open');
});
settingsClose.addEventListener('click', () => settingsDialog.close());
// Dès qu'un fichier est lancé, rendre immédiatement la carte visible.
$('decodeFile').addEventListener('click', () => { if (settingsDialog.open) settingsDialog.close(); });
settingsDialog.addEventListener('click', event => {
  if (event.target === settingsDialog) settingsDialog.close();
});
settingsDialog.addEventListener('close', () => {
  document.body.classList.remove('settings-modal-open');
  settingsToggle.focus({preventScroll:true});
});
settingsDialog.addEventListener('cancel', () => document.body.classList.remove('settings-modal-open'));

ui.zoom.addEventListener('click', () => {
  const isZoomed = ui.canvasScroll.classList.toggle('zoomed');
  ui.zoom.textContent = isZoomed ? 'Ajuster' : 'Zoom 1:1';
  ui.canvasScroll.scrollLeft = 0;
  faxView.refresh();
});
ui.resumeAudio.addEventListener('click', tryResumeAudio);
async function decodeFile() {
  if (running) return;
  const file = ui.file.files[0];
  if (!file) { notice('Choisir d’abord un fichier audio.', 'error'); return; }
  let context = null;
  // Permet de ne nettoyer que la lecture en cours, sans toucher à une
  // nouvelle acquisition démarrée après un éventuel arrêt utilisateur.
  const fileAttempt = startAttempt;
  try {
    const options = validateConfig();
    resetImage();
    autoBegin();
    diag.reset({enabled: ui.diagEnabled.checked, record: false, path: 'fichier'});
    cancelFile = false;
    setRunning(true);
    state('Ouverture du fichier…');
    notice(`Décodage local du fichier ${file.name}`, 'active');
    // WAV PCM : analyse au taux d'échantillonnage natif, sans AudioContext.
    // Pour les autres formats audio : décodeur Web Audio du navigateur.
    let pcmWav = null;
    if (/\.wav$/i.test(file.name) || file.type === 'audio/wav' || file.type === 'audio/x-wav') {
      pcmWav = await openPcmWav(file);
    }
    if (cancelFile) return;
    if (!pcmWav) {
      context = new AudioContext();
      audioContext = context;
    }
    const buffer = pcmWav ? null : await context.decodeAudioData(await file.arrayBuffer());
    if (cancelFile) return;
    const sampleRate = pcmWav ? pcmWav.sampleRate : buffer.sampleRate;
    const selected = ui.channel.value;
    let calibrated = null;
    let calibrationInfo = null;
    if (pcmWav && ui.autoClockFile.checked) {
      state('Mesure de la période des lignes…');
      notice('Mesure de la période des lignes par corrélation entre lignes (P2).', 'active');
      calibrationInfo = await estimateClockPpmP2(pcmWav, options, selected,
        percent => { ui.clockState.textContent = `Analyse ${percent} %`; },
        () => cancelFile || !running);
      if (cancelFile || !running) return;
      // Seule une mesure validée et significative est appliquée au découpage des lignes.
      if (calibrationInfo && calibrationInfo.ppm !== null && calibrationInfo.ppm !== 0) calibrated = calibrationInfo;
      diag.event('étalonnage WAV (P2)', {result: calibrationInfo ? {ppm: calibrationInfo.ppm, sePpm: calibrationInfo.sePpm, reason: calibrationInfo.reason, method: calibrationInfo.method} : null});
    }
    const appliedPpm = calibrated ? calibrated.ppm : options.linePpm;
    ui.clockState.textContent = calibrated ? `${appliedPpm.toFixed(1).replace('.',',')} ppm (mesuré)`
      : `${appliedPpm>=0?'+':''}${appliedPpm} ppm (manuel)`;
    currentSampleRate = sampleRate;
    currentLinePpm = appliedPpm;
    const fileProbe = diag.enabled ? new InputProbe({sampleRate, mode: 'fichier'}) : null;
    const fileEq = options.echoEq ? new CmaEqualizer({sampleRate, center: options.center}) : null;
    const decoder = new WefaxDecoder({...options, linePpm:appliedPpm, sampleRate}, receiveLine, updateStats);
    const left = buffer?.getChannelData(0);
    const right = buffer && buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const chunkSize = 32768;
    state('Décodage du fichier');
    notice(`Lecture à ${Math.round(sampleRate)} Hz · horloge ${appliedPpm.toFixed(1)} ppm${calibrated ? ' (mesurée)' : ' (manuelle ou sans repère détecté)'}.`, 'active');
    async function feed(pcm, progress) {
      if (fileProbe) fileProbe.observe(pcm, {});
      if (!decoder.processBlock(fileEq ? fileEq.process(pcm) : pcm)) return false;
      ui.imageMeta.textContent = `${decoder.width} × ${rows.length} px · analysé ${Math.round(progress * 100)} %`;
      return true;
    }
    if (pcmWav) {
      let k=0;
      for await (const block of pcmWav.blocks(selected, chunkSize)) {
        if (cancelFile || !running || rows.length >= MAX_LINES) break;
        if (!await feed(block.pcm,block.progress)) break;
        // Laisser le navigateur mobile rendre l'image regulierement.
        if ((k++ & 3) === 0) await new Promise(resolve => setTimeout(resolve,0));
      }
    } else {
      for (let start = 0; start < left.length; start += chunkSize) {
        if (cancelFile || !running || rows.length >= MAX_LINES) break;
        const end = Math.min(start + chunkSize, left.length);
        let pcm;
        if (!right || selected === 'left') pcm = left.subarray(start,end);
        else if (selected === 'right') pcm = right.subarray(start,end);
        else {
          pcm = new Float32Array(end-start);
          for (let n=start; n<end; n++) pcm[n-start] = 0.5*(left[n]+right[n]);
        }
        if (!await feed(pcm,end/left.length)) break;
        if (((start / chunkSize) & 3) === 0) await new Promise(resolve => setTimeout(resolve,0));
      }
    }
    if (fileProbe) diag.onProbe({final: true, snapshot: fileProbe.snapshot(), events: fileProbe.takeEvents(), levels: fileProbe.takeLevels(), eq: fileEq ? fileEq.status() : null});
    if (!cancelFile) {
      recordedSource = file.name;
      startedAt = new Date();
      state('Terminé');
      notice(`${rows.length} ligne(s) reconstruites · période ${appliedPpm.toFixed(1)} ppm${calibrated?' (calibrée)':' (non calibrée)'}.`, 'idle');
    }
  } catch (err) {
    notice(`Décodage impossible : ${err.message}`, 'error');
  } finally {
    // Corrige la régression V0.2c : en mode WAV PCM natif context === null,
    // mais les commandes doivent être réactivées à la fin (ou en cas d'erreur).
    if (fileAttempt === startAttempt) {
      await stopInput();
    } else if (context && context !== audioContext) {
      try { await context.close(); } catch (_) {}
    }
  }
}

ui.permissions.addEventListener('click', () => listInputs(true));
ui.start.addEventListener('click', startLive);
ui.stop.addEventListener('click', async () => {await stopInput();notice(`Écoute arrêtée. ${rows.length} ligne(s) conservée(s).`);});
ui.decodeFile.addEventListener('click', decodeFile);
ui.clear.addEventListener('click', async () => {if (running) await stopInput();resetImage();state('Prêt');notice('Image effacée. Prêt pour une nouvelle acquisition.');});
ui.ioc.addEventListener('change', () => {if (!running) resetImage();});
ui.lpm.addEventListener('change', () => {if (!running) resetImage();});
ui.autoSync.addEventListener('change', () => {updateSyncLabel();needsCompleteRender=true;queueRender();});
for (const id of ['autoOffset','autoDrift','autoRupt']) ui[id].addEventListener('change', () => {updateSyncLabel();needsCompleteRender=true;queueRender();});
for (const id of ['offset','slant','invert']) ui[id].addEventListener('input', () => {needsCompleteRender=true;updateCorrectionLabels();queueRender();});
ui.resetCorrections.addEventListener('click', () => {resetCorrectionInputs();needsCompleteRender=true;queueRender();});
ui.save.addEventListener('click', () => {
  if (!rows.length) return;
  drawImage();
  // Le canvas affiche provisoirement des blocs de 64 lignes pour economiser
  // les allocations. L'export doit etre recadre au nombre reel de lignes.
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = rows[0].length;
  exportCanvas.height = rows.length;
  const exportCtx = exportCanvas.getContext('2d');
  if (!exportCtx) { notice('Export PNG impossible (canvas).', 'error'); return; }
  exportCtx.drawImage(ui.image, 0, 0, exportCanvas.width, exportCanvas.height, 0, 0, exportCanvas.width, exportCanvas.height);
  exportCanvas.toBlob(async rawBlob => {
    if (!rawBlob) {notice('Export PNG indisponible.', 'error');return;}
    // Métadonnées de provenance (les pixels ne sont pas modifiés).
    let blob = rawBlob;
    try { blob = await pngWithText(rawBlob, pngMetadata()); } catch (_) { blob = rawBlob; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = (startedAt || new Date()).toISOString().replace(/[-:]/g,'').replace(/\..*/, '').replace('T','-');
    a.href = url;
    a.download = `WEFAX_${stamp}_${ui.ioc.value}IOC.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
    notice(`Export PNG de ${rows.length} lignes. Source : ${recordedSource || 'réception locale'}.`);
  },'image/png');
});
function settingsSnapshot() {
  return {sharpness: ui.sharpness.value, echoEq: ui.echoEq.checked, ioc: Number(ui.ioc.value), lpm: Number(ui.lpm.value), center: Number(ui.center.value), shift: Number(ui.shift.value),
    linePpm: currentLinePpm, compat: ui.compatMode.checked, auto: ui.autoSync.checked, autoOffset: ui.autoOffset.checked,
    autoDrift: ui.autoDrift.checked, autoRupt: ui.autoRupt.checked, offset: Number(ui.offset.value), slant: Number(ui.slant.value)};
}
function pngMetadata() {
  const s = drift ? drift.summary() : null;
  const st = settingsSnapshot();
  return {
    Software: APP_VERSION,
    Source: recordedSource || 'réception locale',
    'Creation Time': (startedAt || new Date()).toISOString(),
    Comment: `${rows.length} lignes; IOC ${st.ioc}; ${st.lpm} LPM; netteté ${st.sharpness}; égaliseur ${st.echoEq ? 'oui' : 'non'}; horloge appliquée ${st.linePpm} ppm; ` +
      `corrections auto ${st.auto ? 'oui' : 'non'} (calage ${st.autoOffset ? 'oui' : 'non'}, dérive ${st.autoDrift ? 'oui' : 'non'}, ruptures ${st.autoRupt ? 'oui' : 'non'}); ` +
      `manuel ${st.offset} px / ${st.slant} px par ligne; ` +
      (s ? `dérive mesurée ${s.drift.ppm ?? '-'} ± ${s.drift.sePpm ?? '-'} ppm (${s.drift.status}); appliquée ${s.applied && st.auto && st.autoDrift ? s.applied.ppm : 'aucune'}; ruptures ${s.ruptures.length}` : 'pas de mesure')
  };
}
function updateDiagSummary() {
  if (!ui.diagSummary) return;
  if (!diag.enabled) { ui.diagSummary.textContent = 'Diagnostic désactivé pour cette réception.'; ui.diagWav.disabled = true; return; }
  const p = diag.probeSnapshot, c = p?.counts;
  const r = drift ? drift.ruptures.length : 0;
  const lines = [];
  lines.push(p ? `${p.mode} · ${p.sampleRate} Hz · ${p.seconds.toFixed(0)} s reçues` : 'En attente de données…');
  if (c) lines.push(`Trous de cadence : ${c.quantaGaps + c.callbackGaps} · blocs sans canal : ${c.emptyInput} · silences : ${c.silences} · blocs répétés : ${c.repeatedBlocks} · écrêtage : ${c.clipped}`);
  lines.push(`Ruptures mesurées dans l’image : ${r} · fil principal bloqué > 500 ms : ${diag.loop.over500}`);
  if (diag.record) lines.push(`Enregistrement : ${(diag.pcmFrames / (diag.sampleRate || 1)).toFixed(0)} s (${(diag.pcmFrames * 2 / 1048576).toFixed(1)} Mo)`);
  ui.diagSummary.textContent = lines.join('\n');
  ui.diagWav.disabled = !diag.pcmFrames || running;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function stampName() { return (startedAt || diag.startedWall || new Date()).toISOString().replace(/[-:]/g,'').replace(/\..*/, '').replace('T','-'); }
ui.diagReport.addEventListener('click', () => {
  const s = drift ? drift.summary() : {drift: {status: 'aucune ligne', n: 0}, applied: null, ruptures: [], measurableFraction: 0, blindSpans: [], rejectedCandidates: 0};
  s.ruptures = s.ruptures.map(r => {const y = [r.row - 1, r.row].find(v => repairedRows.has(v)); return y != null ? {...r, repairedRow: y} : r;});
  const text = diag.report({settings: settingsSnapshot(), drift: s, sync: safeSync ? safeSync.summary() : {anchor: null, log: []},
    ruptures: s.ruptures, lineSeconds: lineSeconds(), rows: rows.length, source: recordedSource});
  download(new Blob([text], {type: 'text/plain;charset=utf-8'}), `HFtools_diagnostic_${stampName()}.txt`);
  notice('Rapport de diagnostic exporté.');
});
ui.diagWav.addEventListener('click', () => {
  const blob = diag.wavBlob();
  if (!blob) { notice('Aucun signal enregistré pour cette réception (activer « Enregistrer le signal reçu » avant de recevoir).', 'error'); return; }
  download(blob, `HFtools_signal_recu_${stampName()}_${diag.sampleRate}Hz.wav`);
  notice(`WAV exporté : ${(diag.pcmFrames / diag.sampleRate).toFixed(0)} s à ${diag.sampleRate} Hz, tel que remis au décodeur.`);
});
// V0.6b-exp : recalage horizontal rapide, sous la carte (même valeur que le curseur des réglages).
function setOffset(v) {
  const min = Number(ui.offset.min), max = Number(ui.offset.max), w = max - min;
  // Le décalage est circulaire : au-delà d'un bord, on repart de l'autre.
  let x = Math.round(v);
  while (x > max) x -= w;
  while (x < min) x += w;
  ui.offset.value = String(x);
  needsCompleteRender = true;
  updateCorrectionLabels();
  queueRender();
}
ui.qoRange.addEventListener('input', () => setOffset(Number(ui.qoRange.value)));
for (const [id, step] of [['qoMinus10', -10], ['qoMinus1', -1], ['qoPlus1', 1], ['qoPlus10', 10]])
  ui[id].addEventListener('click', () => setOffset(Number(ui.offset.value) + step));
ui.qoReset.addEventListener('click', () => setOffset(0));
ui.diagEnabled.addEventListener('change', () => { ui.diagRecord.disabled = !ui.diagEnabled.checked; ui.diagMaxRec.disabled = !ui.diagEnabled.checked; });
// V0.6d-exp : mémorisation locale des réglages expérimentaux (rien n'est envoyé au serveur).
// V0.6e : aide à l'accord (en direct seulement).
ui.center.addEventListener('change', () => tuning.setTargets(ui.center.value, ui.shift.value));
ui.shift.addEventListener('change', () => tuning.setTargets(ui.center.value, ui.shift.value));
ui.tuningShow.addEventListener('change', () => {
  if (!ui.tuningShow.checked) { tuning.detach(); ui.tuningWrap.hidden = true; }
  else if (running && audioContext && sourceNode) { tuning.attach(audioContext, sourceNode); ui.tuningWrap.hidden = false; }
});
// V0.6e : liste des stations WEFAX audibles en Europe (réglages appliqués à la demande).
function applyStation(st) {
  if (running) { notice('Arrêter la réception avant d’appliquer les réglages d’une station.', 'error'); return; }
  const set = (el, v) => { if (el.type === 'checkbox') el.checked = v; else el.value = String(v); el.dispatchEvent(new Event('change')); };
  set(ui.ioc, st.ioc); set(ui.lpm, st.lpm); set(ui.shift, st.shift); set(ui.invert, st.invert);
  ui.center.value = '1900'; ui.center.dispatchEvent(new Event('change'));
  notice(`Réglages ${st.short} appliqués : IOC ${st.ioc}, ${st.lpm} lignes/min, ±${st.shift} Hz${st.invert ? ', noir et blanc inversés' : ''}.`, 'active');
}
function copyText(text) {
  try { navigator.clipboard?.writeText(text).catch(() => {}); } catch (_) {}
}
ui.stationsSettings.addEventListener('toggle', () => {
  if (ui.stationsSettings.open) renderStations(ui.stationList, {onApply: applyStation, onCopy: copyText});
});
const PERSIST_KEY = 'hftools-exp-reglages-v06f'; // V0.6f : nouvelle clé → les nouveaux réglages par défaut s'appliquent une fois
const PERSIST_IDS = ['autoMode', 'autoMaxMin', 'shift', 'sharpness', 'echoEq', 'tuningShow', 'autoOffset', 'autoDrift', 'autoRupt', 'diagEnabled', 'diagRecord', 'diagMaxRec'];
function saveSettings() {
  try {
    const v = {};
    for (const id of PERSIST_IDS) v[id] = ui[id].type === 'checkbox' ? ui[id].checked : ui[id].value;
    localStorage.setItem(PERSIST_KEY, JSON.stringify(v));
  } catch (_) { /* stockage indisponible : réglages non mémorisés */ }
}
function restoreSettings() {
  try {
    const v = JSON.parse(localStorage.getItem(PERSIST_KEY) || 'null');
    if (!v) return;
    for (const id of PERSIST_IDS) {
      if (!(id in v)) continue;
      if (ui[id].type === 'checkbox') ui[id].checked = !!v[id];
      else if ([...ui[id].options].some(o => o.value === v[id])) ui[id].value = v[id];
    }
    ui.diagRecord.disabled = !ui.diagEnabled.checked;
    ui.diagMaxRec.disabled = !ui.diagEnabled.checked;
  } catch (_) { /* valeur illisible : réglages par défaut */ }
}
restoreSettings();
for (const id of PERSIST_IDS) ui[id].addEventListener('change', saveSettings);
if (!window.isSecureContext) notice('Attention : HTTPS requis pour la capture audio (sauf localhost).', 'error');
else listInputs(false);
resetImage();

// Lecteur PCM WAV intégré : aucune dépendance JS supplémentaire à installer.
/* Lecture PCM WAV sans rééchantillonnage navigateur. Pas de dépendances externes. */
async function openPcmWav(file) {
  const headSize = Math.min(file.size, 65536);
  const head = await file.slice(0, headSize).arrayBuffer();
  const v = new DataView(head);
  const ascii = (o,n) => String.fromCharCode(...new Uint8Array(head,o,n));
  if (headSize < 44 || ascii(0,4)!=='RIFF' || ascii(8,4)!=='WAVE') {
    throw Error('Fichier non reconnu comme WAV RIFF.');
  }
  let fmt=null, data=null;
  let o=12;
  while(o+8<=headSize) {
    const id=ascii(o,4), length=v.getUint32(o+4,true), end=o+8+length;
    if (id==='fmt ' && length>=16 && end<=headSize) {
      const format=v.getUint16(o+8,true), channels=v.getUint16(o+10,true);
      const sampleRate=v.getUint32(o+12,true), blockAlign=v.getUint16(o+20,true), bits=v.getUint16(o+22,true);
      fmt={format,channels,sampleRate,blockAlign,bits};
    }
    if (id==='data') { data={offset:o+8,byteLength:Math.min(length,file.size-(o+8))}; break; }
    o=end+(length%2);
  }
  if (!fmt || !data) throw Error('En-tête WAV non pris en charge (blocs introuvables dans les 64 premiers Ko).');
  const {format,channels,sampleRate,blockAlign,bits}=fmt;
  if (![1,3].includes(format) || !([8,16,24,32].includes(bits)) ||
       (format===3 && bits!==32) || channels<1 || channels>2 ||
       sampleRate<8000 || sampleRate>384000 || blockAlign!==channels*bits/8) {
    throw Error(`Format PCM WAV non pris en charge : format=${format}, ${bits} bits, ${channels} canaux.`);
  }
  const frames=Math.floor(data.byteLength/blockAlign);
  return {sampleRate,channels,frames,
    async *blocks(selected='mix',framesPerBlock=32768){
      for(let start=0;start<frames;start+=framesPerBlock){
        const count=Math.min(framesPerBlock,frames-start);
        const ab=await file.slice(data.offset+start*blockAlign,data.offset+(start+count)*blockAlign).arrayBuffer();
        const d=new DataView(ab); const pcm=new Float32Array(count);
        function read(i,c){
          const off=(i*channels+c)*bits/8;
          if(format===3) return d.getFloat32(off,true);
          if(bits===8) return (d.getUint8(off)-128)/128;
          if(bits===16) return d.getInt16(off,true)/32768;
          if(bits===24){let n=d.getUint8(off)|(d.getUint8(off+1)<<8)|(d.getUint8(off+2)<<16);if(n & 0x800000)n-=0x1000000;return n/8388608;}
          return d.getInt32(off,true)/2147483648;
        }
        for(let i=0;i<count;i++){
          const l=read(i,0),r=channels===2?read(i,1):l;
          pcm[i]=selected==='right'?r:selected==='left'?l:(l+r)/2;
        }
        yield {pcm,progress:(start+count)/frames};
      }
    }
  };
}

// V0.6g : navigation entre applications HFtools (aucun changement du décodage).
// L'en-tête (app-shell.js) demande l'état puis l'arrêt propre avant de changer de page.
document.addEventListener('hftools:query', e => { e.detail.running = !!running; });
document.addEventListener('hftools:leave', e => { if (running || mediaStream || audioContext) e.detail.wait.push(stopInput()); });
// Départ par un autre moyen (bouton retour, lien) : libérer au moins le micro.
window.addEventListener('pagehide', () => { try { mediaStream?.getTracks().forEach(t => t.stop()); } catch (_) {} });

// ===================== V0.7a : mode automatique et galerie =====================
// Les lignes décodées ne sont pas modifiées ; le décodage est identique. Le mode automatique
// découpe la réception en cartes : début = signal APT de début (fin du signal) ou phasage confirmé ;
// fin = signal APT de fin, nouveau début, nouveau phasage (après 100 s de carte) ou durée maximale.
let autoState = 'off';            // 'off' | 'wait' | 'rx'
let autoWatcher = null, autoLineNo = 0, autoRowsBase = 0, autoReplay = false;
let autoTrigger = '', autoChartNo = 0, autoChartStart = null;
const AUTO_MIN_ROWS = 60;         // carte de moins de 30 s (120 LPM) : ignorée
function autoMaxRows() { return Math.min(MAX_LINES - 100, Math.round(Number(ui.autoMaxMin.value) * 60 / lineSeconds())); }
function autoBegin() {
  autoState = ui.autoMode.checked ? 'wait' : 'off';
  if (autoState === 'off') return;
  autoWatcher = new AptWatcher(lineSeconds());
  autoLineNo = 0; autoRowsBase = 0; autoChartNo = 0; autoTrigger = ''; autoChartStart = null;
}
function autoRestartFrom(k) {
  k = Math.max(0, Math.min(k, rows.length));
  const keep = rows.slice(k), base = autoRowsBase + k;
  resetImage();
  autoReplay = true;
  try { for (const r of keep) receiveLine(r); } finally { autoReplay = false; }
  autoRowsBase = base;
}
function autoStartChart(k, trigger) {
  autoTrigger = trigger;
  autoChartStart = new Date();
  autoChartNo++;
  autoState = 'rx';
  autoRestartFrom(k);
  notice(`Mode automatique : carte ${autoChartNo} en cours (début : ${trigger}).`, 'active');
}
function autoCapture(cut, endReason) {
  cut = Math.min(Math.max(0, cut), rows.length);
  if (cut < AUTO_MIN_ROWS) {
    notice(`Mode automatique : carte ${autoChartNo} trop courte (${cut} lignes), non enregistrée.`, 'idle');
    return;
  }
  needsCompleteRender = true;
  drawImage();
  const c = document.createElement('canvas');
  c.width = rows[0].length; c.height = cut;
  const g = c.getContext('2d');
  if (!g) return;
  g.drawImage(ui.image, 0, 0, c.width, cut, 0, 0, c.width, cut);
  const meta = pngMetadata();
  meta['Creation Time'] = (autoChartStart || new Date()).toISOString();
  meta.Comment = meta.Comment.replace(/^\d+ lignes/, `${cut} lignes`) + `; mode automatique : début ${autoTrigger}, fin ${endReason}`;
  const info = {n: autoChartNo, rows: cut, trigger: autoTrigger, end: endReason, start: autoChartStart || new Date(), ioc: ui.ioc.value, meta, thumb: thumbnail(c)};
  autoSave(c, info).catch(err => notice(`Galerie : enregistrement impossible (${err.message}).`, 'error'));
}
async function autoSave(canvas, info) {
  const raw = await new Promise(r => canvas.toBlob(r, 'image/png'));
  if (!raw) throw new Error('PNG indisponible');
  let blob = raw;
  try { blob = await pngWithText(raw, info.meta); } catch (_) { blob = raw; }
  const stamp = info.start.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const name = `WEFAX_${stamp}Z_${info.ioc}IOC.png`;
  await galleryAdd({name, created: info.start.toISOString(), rows: info.rows, trigger: info.trigger, end: info.end, meta: info.meta, thumb: info.thumb, blob});
  if (autoState !== 'rx') notice(`Mode automatique : carte ${info.n} enregistrée dans la galerie (${info.rows} lignes, fin : ${info.end}). Attente de la suivante.`, 'active');
  if (ui.autoSettings.open) renderGallery();
}
function autoToWait() {
  autoState = 'wait';
  resetImage();
  autoRowsBase = autoLineNo;
}
function autoOnLine(line) {
  const n = autoLineNo++;
  const ev = autoWatcher.push(line, n);
  const idx = v => v - autoRowsBase;
  if (autoState === 'wait') {
    if (ev && ev.type === 'start') autoStartChart(idx(ev.endRow), 'signal de début');
    else if (ev && ev.type === 'phasing') autoStartChart(idx(ev.firstRow), 'phasage');
    else if (rows.length > 60) autoRestartFrom(rows.length - 30);   // en attente : ne garder que les 30 dernières lignes
    return;
  }
  // carte en cours
  if (ev && ev.type === 'stop') { autoCapture(idx(ev.startRow), 'signal de fin'); autoToWait(); return; }
  if (ev && ev.type === 'start') { autoCapture(idx(ev.firstRow), 'nouveau signal de début'); autoStartChart(idx(ev.endRow), 'signal de début'); return; }
  if (ev && ev.type === 'phasing' && idx(ev.firstRow) > 200) { autoCapture(idx(ev.firstRow), 'nouveau phasage'); autoStartChart(idx(ev.firstRow), 'phasage'); return; }
  if (rows.length >= autoMaxRows()) { autoCapture(rows.length, 'durée maximale'); autoToWait(); }
}
function autoOnStop() {
  if (autoState === 'rx' && rows.length) autoCapture(rows.length, 'arrêt de la réception');
  autoState = 'off';
}
// ---- Galerie (réglages) ----
function fmtDate(iso) {
  const d = new Date(iso);
  const loc = d.toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  return `${loc} (${String(d.getUTCHours()).padStart(2, '0')}h${String(d.getUTCMinutes()).padStart(2, '0')} UTC)`;
}
async function renderGallery() {
  let list = [];
  try { list = await galleryList(); } catch (err) { ui.galleryCount.textContent = 'indisponible'; return; }
  const mo = list.reduce((a, e) => a + (e.size || 0), 0) / 1e6;
  ui.galleryCount.textContent = list.length ? `${list.length} carte(s) · ${mo.toFixed(1).replace('.', ',')} Mo` : 'vide';
  ui.galleryList.textContent = '';
  if (!list.length) { const p = document.createElement('p'); p.className = 'gallery-empty'; p.textContent = 'Aucune carte pour le moment.'; ui.galleryList.append(p); }
  for (const e of list) {
    const item = document.createElement('div'); item.className = 'gallery-item';
    const img = document.createElement('img'); img.src = e.thumb; img.alt = e.name;
    const t = document.createElement('div'); t.className = 'gi-text';
    const b = document.createElement('strong'); b.textContent = fmtDate(e.created);
    t.append(b, document.createElement('br'), `${e.rows} lignes · début : ${e.trigger} · fin : ${e.end}`);
    const btns = document.createElement('div'); btns.className = 'gi-btns';
    const dl = document.createElement('button'); dl.type = 'button'; dl.className = 'btn-alt'; dl.textContent = 'PNG';
    dl.addEventListener('click', async () => { const full = await galleryGet(e.id); if (full?.blob) downloadBlob(full.blob, full.name); });
    const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'btn-alt'; rm.textContent = '✕'; rm.setAttribute('aria-label', 'Supprimer cette carte');
    rm.addEventListener('click', async () => { await galleryRemove(e.id); renderGallery(); });
    btns.append(dl, rm);
    item.append(img, t, btns);
    ui.galleryList.append(item);
  }
}
ui.autoSettings.addEventListener('toggle', () => { if (ui.autoSettings.open) renderGallery(); });
ui.galleryExportAll.addEventListener('click', async () => {
  const list = await galleryList();
  if (!list.length) { notice('Galerie vide.', 'idle'); return; }
  const files = [];
  for (const e of list.slice().reverse()) { const full = await galleryGet(e.id); if (full?.blob) files.push({name: full.name, blob: full.blob, date: new Date(full.created)}); }
  const zip = await makeZip(files);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  downloadBlob(zip, `WEFAX_galerie_${stamp}Z.zip`);
  notice(`Export de ${files.length} carte(s) en ZIP.`, 'idle');
});
ui.galleryClear.addEventListener('click', async () => {
  if (!window.confirm('Supprimer toutes les cartes de la galerie ?')) return;
  await galleryClear(); renderGallery();
});
ui.autoMode.addEventListener('change', () => {
  if (running) notice(ui.autoMode.checked ? 'Le mode automatique prendra effet à la prochaine réception.' : 'Le mode automatique reste actif jusqu’à l’arrêt de cette réception.', 'idle');
});


// ============================================================================
// EXPÉRIMENTATION ISOLÉE /sdr/wefax-lab-complet/ : audio PCM depuis Radio SDR.
// Aucune modification de WefaxDecoder, receiveLine, SafeSync, APT, galerie,
// microphone, fichier WAV ou mode automatique.
// ============================================================================
const f5pgpSdrMode = new URLSearchParams(location.search).get('source') === 'f5pgp';
const f5pgpStartBtn = document.getElementById('sdrStart');
let f5pgpSdrActive = false;
let f5pgpSdrDecoder = null, f5pgpSdrEq = null, f5pgpSdrProbe = null;
let f5pgpSdrRate = 0, f5pgpSdrSamples = 0, f5pgpSdrPackets = 0;
let f5pgpSdrPending = [], f5pgpSdrPendingSamples = 0, f5pgpSdrPickTimer = null;
let f5pgpSdrLastAt = 0, f5pgpSdrLastHDAt = 0;
let f5pgpSdrConnected = false;
// Analyseur audio parallèle : conserve le module wefax-tuning.js V0.7a original.
// Aucun signal n'est reproduit à haut volume ni injecté dans la réception HFtools.
let f5pgpSdrTuneContext = null, f5pgpSdrTuneBus = null, f5pgpSdrTuneSink = null;
let f5pgpSdrTuneNext = 0;
function f5pgpSdrTuneStart() {
  if (!f5pgpSdrMode || !f5pgpSdrActive || !ui.tuningShow.checked || f5pgpSdrTuneContext) return;
  ui.tuningWrap.hidden = false;
  ui.tuningOut.textContent = 'Accord : attente du signal audio SDR';
  tuning.setTargets(ui.center.value, ui.shift.value);
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw Error('Web Audio non disponible');
    const ctx = new AudioCtx();
    f5pgpSdrTuneContext = ctx;
    const bus = ctx.createGain();
    f5pgpSdrTuneBus = bus;
    const silent = ctx.createGain(); silent.gain.value = 0;
    f5pgpSdrTuneSink = silent;
    silent.connect(ctx.destination);
    tuning.attach(ctx,bus); // même aide à l'accord, mêmes calculs 1500/2300 Hz
    tuning.analyser.connect(silent); // force le traitement sans sortie sonore
    void ctx.resume().catch(()=>{ui.tuningOut.textContent='Aide au calage : Web Audio suspendu';});
  } catch (error) {
    f5pgpSdrTuneStop();
    ui.tuningWrap.hidden = false;
    ui.tuningOut.textContent = 'Aide au calage indisponible : '+error.message;
  }
}
function f5pgpSdrTuneFeed(pcm, rate) {
  const ctx=f5pgpSdrTuneContext,bus=f5pgpSdrTuneBus;
  if (!ctx||!bus||ctx.state!=='running'||!pcm.length) return;
  try {
    const now=ctx.currentTime;
    // Le calage est une visualisation : jamais accumuler des blocs lors d'un retard réseau.
    if (f5pgpSdrTuneNext>now+0.25) return;
    if (f5pgpSdrTuneNext<now) f5pgpSdrTuneNext=now+0.025;
    const buffer=ctx.createBuffer(1,pcm.length,rate);buffer.copyToChannel(pcm,0);
    const node=ctx.createBufferSource();node.buffer=buffer;node.connect(bus);
    node.onended=()=>node.disconnect();
    node.start(f5pgpSdrTuneNext);
    f5pgpSdrTuneNext+=buffer.duration;
  }catch(error){ui.tuningOut.textContent='Aide au calage : '+error.message;}
}
function f5pgpSdrTuneStop() {
  tuning.detach();
  const ctx=f5pgpSdrTuneContext;
  f5pgpSdrTuneContext=null;f5pgpSdrTuneBus=null;f5pgpSdrTuneSink=null;f5pgpSdrTuneNext=0;
  if(ctx) void ctx.close().catch(()=>{});
  ui.tuningWrap.hidden=true;
}
function f5pgpWefaxSdrStopInternal() {
  f5pgpSdrTuneStop();
  if (f5pgpStartBtn) {
    f5pgpStartBtn.disabled = false;
    f5pgpStartBtn.textContent = '▶ Décoder le SDR';
  }
  f5pgpSdrActive = false;
  f5pgpSdrDecoder = null;
  f5pgpSdrEq = null;
  f5pgpSdrProbe = null;
  f5pgpSdrRate = 0;
  f5pgpSdrPending = [];
  f5pgpSdrPendingSamples = 0;
  if (f5pgpSdrPickTimer !== null) clearTimeout(f5pgpSdrPickTimer);
  f5pgpSdrPickTimer = null;
}
function f5pgpSdrBegin() {
  if (running) return;
  try {
    const options = validateConfig();
    resetImage();
    autoBegin();
    diag.reset({enabled: ui.diagEnabled.checked, record: ui.diagRecord.checked,
      maxRecordSeconds: Number(ui.diagMaxRec.value) * 60, path: 'SDR · PCM numérique'});
    currentLinePpm = options.linePpm;
    currentSampleRate = null;
    f5pgpSdrPackets = 0;
    f5pgpSdrSamples = 0;
    f5pgpSdrLastAt = Date.now();
    f5pgpSdrLastHDAt = 0;
    f5pgpSdrActive = true;
    f5pgpSdrDecoder = null;
    f5pgpSdrRate = 0;
    setRunning(true);
    f5pgpStartBtn.disabled = true;
    f5pgpStartBtn.textContent = '⏳ Attente PCM';
    ui.imageMeta.textContent = 'WEFAX SDR · attente d’échantillons audio';
    f5pgpSdrTuneStart();
    screenAwake.start();
    startedAt = new Date();
    recordedSource = 'F5PGP Radio SDR (PCM direct)';
    state('SDR : attente de PCM');
    notice(f5pgpSdrConnected
      ? 'Décodage SDR démarré · en attente du flux PCM. Vérifier que le son Radio SDR est activé.'
      : 'Décodage démarré, mais Radio SDR est déconnecté. Rétablir la connexion puis activer le son.',
      f5pgpSdrConnected ? 'active' : 'error');
  } catch (e) {
    f5pgpWefaxSdrStopInternal();
    notice('Démarrage SDR impossible : ' + e.message, 'error');
  }
}
function f5pgpSdrSelectRate() {
  if (!f5pgpSdrActive || f5pgpSdrRate) return;
  if (f5pgpSdrPickTimer !== null) clearTimeout(f5pgpSdrPickTimer);
  f5pgpSdrPickTimer = null;
  // Choix stable AVANT la première ligne : jamais de mélange 12 kHz / 48 kHz.
  const rate = f5pgpSdrPending.some(b => b.rate === 48000) ? 48000 : 12000;
  const options = validateConfig();
  f5pgpSdrRate = rate;
  currentSampleRate = rate;
  f5pgpSdrDecoder = new WefaxDecoder({...options,sampleRate:rate},receiveLine,updateStats);
  f5pgpSdrEq = options.echoEq ? new CmaEqualizer({sampleRate:rate,center:options.center}) : null;
  f5pgpSdrProbe = diag.enabled ? new InputProbe({sampleRate:rate,record:diag.record,
    maxRecordSeconds:diag.maxRecordSeconds,mode:'SDR direct'}) : null;
  state(`WEFAX SDR · ${rate.toLocaleString('fr-FR')} Hz`);
  f5pgpStartBtn.textContent='● PCM reçu';
  ui.imageMeta.textContent='WEFAX SDR · signal PCM '+rate.toLocaleString('fr-FR')+' Hz';
  notice(`PCM du SDR ${rate.toLocaleString('fr-FR')} Hz → moteur HFtools WEFAX · réception en cours.`, 'active');
  const all = f5pgpSdrPending;
  f5pgpSdrPending=[]; f5pgpSdrPendingSamples=0;
  for (const entry of all) if (f5pgpSdrActive && entry.rate===rate) f5pgpSdrProcess(entry.pcm);
}
function f5pgpSdrProcess(pcm) {
  if (!f5pgpSdrActive || !f5pgpSdrDecoder || !pcm.length) return;
  f5pgpSdrSamples += pcm.length;
  f5pgpSdrTuneFeed(pcm,f5pgpSdrRate);
  if (f5pgpSdrProbe) for(const c of f5pgpSdrProbe.observe(pcm,{})) diag.onPcm(c);
  try {
    if (!f5pgpSdrDecoder.processBlock(f5pgpSdrEq ? f5pgpSdrEq.process(pcm) : pcm)) {
      void stopInput(); notice('Limite de lignes WEFAX atteinte : réception arrêtée.');
    }
  } catch (error) {
    void stopInput(); notice('Décodage WEFAX SDR interrompu : '+error.message,'error');
  }
}
function f5pgpSdrReceivePcm(data) {
  if (!f5pgpSdrActive || !data || !(data.pcm instanceof ArrayBuffer)) return;
  const rate = Number(data.sampleRate);
  if (![12000,48000].includes(rate) || data.pcm.byteLength<4 ||
      data.pcm.byteLength>524288*4 || (data.pcm.byteLength%4)) return;
  const pcm = new Float32Array(data.pcm);
  f5pgpSdrPackets++;
  f5pgpSdrLastAt = Date.now();
  if (rate === 48000) f5pgpSdrLastHDAt = f5pgpSdrLastAt;
  if (!f5pgpSdrRate) {
    f5pgpSdrPending.push({pcm,rate});
    f5pgpSdrPendingSamples+=pcm.length;
    if (f5pgpSdrPending.length===1)
      f5pgpSdrPickTimer = setTimeout(f5pgpSdrSelectRate, 600);
    if (f5pgpSdrPendingSamples>150000) f5pgpSdrSelectRate();
    return;
  }
  if (rate !== f5pgpSdrRate) return; // ne pas mélanger deux horloges
  f5pgpSdrProcess(pcm);
}
if (f5pgpSdrMode) {
  document.body.dataset.f5pgpSdrLab='1';
  // Cette copie écoute le PCM numérique ; aucune instruction microphone ici.
  const meterLabel=document.querySelector('.meter-wrap span');
  if(meterLabel)meterLabel.textContent='Audio SDR';
  const emptyTip=document.querySelector('#empty span:last-child');
  if(emptyTip)emptyTip.textContent='Activer le son de Radio SDR, puis toucher « Décoder le SDR » pour recevoir la carte sans microphone.';
  f5pgpStartBtn.hidden=false;
  ui.start.disabled=true;
  f5pgpStartBtn.addEventListener('click',f5pgpSdrBegin);
  ui.tuningShow.addEventListener('change',()=>{
    if (!f5pgpSdrActive) return;
    if (ui.tuningShow.checked) f5pgpSdrTuneStart();
    else f5pgpSdrTuneStop();
  });
  // Synchroniser l'état du bouton avec le fonctionnement standard du décodeur.
  ui.stop.addEventListener('click',()=>{f5pgpStartBtn.disabled=false;});
  window.addEventListener('message', event => {
    if(event.source!==window.parent || event.origin!==location.origin || !event.data) return;
    const data=event.data;
    if (data.type === 'F5PGP_HFTOOLS_STATUS_V1') {
      f5pgpSdrConnected=!!data.connected;
      if(!running) state(f5pgpSdrConnected?'SDR connecté · prêt':'SDR déconnecté');
    }
    if (data.type === 'F5PGP_HFTOOLS_WEFAX_CONFIG_V1' && !f5pgpSdrActive && !running) {
      // Appliquer les paramètres de calage SDR seulement avant la réception.
      const shift=Number(data.deviation),center=Number(data.centerHz);
      if ([150,400,425].includes(shift) && [1900].includes(center)) {
        ui.shift.value=String(shift);
        ui.center.value=String(center);
        if(Number(data.ioc)===576)ui.ioc.value='576';
        if(Number(data.lpm)===120)ui.lpm.value='120';
        ui.invert.checked=!!data.invert;
        ui.shift.dispatchEvent(new Event('change'));
        ui.center.dispatchEvent(new Event('change'));
        notice('Paramètres Radio SDR : déviation ±'+shift+' Hz · centrale '+center+' Hz.','active');
      }
    }
    if (data.type === 'F5PGP_HFTOOLS_PCM_V1') f5pgpSdrReceivePcm(data);
    if (data.type === 'F5PGP_HFTOOLS_CLOSE_V1' && f5pgpSdrActive) void stopInput();
  });
  window.parent.postMessage({type:'F5PGP_HFTOOLS_READY_V1'},location.origin);
  window.setInterval(()=>{
    if(!f5pgpSdrActive) return;
    if(Date.now()-f5pgpSdrLastAt>4000) {
      state('SDR : PCM interrompu');
      notice('Aucun nouvel échantillon PCM depuis 4 s. Vérifier la connexion, la sortie audio et la veille. Ne pas considérer la carte comme continue.','error');
    }
  },2000);
  // API de banc d'essai : lecture de métriques, aucune commande RF, aucune fuite audio.
  window.F5PGP_SDR_LAB_STATUS=()=>({active:f5pgpSdrActive,sourceRate:f5pgpSdrRate,
    packets:f5pgpSdrPackets,samples:f5pgpSdrSamples,lines:rows.length});
}
