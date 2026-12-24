import {MODES,FmStream,FrequencySignal,detectVIS,visDiagnostic,SstvRaster,parseWav} from './sstv-core.js?v=sstv-v02c';
import {CmaEqualizer} from './sstv-cma.js?v=sstv-v02c';
// V0.2c — égaliseur d'échos facultatif (repris du WEFAX) : l'image est dessinée depuis l'audio égalisé, l'en-tête VIS
// est toujours cherché sur l'audio brut (l'égaliseur met quelques secondes à converger).
let eq=null,fmEq=null,eqSignal=null;
function eqSetup(rate){eq=$('echoEq')?.checked?new CmaEqualizer({sampleRate:rate,center:1700}):null;fmEq=eq?new FmStream(rate):null;eqSignal=fmEq?new FrequencySignal(fmEq):null;}
/* V0.2c : égaliseur d'échos facultatif (repris du WEFAX) ; Robot 36, synchro de la 2e ligne de chaque paire suivie séparément (moteur).
   V0.2b : mode Robot 36 (moteur).
   V0.2a : mode PD50 (moteur).
   V0.2 : modes Scottie DX, Wraase SC2-180 et SC2-120 ; suivi de pente (moteur) ; en direct, un nouvel en-tête VIS
   pendant une image relance le décodage sur la nouvelle image.
   V0.1f : suivi de synchro lissé (moteur).
   V0.1e : couleurs PD90 dans l'ordre normalisé (moteur).
   V0.1d : journal de diagnostic + export de l'audio reçu (2 min) ; recherche VIS incrémentale en réception directe
   (le moteur V0.1d, plus robuste au bruit, est aussi plus coûteux : on ne relit plus tout l'historique à chaque passe). */
const SSTV_VERSION='V0.2c';
const diagLog=[];
function diag(msg){const d=new Date(),ts=d.toTimeString().slice(0,8)+'.'+String(d.getMilliseconds()).padStart(3,'0');diagLog.push(ts+' '+msg);if(diagLog.length>600)diagLog.splice(0,diagLog.length-600);}
diag(`HFtools SSTV ${SSTV_VERSION} chargé · ${navigator.userAgent}`);
// Enregistrement circulaire de l'audio reçu (120 s, 16 bits, à la fréquence du moteur audio) : ce que le décodeur voit.
let recRing=null,recRate=0,recPos=0,recFull=false,visFrom=0,nextDiagAt=10,liveStartedAt=0;
function recReset(rate){recRate=rate;recRing=new Int16Array(Math.round(rate*120));recPos=0;recFull=false;}
function recPush(x){if(!recRing)return;for(let i=0;i<x.length;i++){const v=Math.max(-1,Math.min(1,x[i]));recRing[recPos++]=v<0?v*32768:v*32767;if(recPos===recRing.length){recPos=0;recFull=true;}}}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function stamp(){const d=new Date(),z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}-${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;}
const $=id=>document.getElementById(id);
const ui={file:$('file'),mode:$('mode'),begin:$('begin'),offset:$('offset'),ppm:$('ppm'),msg:$('status'),meta:$('meta'),canvas:$('image'),progress:$('progress'),btnDecode:$('btnDecode'),btnMic:$('btnMic'),btnStop:$('btnStop'),btnPng:$('btnPng'),info:$('info'),wake:$('wake')};
for(const [key,m] of Object.entries(MODES))ui.mode.add(new Option(`${m.name} · VIS ${m.vis}`,key));
let fm=null,freqSignal=null,raster=null,head=null,source=null,ctx=null,stream=null,processor=null,recLive=false,token=0,lastDraw=0,wake=null,manual=false;
const g=ui.canvas.getContext('2d',{willReadFrequently:false});
// Monitoring is independent from VIS decoding: a missing VIS must not freeze the audio meter.
const meterFill=$('meterFill'), levelText=$('level');
let audioBlocks=0, lastBlockAt=0, lastDbfs=-Infinity, meterUpdateAt=0, audioMonitor=null;
function resetAudioMeter(){
  audioBlocks=0;lastBlockAt=0;lastDbfs=-Infinity;meterUpdateAt=0;
  if(meterFill)meterFill.style.width='0%';
  if(levelText)levelText.textContent='—';
}
function updateAudioMeter(samples){
  if(!samples?.length)return;
  audioBlocks++;lastBlockAt=performance.now();
  const now=lastBlockAt;
  if(now-meterUpdateAt<230 && audioBlocks>1)return;
  meterUpdateAt=now;
  let power=0,peak=0;
  for(let i=0;i<samples.length;i++){
    const s=samples[i]; power+=s*s;peak=Math.max(peak,Math.abs(s));
  }
  const rms=Math.sqrt(power/samples.length);
  lastDbfs=rms>0?20*Math.log10(rms):-Infinity;
  const pct=Math.max(0,Math.min(100,(lastDbfs+65)*100/60));
  if(meterFill)meterFill.style.width=pct.toFixed(1)+'%';
  if(levelText)levelText.textContent=Number.isFinite(lastDbfs)?`${Math.round(lastDbfs)} dB`:'−∞ dB';
}
function checkMicrophoneAudio(){
  if(!recLive)return;
  if(ctx?.state!=='running'){
    status(`Audio ${ctx?.state||'inconnu'} : appuyer sur « Activer audio » pour reprendre.`);
    return;
  }
  if(audioBlocks===0 || performance.now()-lastBlockAt>2400){
    status('Microphone autorisé, mais aucun bloc audio reçu : vérifier le moteur audio du navigateur.');
    return;
  }
  if(fm?.seconds>4 && lastDbfs < -64){
    status('Signal audio quasi nul : vérifier le microphone sélectionné et le volume de la source.');
  }
}

function status(s){ui.msg.textContent=s;const isError=/Erreur|indisponible|invalide/i.test(s);$('dot')?.classList.toggle('error',isError);$('dot')?.classList.toggle('active',recLive);$('state').textContent=recLive?'Écoute':'Prêt';}
function redraw(){
 if(!raster)return;
 const {w,h}=raster.mode;
 if(ui.canvas.width!==w||ui.canvas.height!==h){ui.canvas.width=w;ui.canvas.height=h;}
 g.putImageData(new ImageData(raster.data,w,h),0,0);
 ui.btnPng.disabled=false;ui.canvas.style.display='block';const empty=$('empty');if(empty)empty.hidden=true;
 ui.meta.textContent=`${raster.mode.name} · ${w} × ${h} · ${raster.lines}/${h} lignes`; $('lines').textContent=String(raster.lines); $('modeStat').textContent=raster.mode.name; $('syncState').textContent=raster.syncCorrections.filter(v=>v!==0).length+' corrections';
}
function imageOptions(){return {shiftMs:Number($('shift').value||0),clockPpm:Number(ui.ppm.value||0)};}
function startRaster(sig){
 const imgSig=eqSignal||sig;
 let mode=ui.mode.value;
 if(!(recLive&&head))head=detectVIS(sig);   // V0.1d : en direct, l'en-tête vient d'être trouvé par la recherche incrémentale
 if(mode==='auto'){
   if(!head||!head.mode){status('Aucun VIS valide reconnu. Choisir le mode et le départ manuel.');return false;}
   mode=head.mode;
 }
 const start=head?.mode===mode?head.imageStart:Number(ui.begin.value);
 if(!Number.isFinite(start)||start<0){status('Début image manuel invalide.');return false;}
 const off=head?.mode===mode?head.offset:Number(ui.offset.value||0);
 raster=new SstvRaster(imgSig,mode,start,off,imageOptions());
 raster.final=!recLive;   // V0.2c : fichier complet (choix de parité Robot 36 sur les lignes disponibles)
 ui.info.textContent=head?`VIS ${head.vis} · parité OK · décalage tonal estimé ${head.offset.toFixed(1)} Hz · début image ${head.imageStart.toFixed(3)} s`:'Aucune reconnaissance VIS : début/accord manuels';
 ui.canvas.width=raster.mode.w;ui.canvas.height=raster.mode.h;
 return true;
}
function renderNext(sig){
 if(!raster){
   if(!startRaster(sig))return false;
 }
 raster.sig=eqSignal||sig;
 const n=raster.renderAvailable(300);
 if(n)redraw();
 if(raster.completed) status(`Réception terminée : ${raster.mode.name} · ${raster.lines} lignes.`);
 else status(`Décodage : ${raster.mode.name} · ${raster.lines}/${raster.mode.h} lignes.`);
 return true;
}
async function decodeFile(){
 const file=ui.file.files?.[0];if(!file){status('Choisir un WAV PCM.');return;}
 await stopMic();const current=++token;
 raster=null;head=null;ui.btnPng.disabled=true;ui.canvas.style.display='none';$('empty').hidden=false;ui.btnDecode.disabled=true;
 status('Lecture du WAV…');ui.progress.value=0;
 try{
  const wav=parseWav(await file.arrayBuffer());
  fm=new FmStream(wav.sampleRate);eqSetup(wav.sampleRate);
  ui.info.textContent=`WAV : ${wav.seconds.toFixed(1)} s, ${wav.sampleRate} Hz`;
  for await(const b of wav.blocks()){
   if(token!==current)return;
   fm.push(b.pcm);if(eq)fmEq.push(eq.process(b.pcm));ui.progress.value=b.percent;
   if(b.percent%5===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  const sig=freqSignal=new FrequencySignal(fm);if(eqSignal)eqSignal.updateFrom(fmEq);
  status('Recherche de l’en-tête VIS…');await new Promise(resolve=>setTimeout(resolve,0));
  if(!startRaster(sig))return;
  while(!raster.completed){
   const n=raster.renderAvailable(20);
   redraw();
   if(!n)break;
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  status(raster.completed?`Image terminée · ${raster.mode.name}.`:`Image partielle · ${raster.lines} lignes.`);
 }catch(e){status(`Erreur : ${e.message}`);console.error(e);}
 finally{ui.btnDecode.disabled=false;}
}
async function acquireWake(){
 try{wake=await navigator.wakeLock?.request('screen');ui.wake.textContent=wake?'Écran maintenu actif':'Anti-veille non disponible';}
 catch(e){ui.wake.textContent='Anti-veille refusé';}
}
async function releaseWake(){if(wake){try{await wake.release();}catch{}wake=null;}ui.wake.textContent='';}
// Capture audio : même ordre d'activation et même reprise manuelle que WEFAX V0.7a.
// Le contexte doit être créé et resume() appelé pendant le clic, avant tout await.
const resumeAudioButton=$('resumeAudio');
function showResumeAudio(show){
 if(resumeAudioButton)resumeAudioButton.hidden=!show;
}
function audioActivationState(context){
 if(context!==ctx||!recLive)return;
 const active=context.state==='running';
 showResumeAudio(!active);
 if(!active)status('Moteur audio '+context.state+' : appuyer sur « Activer audio ».');
 else if(audioBlocks===0)status('Moteur audio actif : attente du signal SSTV…');
}
function tryResumeAudio(){
 const context=ctx;
 if(!context||!recLive)return;
 try{
  const pending=context.resume();
  pending?.catch(e=>{if(context===ctx)status('Activation audio impossible : '+e.message);});
 }catch(e){status('Activation audio impossible : '+e.message);}
 setTimeout(()=>audioActivationState(context),500);
}
resumeAudioButton?.addEventListener('click',tryResumeAudio);

async function stopMic(){
 if(recLive)diag(`Arrêt : ${fm?fm.seconds.toFixed(1):0} s reçues, ${audioBlocks} blocs${raster?`, ${raster.mode.name} ${raster.lines}/${raster.mode.h} lignes`:', aucun VIS reconnu'}${eq?` · égaliseur ${JSON.stringify(eq.status())}`:''}`);
 recLive=false;
 if(audioMonitor){clearInterval(audioMonitor);audioMonitor=null;}
 showResumeAudio(false);
 if(processor){
  if(processor.port)processor.port.onmessage=null;
  processor.onaudioprocess=null;
  processor.onprocessorerror=null;
  try{processor.disconnect();}catch{}processor=null;
 }
 if(source){try{source.disconnect();}catch{}source=null;}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
 const oldContext=ctx;ctx=null;
 if(oldContext){oldContext.onstatechange=null;try{await oldContext.close();}catch{}}
 await releaseWake();ui.btnMic.disabled=false;ui.btnStop.disabled=true;
}

function processLivePcm(samples){
 if(!recLive||!samples?.length)return;
 updateAudioMeter(samples);
 recPush(samples);
 fm.push(samples);
 if(eq)fmEq.push(eq.process(samples));
 if(fm.seconds>=nextDiagAt){
   nextDiagAt+=10;
   let line=`Audio ${Math.round(fm.seconds)} s : niveau ${Number.isFinite(lastDbfs)?Math.round(lastDbfs):'-∞'} dB, ${audioBlocks} blocs, contexte ${ctx?.state}, ${raster?`${raster.mode.name} ${raster.lines}/${raster.mode.h} lignes`:'VIS non reconnu'}`;
   if(!raster){
     freqSignal.updateFrom(fm);
     const d=visDiagnostic(freqSignal,Math.max(0,freqSignal.total-10.915));
     if(d)line+=` · meilleur signal d'appel à ${d.t.toFixed(2)} s : appel ${d.leader.join('/')} Hz, coupure ${d.coupure}, départ ${d.depart}, bits ${d.bits.join(' ')}, arrêt ${d.arret}`;
   }
   diag(line);
 }
 const now=performance.now();
 if(now-lastDraw<280)return;
 lastDraw=now;
 freqSignal.updateFrom(fm);
 if(eqSignal)eqSignal.updateFrom(fmEq);
 const sig=freqSignal;
 if(!raster){
  const mode=ui.mode.value;
  // V0.1d : recherche incrémentale (chevauchement de 0,5 s) au lieu de relire tout l'historique à chaque passe.
  head=detectVIS(sig,visFrom);
  if(!head)visFrom=Math.max(0,sig.total-0.915-0.5);
  else diag(`VIS ${head.vis} (${head.mode||'mode non pris en charge'}) reconnu à ${head.leaderStart.toFixed(2)} s, décalage ${head.offset.toFixed(1)} Hz, image à ${head.imageStart.toFixed(3)} s`);
  if(!head && mode==='auto'){
   status(lastDbfs < -64 && fm.seconds>3
     ? `Microphone actif, signal quasi nul · ${fm.seconds.toFixed(1)} s`
     : `Écoute… recherche VIS · ${fm.seconds.toFixed(1)} s`);return;
  }
  if(!head && mode!=='auto' && fm.seconds<1.5){status('Écoute… attente de données.');return;}
  if(!startRaster(sig))return;
  visFrom=head?head.imageStart:sig.total;
 }else if(ui.mode.value==='auto'){
  // V0.2 : un nouvel en-tête VIS pendant une image (émission interrompue puis autre image) relance le décodage sur
  // la nouvelle image au lieu de continuer à décoder la suite comme une image du mode précédent.
  const next=detectVIS(sig,visFrom);
  if(next&&head&&next.leaderStart>head.leaderStart+1){
    diag(`Nouvel en-tête VIS ${next.vis} (${next.mode}) à ${next.leaderStart.toFixed(2)} s : image ${raster.mode.name} interrompue à ${raster.lines}/${raster.mode.h} lignes`);
    head=next;raster=null;
    if(!startRaster(sig))return;
    visFrom=head.imageStart;
  }else if(!next)visFrom=Math.max(visFrom,sig.total-0.915-0.5);
 }
 raster.sig=eqSignal||sig;
 if(raster.renderAvailable(200)){redraw();status(`Réception en direct : ${raster.lines}/${raster.mode.h} lignes.`);}
 if(raster.completed){status('Image complète. Réception arrêtée.');void stopMic();}
}

async function startMic(){
 if(!navigator.mediaDevices?.getUserMedia){status('Micro indisponible. HTTPS ou localhost requis.');return;}
 if(recLive||ctx||stream)return;
 const AudioCtor=window.AudioContext||window.webkitAudioContext;
 if(!AudioCtor){status('Web Audio indisponible dans ce navigateur.');return;}
 resetAudioMeter();token++;head=null;raster=null;ui.canvas.style.display='none';$('empty').hidden=false;
 ui.btnMic.disabled=true;showResumeAudio(false);
 try{
  // IMPORTANT : aucune opération asynchrone avant AudioContext et resume().
  const context=ctx=new AudioCtor();
  const unlock=context.resume();
  unlock?.catch(e=>{if(context===ctx)console.warn('Reprise audio initiale',e);});
  const t0=performance.now();diag(`Recevoir : AudioContext ${context.sampleRate} Hz, état ${context.state}`);
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}};
  const preferred=$('inputDevice')?.value;
  if(preferred)audio.deviceId={exact:preferred};
  try{stream=await navigator.mediaDevices.getUserMedia({audio,video:false});}
  catch(err){
   if(!preferred||!['NotFoundError','OverconstrainedError'].includes(err.name))throw err;
   stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
   $('inputDevice').value='';
   deviceNotice('Source précédemment choisie indisponible : microphone par défaut utilisé.');
  }
  deviceNotice('Source utilisée : '+(stream.getAudioTracks()[0]?.label||'microphone du navigateur')+'.','success');
  {const tr=stream.getAudioTracks()[0];diag(`Micro autorisé en ${Math.round(performance.now()-t0)} ms : « ${tr?.label||'?'} », réglages ${JSON.stringify(tr?.getSettings?.()||{})}`);}
  fm=new FmStream(context.sampleRate);freqSignal=new FrequencySignal(fm);eqSetup(context.sampleRate);source=context.createMediaStreamSource(stream);
  recReset(context.sampleRate);visFrom=0;nextDiagAt=10;liveStartedAt=Date.now();
  // WEFAX : AudioWorklet prioritaire ; ScriptProcessor seulement en repli.
  let useLegacy=!context.audioWorklet||!window.AudioWorkletNode;
  if(!useLegacy){
   try{
    await context.audioWorklet.addModule('./sstv-worklet.js');
    processor=new AudioWorkletNode(context,'hftools-sstv-microphone');
    processor.port.onmessage=e=>processLivePcm(e.data);
    processor.onprocessorerror=()=>status('Traitement audio interrompu : arrêter et relancer la réception.');
   }catch(err){
    console.warn('SSTV AudioWorklet indisponible ; repli activé :',err);
    if(processor){try{processor.disconnect();}catch{}processor=null;}
    useLegacy=true;
   }
  }
  if(useLegacy){
   if(typeof context.createScriptProcessor!=='function')throw Error('Ni AudioWorklet ni capture audio de compatibilité disponibles.');
   processor=context.createScriptProcessor(2048,1,1);
   let buffer=new Float32Array(4096),fill=0;
   processor.onaudioprocess=e=>{
    e.outputBuffer.getChannelData(0).fill(0); // sortie silencieuse
    if(!recLive)return;
    const pcm=e.inputBuffer.getChannelData(0);
    for(let i=0;i<pcm.length;i++){
     buffer[fill++]=pcm[i];
     if(fill===buffer.length){processLivePcm(buffer);buffer=new Float32Array(4096);fill=0;}
    }
   };
  }
  // Comme dans WEFAX : raccordement direct à la sortie, silencieuse.
  // Ne pas insérer de GainNode à zéro pouvant empêcher le traitement.
  source.connect(processor);processor.connect(context.destination);
  recLive=true;ui.btnStop.disabled=false;ui.progress.value=0;
  diag(`Réception lancée en ${Math.round(performance.now()-t0)} ms (audio ${context.state}, ${useLegacy?'ScriptProcessor':'AudioWorklet'}, mode ${ui.mode.value}, égaliseur ${eq?'activé':'désactivé'})`);
  context.onstatechange=()=>{diag(`Audio : état ${context.state}`);audioActivationState(context);};
  showResumeAudio(context.state!=='running');
  status(context.state==='running'?'Écoute active : en attente du VIS SSTV…':'Microphone ouvert : appuyer sur « Activer audio ».');
  void acquireWake();
  audioMonitor=setInterval(checkMicrophoneAudio,1500);
  if(context.state!=='running')tryResumeAudio();
 }catch(e){diag('ERREUR démarrage : '+(e?.name||'')+' '+(e?.message||e));await stopMic();const msg=audioErrorMessage(e);status('Micro : '+msg);deviceNotice('Micro : '+msg,'error');console.error(e);}
}
ui.btnDecode.addEventListener('click',decodeFile);
// V0.1d — exports de diagnostic (réglages ▸ Diagnostic)
function exportDiag(){
 const lines=[`HFtools SSTV ${SSTV_VERSION} — diagnostic ${new Date().toISOString()}`,`Navigateur : ${navigator.userAgent}`,
  `État : ${recLive?'réception':'arrêté'} · audio ${ctx?.state||'—'} ${ctx?.sampleRate||''} Hz · mode ${ui.mode.value}`,
  `Signal : ${fm?fm.seconds.toFixed(1):0} s reçues · ${audioBlocks} blocs · niveau ${Number.isFinite(lastDbfs)?Math.round(lastDbfs):'—'} dB`,
  `Image : ${raster?`${raster.mode.name} ${raster.lines}/${raster.mode.h} lignes, VIS ${head?.vis??'—'} à ${head?head.leaderStart.toFixed(2):'—'} s`:'aucune'}`,'','--- Journal ---',...diagLog];
 saveBlob(new Blob([lines.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}),`HFtools_SSTV_diagnostic_${stamp()}.txt`);
 $('diagStatus').textContent='Diagnostic exporté.';
}
function exportWav(){
 if(!recRing||(!recFull&&recPos===0)){$('diagStatus').textContent='Aucun audio reçu : lancer « Recevoir » d’abord.';return;}
 const n=recFull?recRing.length:recPos,pcm=new Int16Array(n);
 if(recFull){pcm.set(recRing.subarray(recPos));pcm.set(recRing.subarray(0,recPos),recRing.length-recPos);}else pcm.set(recRing.subarray(0,n));
 const buf=new ArrayBuffer(44+2*n),v=new DataView(buf),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 w(0,'RIFF');v.setUint32(4,36+2*n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,recRate,true);v.setUint32(28,2*recRate,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,2*n,true);
 new Int16Array(buf,44).set(pcm);
 saveBlob(new Blob([buf],{type:'audio/wav'}),`HFtools_SSTV_audio_${stamp()}.wav`);
 $('diagStatus').textContent=`Audio exporté : ${(n/recRate).toFixed(0)} s à ${recRate} Hz.`;diag(`Export audio : ${(n/recRate).toFixed(1)} s`);
}
$('diagExport')?.addEventListener('click',exportDiag);
$('wavExport')?.addEventListener('click',exportWav);
ui.btnMic.addEventListener('click',startMic);
ui.btnStop.addEventListener('click',()=>{stopMic();status('Écoute arrêtée. Image conservée.');});
ui.btnPng.addEventListener('click',()=>{
 if(!raster)return;
 ui.canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`HFtools_SSTV_${raster.modeKey}_${Date.now()}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);},'image/png');
});
window.addEventListener('pagehide',()=>{diag('Page masquée (pagehide)');if(recLive)stopMic();});
document.addEventListener('visibilitychange',()=>{diag('Visibilité : '+document.visibilityState);if(recLive&&document.visibilityState==='visible'&&!wake)acquireWake();});
window.addEventListener('error',e=>diag('ERREUR JS : '+e.message));

// Liste et autorisation des sources audio — messages toujours visibles dans les réglages.
const deviceFeedback=$('deviceFeedback');
const refreshButton=$('refreshDevices');
function deviceNotice(message,kind='info'){
  if(!deviceFeedback)return;
  deviceFeedback.textContent=message;
  deviceFeedback.dataset.kind=kind;
}
function audioErrorMessage(err){
  if(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(err?.name))
    return 'Microphone refusé. Autoriser le micro pour suarez.fr dans les permissions de Firefox/Safari, et vérifier les autorisations micro de macOS ou Android.';
  if(['NotFoundError','OverconstrainedError','DevicesNotFoundError'].includes(err?.name))
    return 'Aucune entrée audio disponible. Vérifier le branchement du microphone ou de l’interface audio.';
  if(['NotReadableError','TrackStartError','AbortError'].includes(err?.name))
    return 'Entrée audio détectée, mais impossible à ouvrir. Fermer les autres applications qui utilisent ce périphérique.';
  return err?.message || 'Erreur inconnue lors de l’accès audio.';
}
async function listInputDevices(){
  if(!navigator.mediaDevices?.enumerateDevices)throw Error('Liste des entrées indisponible : utiliser HTTPS et un navigateur compatible.');
  const sel=$('inputDevice'),chosen=sel.value;
  const entries=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput');
  sel.replaceChildren(new Option('Périphérique par défaut',''));
  entries.filter(d=>d.deviceId).forEach((d,i)=>sel.add(new Option(d.label||`Entrée audio ${i+1}`,d.deviceId)));
  if([...sel.options].some(o=>o.value===chosen))sel.value=chosen;
  return entries.length;
}
refreshButton?.addEventListener('click',async()=>{
  let temporaryStream;
  refreshButton.disabled=true;
  deviceNotice('Demande d’autorisation du microphone au navigateur…');
  try{
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)
      throw Error('Accès microphone indisponible. Ouvrir cette page en HTTPS.');
    temporaryStream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    const n=await listInputDevices();
    deviceNotice(`Microphone autorisé. ${n} entrée(s) détectée(s). Choisir une source puis appuyer sur « Recevoir ».`, 'success');
  }catch(err){
    const text=audioErrorMessage(err);
    deviceNotice(text,'error');
    status('Autorisation microphone : '+text);
    console.error('SSTV microphone permission',err);
  }finally{
    temporaryStream?.getTracks().forEach(t=>t.stop());
    refreshButton.disabled=false;
  }
});
listInputDevices().catch(err=>deviceNotice('Autorisation nécessaire pour afficher les noms des entrées audio.'));


// F5PGP V0.4 — entrée PCM SDR laboratoire, réutilise FmStream + détecteur VIS existants.
const sstvSdrMode=new URLSearchParams(location.search).get('source')==='f5pgp';
if(sstvSdrMode){
  const btn=$('sdrStart');btn.hidden=false;ui.btnMic.hidden=true;
  const title=document.querySelector('.meter-wrap span');if(title)title.textContent='Audio SDR';
  let active=false,rate=0,pending=[],pick=null,last=0,packets=0;
  function resetSdr(){active=false;rate=0;pending=[];if(pick!==null)clearTimeout(pick);pick=null;btn.disabled=false;btn.textContent='▶ Décoder le SDR';}
  btn.addEventListener('click',()=>{
    if(active||recLive)return;
    active=true;rate=0;pending=[];packets=0;last=Date.now();
    btn.disabled=true;btn.textContent='⏳ Attente PCM';ui.btnStop.disabled=false;
    resetAudioMeter();token++;head=null;raster=null;
    ui.canvas.style.display='none';const empty=$('empty');if(empty)empty.hidden=false;
    status('SSTV : attente PCM SDR (sans microphone).');
  });
  function initRate(){
    if(!active||rate)return;
    if(pick!==null)clearTimeout(pick);pick=null;
    rate=pending.some(b=>b.rate===48000)?48000:12000;
    ctx={sampleRate:rate,state:'running',close:async()=>{}};
    fm=new FmStream(rate);freqSignal=new FrequencySignal(fm);eqSetup(rate);
    recReset(rate);visFrom=0;nextDiagAt=10;liveStartedAt=Date.now();recLive=true;
    btn.textContent='● PCM reçu';
    for(const b of pending)if(b.rate===rate)processLivePcm(b.pcm);
    pending=[];
    status('SSTV : PCM SDR '+rate+' Hz actif · recherche VIS.');
  }
  ui.btnStop.addEventListener('click',resetSdr);
  window.addEventListener('message',ev=>{
    if(ev.source!==parent||ev.origin!==location.origin||!ev.data)return;
    const data=ev.data;
    if(data.type==='F5PGP_HFTOOLS_CLOSE_V1'){resetSdr();void stopMic();return;}
    if(data.type!=='F5PGP_HFTOOLS_PCM_V1'||!active||!(data.pcm instanceof ArrayBuffer))return;
    const sr=Number(data.sampleRate);if(sr!==12000&&sr!==48000)return;
    last=Date.now();packets++;
    const pcm=new Float32Array(data.pcm);
    if(!rate){pending.push({pcm,rate:sr});if(pending.length===1)pick=setTimeout(initRate,600);if(pending.length>140)initRate();return;}
    if(sr===rate)processLivePcm(pcm);
  });
  parent.postMessage({type:'F5PGP_HFTOOLS_READY_V1'},location.origin);
  window.F5PGP_SDR_LAB_STATUS=()=>({active,rate,packets,seconds:fm?.seconds||0,lines:raster?.lines||0});
  setInterval(()=>{if(active&&Date.now()-last>4500)status('SSTV : aucun PCM SDR depuis 4 s · vérifier la connexion.');},2200);
}
