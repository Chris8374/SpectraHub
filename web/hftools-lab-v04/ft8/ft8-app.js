/* HFtools FT8 laboratoire V0.2d — local ft8ts engine, unified WEFAX UI.
 * V0.2d : créneau accepté malgré une coupure courte (≤ 1,5 s), suivi visible avant le premier décodage, audio joint au
 *         diagnostic même sans décodage, micro non rouvert par « Rechercher les entrées » pendant la réception.
 * V0.2c : calage WebSDR par synchronisation Costas (worker), mesures de diagnostic de la réception directe.
 * Does NOT register a service worker or alter any other HFtools module.
 */
'use strict';
const $=id=>document.getElementById(id);
const ui={};
for(const id of ['start','stop','save','settingsToggle','settingsClose','settingsDialog','modeToggle','modeClose','modeDialog','modeList','fullscreenToggle','loadEngine','demo','sample','file','device','permissions','decodeFile','freqLow','freqHigh','depth','diag','message','engineNote','testFeedback','fileInfo','slotLabel','slotProgress','slotState','state','dot','engineState','count','messages','noMessages','meterFill','level','spectrum','wakeIndicator'])ui[id]=$(id);
let worker=null,workerNext=0,workerPending=new Map(),loadPromise=null,engineReady=false;
let live=null,freeze=false,processed=[],log=[],wake=null,wakeActive=false,lockIndex=0;
let lastCompletedSlot=null,websdrDelay=null,failedCalibratedSlots=0;
// Diagnostic de la réception directe (V0.2c) : continuité, niveau, écrêtage, horloge audio, dernière paire décodée.
let rx=null,lastPairAudio=null,lastPairInfo='',lastSlotRaw=null,decodedOnce=false;
function newRxStats(){return{t0:Date.now(),blocks:0,gaps:0,gapsTotal:0,gapSamples:0,nextFrame:null,clip:0,n:0,sum2:0,peak:0,lagMin:Infinity,lagFirst:null,discarded:0,dropped:0};}
const slots=new Map(),queue=[];let pumping=false,busy=false;
const nowUTC=()=>new Date().toISOString(), hhmmss=ms=>new Date(ms).toISOString().slice(11,19);
function status(text,bad=false){ui.message.textContent=text;ui.dot.classList.toggle('error',bad);ui.dot.classList.toggle('active',!!live&&!bad);log.push(`${nowUTC()} ${bad?'ERROR':'INFO'} ${text}`);if(log.length>300)log.shift();}
function state(v){ui.state.textContent=v;}
function reportTest(text,bad=false){ui.testFeedback.textContent=text;ui.testFeedback.classList.toggle('is-error',bad);}
function fileSave(name,text){const blob=new Blob([text],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);}
function selectedOptions(){const low=Number(ui.freqLow.value),high=Number(ui.freqHigh.value),depth=Number(ui.depth.value);if(!Number.isFinite(low)||!Number.isFinite(high)||high<=low+80||low<100||high>4000)throw Error('Limites de la bande audio incorrectes.');return{low,high,depth:Math.min(3,Math.max(1,depth))};}
function call(task,args={},transfers=[]){
  if(!worker){
    worker=new Worker('./ft8-worker.js?v=0204');
    worker.onmessage=({data:r})=>{const call=workerPending.get(r.id);if(!call)return;workerPending.delete(r.id);r.ok?call.resolve(r):call.reject(Error(r.error||'Erreur FT8 inconnue'));};
    worker.onerror=(e)=>{for(const task of workerPending.values())task.reject(Error('Moteur FT8 indisponible : '+(e.message||'erreur de Worker')));workerPending.clear();engineReady=false;loadPromise=null;ui.engineState.textContent='Erreur';status('Le moteur JavaScript FT8 ne s’est pas chargé.',true);};
  }
  const id=++workerNext;
  return new Promise((resolve,reject)=>{workerPending.set(id,{resolve,reject});try{worker.postMessage({id,task,opts:selectedOptions(),...args},transfers)}catch(e){workerPending.delete(id);reject(e);}});
}
async function ensureEngine(){
 if(engineReady)return;
 if(loadPromise)return loadPromise;
 ui.engineState.textContent='Chargement…';state('Chargement');
 loadPromise=call('load').then(r=>{engineReady=true;ui.engineState.textContent='ft8ts local';ui.engineNote.textContent=r.message+' — aucun CDN nécessaire.';status('Moteur FT8 local prêt.');state(live?'Réception':'Prêt');}).catch(e=>{engineReady=false;ui.engineState.textContent='Échec';ui.engineNote.textContent=e.message;state('Erreur');status('Chargement du moteur : '+e.message,true);throw e;}).finally(()=>{loadPromise=null});
 return loadPromise;
}
function addMessage(r,slot){
 if(ui.noMessages){ui.noMessages.remove();ui.noMessages=null;}
 const fields=[typeof slot==='number'?hhmmss(slot):slot, Number.isFinite(r.snr)?Math.round(r.snr)+' dB':'—',Number.isFinite(r.dt)?r.dt.toFixed(2)+' s':'—',Number.isFinite(r.freq)?Math.round(r.freq):'—',String(r.msg||'')];
 const tr=document.createElement('tr');for(const value of fields){const td=document.createElement('td');td.textContent=String(value);tr.appendChild(td);}ui.messages.appendChild(tr);
 processed.push({utc:fields[0],snr:fields[1],dt:fields[2],hz:fields[3],message:fields[4]});ui.count.textContent=String(processed.length);ui.save.disabled=false;tr.scrollIntoView?.({block:'nearest'});
}
function addResults(res,slot){for(const r of res)addMessage(r,slot);}
async function demo(){
 ui.demo.disabled=true;
 reportTest('Essai FT8 en cours : génération puis décodage du message connu…');
 try{
  await ensureEngine();status('Essai d’encodage et décodage FT8 en cours…');
  const r=await call('demo');addResults(r.results,'ESSAI');
  const msg=r.passed?`Essai réussi : ${r.expected} (${r.elapsed} ms). ${r.results.length} message(s) retrouvé(s).`:`Échec : ${r.expected} non retrouvé dans les messages.`;
  reportTest(msg,!r.passed);status(msg,!r.passed);
 }catch(e){reportTest('Échec de l’essai : '+e.message,true);status('Échec de l’essai : '+e.message,true);}
 finally{ui.demo.disabled=false;}
}
async function decodeSamples(samples,slot,tag='Réception'){
 await ensureEngine();const r=await call('decode',{buffer:samples.buffer,slot},[samples.buffer]);addResults(r.results,slot);log.push(`${nowUTC()} DECODE ${tag}: ${r.elapsed} ms, ${r.results.length} messages`);
 status(`${tag} : ${r.results.length} message(s) FT8 décodé(s) (${r.elapsed} ms).`);return r;
}
async function decodeAudioFile(file){
 if(!file){reportTest('Sélectionne d’abord un fichier audio.',true);return;}
 if(live){reportTest('La réception est encore active. Appuie sur « Arrêter » avant de lancer le WAV de référence.',true);return;}
 if(busy){reportTest('Une autre opération est en cours. Le test WAV n’a pas été lancé.',true);return;}
 busy=true;ui.decodeFile.disabled=true;let ctx;
 try{
  reportTest('Chargement du moteur et lecture de '+file.name+'…');
  await ensureEngine();state('Fichier…');status('Ouverture du fichier : '+file.name);
  ctx=new (window.AudioContext||window.webkitAudioContext)();const decoded=await ctx.decodeAudioData((await file.arrayBuffer()).slice(0));
  const duration=decoded.duration,rate=decoded.sampleRate;ui.fileInfo.textContent=`${file.name} · ${duration.toFixed(1)} s · ${rate} Hz · ${decoded.numberOfChannels} canal(aux)`;
  if(duration<12)throw Error('Enregistrement trop court : FT8 nécessite environ 13 secondes de signal.');
  if(duration>120)throw Error('Le laboratoire accepte au maximum 120 secondes par fichier.');
  const target=new OfflineAudioContext(1,Math.ceil(duration*12000),12000);
  const source=target.createBufferSource();source.buffer=decoded;source.connect(target.destination);source.start();
  const converted=(await target.startRendering()).getChannelData(0);
  const total=Math.ceil(converted.length/180000),allResults=[];
  for(let i=0;i<total;i++){
    const chunk=converted.subarray(i*180000,Math.min(converted.length,(i+1)*180000));
    if(chunk.length<12*12000)continue;
    const samples=new Float32Array(180000);samples.set(chunk);
    const progress=`Analyse du WAV : bloc ${i+1}/${total}…`;
    reportTest(progress);state(`Calcul ${i+1}/${total}`);status(progress);
    const r=await decodeSamples(samples,`WAV +${i*15}s`,`WAV bloc ${i+1}`);
    allResults.push(...r.results);
  }
  const all=allResults.length;
  const summary=`${file.name} : ${all} message(s) FT8 décodé(s).`;
  const sample=allResults.slice(0,4).map(r=>String(r.msg||'').trim()).filter(Boolean).join(' · ');
  reportTest(summary+(sample?' Exemples : '+sample:' Aucun message valide trouvé dans ce fichier.'));
  status(summary+' Consulte le tableau des messages en fermant les réglages.');
  return all;
 }catch(e){const msg='Erreur fichier : '+e.message;reportTest(msg,true);status(msg,true);return null;}
 finally{try{await ctx?.close()}catch{}ui.decodeFile.disabled=false;busy=false;state(live?'Réception':'Prêt');}
}
async function decodeReference(){
 if(live){reportTest('La réception est encore active. Appuie sur « Arrêter » avant de lancer le WAV de référence.',true);return;}
 if(busy){reportTest('Une autre opération est en cours. Le test WAV n’a pas été lancé.',true);return;}
 ui.sample.disabled=true;reportTest('Ouverture du WAV FT8 de référence…');
 try{
  const r=await fetch('./demo/FT8_reception_reference.wav',{cache:'no-store'});
  if(!r.ok)throw Error('WAV de référence absent (HTTP '+r.status+')');
  const blob=new File([await r.blob()],'FT8_reception_reference.wav',{type:'audio/wav'});
  await decodeAudioFile(blob);
 }catch(e){const msg='WAV de référence : '+e.message;reportTest(msg,true);status(msg,true);}
 finally{ui.sample.disabled=false;}
}
function formatClock(){const t=Date.now(),slot=Math.floor(t/15000)*15000;ui.slotLabel.textContent=`Cycle UTC : ${hhmmss(slot)} – ${hhmmss(slot+15000)}`;ui.slotState.textContent=((slot+15000-t)/1000).toFixed(1)+' s';ui.slotProgress.style.width=(((t-slot)/15000)*100).toFixed(1)+'%';}
setInterval(formatClock,250);formatClock();
// UI spectrum: lightweight scroll with 2048-point FFT, no external dependencies.
const cv=ui.spectrum,ctx=cv.getContext('2d',{alpha:false}),W=cv.width,H=cv.height;
ctx.fillStyle='#102a37';ctx.fillRect(0,0,W,H);let lastPaint=0;
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;while(j&bit){j^=bit;bit>>=1;}j^=bit;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}for(let step=2;step<=n;step*=2){const a=-2*Math.PI/step,hs=step/2;for(let b=0;b<n;b+=step){let wr=1,wi=0;const cr=Math.cos(a),ci=Math.sin(a);for(let j=0;j<hs;j++){const u=b+j,v=u+hs,tr=re[v]*wr-im[v]*wi,ti=re[v]*wi+im[v]*wr;re[v]=re[u]-tr;im[v]=im[u]-ti;re[u]+=tr;im[u]+=ti;const next=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=next;}}}}
function visualize(samples,rate){let energy=0;for(let i=0;i<samples.length;i+=8)energy+=samples[i]*samples[i];const rms=Math.sqrt(energy/Math.max(1,Math.ceil(samples.length/8)));ui.meterFill.style.width=Math.min(100,rms*200)+'%';ui.level.textContent=(20*Math.log10(rms+1e-9)).toFixed(0)+' dB';
 if(performance.now()-lastPaint<180)return;lastPaint=performance.now();
 const N=2048,re=new Float32Array(N),im=new Float32Array(N);for(let i=0;i<N;i++){const v=samples[Math.max(0,samples.length-N+i)]||0;re[i]=v*(0.5-0.5*Math.cos(2*Math.PI*i/(N-1)));}fft(re,im);
 ctx.drawImage(cv,0,-1);for(let x=0;x<W;x++){const hz=200+(2800*x/(W-1)),k=Math.min(N/2-1,Math.round(hz*N/rate));const mag=Math.hypot(re[k],im[k]);const val=Math.max(0,Math.min(1,(20*Math.log10(mag+1e-5)+31)/45));ctx.fillStyle=`rgb(${Math.round(13+190*val*val)},${Math.round(37+155*val)},${Math.round(58+160*val)})`;ctx.fillRect(x,H-1,1,1);}
}
// Wake Lock only when actually receiving; never claims a video fallback guarantees wakefulness.
async function requestWake(){if(!wakeActive||document.visibilityState!=='visible'||!navigator.wakeLock?.request||wake)return;const gen=lockIndex;try{const l=await navigator.wakeLock.request('screen');if(!wakeActive||gen!==lockIndex){await l.release();return;}wake=l;ui.wakeIndicator.hidden=false;l.addEventListener('release',()=>{if(wake===l){wake=null;ui.wakeIndicator.hidden=true;}});}catch(e){log.push(nowUTC()+' WakeLock indisponible: '+e.message);ui.wakeIndicator.hidden=true;}}
async function releaseWake(){wakeActive=false;lockIndex++;const l=wake;wake=null;ui.wakeIndicator.hidden=true;try{await l?.release();}catch{}}
function clearSlotBuffers(){slots.clear();queue.length=0;lastCompletedSlot=null;websdrDelay=null;failedCalibratedSlots=0;decodedOnce=false;}
function onAudioBlock(firstFrame,a){const obj=live;if(!obj)return;const fs=obj.fs;visualize(a,fs);
 if(rx){rx.blocks++;if(rx.nextFrame!==null&&firstFrame!==rx.nextFrame){const boot=Date.now()-rx.t0<2000;if(!boot){rx.gaps++;rx.gapSamples+=firstFrame-rx.nextFrame;}
  if(rx.gapsTotal+rx.gaps<=20)log.push(`${nowUTC()} Discontinuité audio : ${firstFrame-rx.nextFrame} échantillons${boot?' (démarrage du micro, ignorée)':''}`);}rx.nextFrame=firstFrame+a.length;
  for(let k=0;k<a.length;k++){const v=a[k],m=v<0?-v:v;rx.sum2+=v*v;if(m>rx.peak)rx.peak=m;if(m>=0.98)rx.clip++;}rx.n+=a.length;
  // retard d'arrivée du bloc par rapport à l'horloge audio : son minimum suit la dérive entre horloge audio et heure du téléphone
  const lag=Date.now()-(obj.epoch+(firstFrame+a.length)*1000/fs);if(lag<rx.lagMin)rx.lagMin=lag;}
 // Link WebAudio sample frame timestamps to UTC, then segment slots without gaps.
 const blockStart=obj.epoch+firstFrame*1000/fs;
 let i=0;
 while(i<a.length){const t=blockStart+i*1000/fs,slotStart=Math.floor(t/15000)*15000;
 let s=slots.get(slotStart);if(!s){s={start:slotStart,fs,audio:new Float32Array(15*fs),filled:0};slots.set(slotStart,s);}
 const offset=Math.max(0,Math.min(s.audio.length,Math.round((t-slotStart)*fs/1000)));
 const n=Math.min(a.length-i,s.audio.length-offset);if(n<=0){i++;continue;}
 s.audio.set(a.subarray(i,i+n),offset);s.filled+=n;i+=n;
 }
 const latest=Math.floor((blockStart+a.length*1000/fs)/15000)*15000;
 for(const [slot,s] of slots){
  if(slot>=latest)continue;
  slots.delete(slot);
  // V0.2d : une coupure courte (≤ 1,5 s, remplie de silence) ne fait plus perdre le créneau ni la paire en cours :
  // une trame FT8 de 12,6 s reste décodable. Avant, 0,6 s manquante faisait attendre 30 s de plus.
  if(s.filled>=13.5*fs){
   lastSlotRaw=s;slotProgress(s);
   if(s.filled<14.5*fs)log.push(nowUTC()+` Créneau ${hhmmss(slot)} accepté malgré ${Math.round((15*fs-s.filled)/fs*10)/10} s manquantes (remplies de silence)`);
   // Two consecutive UTC slots retain the delayed WebSDR audio crossing the boundary.
   if(lastCompletedSlot&&lastCompletedSlot.start+15000===s.start&&lastCompletedSlot.fs===s.fs){
    if(queue.length>=3){queue.shift();if(rx)rx.dropped++;log.push(nowUTC()+' Warning: FT8 decode queue backlog');}
    queue.push({first:lastCompletedSlot,second:s});pump();
   }
   lastCompletedSlot=s;
  }else{
   lastCompletedSlot=null;if(rx)rx.discarded++;
   log.push(nowUTC()+` Partial slot ${hhmmss(slot)} ${Math.round(s.filled/fs*10)/10}s discarded`);
  }
 }
}
async function resamplePair(pair){
 const fs=pair.first.fs,joined=new Float32Array(30*fs);
 joined.set(pair.first.audio,0);joined.set(pair.second.audio,15*fs);
 const offline=new OfflineAudioContext(1,360000,12000),b=offline.createBuffer(1,joined.length,fs);
 b.copyToChannel(joined,0);
 const src=offline.createBufferSource();src.buffer=b;src.connect(offline.destination);src.start();
 return new Float32Array((await offline.startRendering()).getChannelData(0));
}
function slotProgress(s){
 // Créneau complet reçu : niveau mesuré et affiché tant qu'aucune paire n'a encore été décodée (sinon l'écran reste muet
 // pendant 30 à 45 s et rien ne permet de savoir si le son arrive).
 let e=0,p=0;const a=s.audio;for(let i=0;i<a.length;i+=4){const v=a[i];e+=v*v;const m=v<0?-v:v;if(m>p)p=m;}
 const rms=(10*Math.log10(e/Math.ceil(a.length/4)+1e-24)).toFixed(1),pk=(20*Math.log10(p+1e-12)).toFixed(1);
 log.push(`${nowUTC()} Créneau ${hhmmss(s.start)} reçu : ${(s.filled/s.fs).toFixed(1)} s, niveau ${rms} dBFS, crête ${pk} dBFS`);
 if(!decodedOnce)status(`Créneau ${hhmmss(s.start)} reçu (niveau ${rms} dBFS). ${lastCompletedSlot&&lastCompletedSlot.start+15000===s.start?'Décodage en cours…':'Premier décodage à la fin du créneau suivant.'}`);
}
function slotStats(){
 // Mesures accumulées depuis la paire précédente, puis remise à zéro (créneaux incomplets et paires abandonnées : cumul).
 if(!rx)return null;const st={rmsDb:rx.n?+(10*Math.log10(rx.sum2/rx.n+1e-24)).toFixed(1):null,peakDb:+(20*Math.log10(rx.peak+1e-12)).toFixed(1),
  clipPct:rx.n?+(100*rx.clip/rx.n).toFixed(2):0,gaps:rx.gaps,gapMs:live?Math.round(rx.gapSamples*1000/live.fs):0,gapsTotal:rx.gapsTotal+rx.gaps,discarded:rx.discarded,dropped:rx.dropped,
  clockMs:Number.isFinite(rx.lagMin)?Math.round(rx.lagMin):null};
 if(st.clockMs!==null){if(rx.lagFirst===null)rx.lagFirst=st.clockMs;st.driftMs=st.clockMs-rx.lagFirst;}
 rx.gapsTotal+=rx.gaps;rx.gaps=0;rx.gapSamples=0;rx.n=0;rx.sum2=0;rx.peak=0;rx.clip=0;rx.lagMin=Infinity;return st;
}
function explainZero(r,st){
 // Distingue une absence de signal FT8 décodable d'une défaillance technique (diagnostic V0.2c).
 const y=r.sync||{},why=[];
 if(st?.gaps)why.push(`audio discontinu (${st.gaps} coupure(s), ${st.gapMs} ms)`);
 if(st&&st.clipPct>=0.5)why.push(`micro saturé (${st.clipPct} % d’échantillons écrêtés) : baisser le volume du Mac`);
 if(st&&st.rmsDb!==null&&st.rmsDb<-60)why.push(`niveau micro très faible (${st.rmsDb} dBFS) : monter le volume ou rapprocher le téléphone`);
 if(r.elapsed>15000)why.push(`calcul trop lent (${(r.elapsed/1000).toFixed(1)} s pour 15 s d’audio)`);
 if((y.aligned||0)>=3)why.unshift(`${y.aligned} trame(s) FT8 repérée(s) par leur synchronisation mais non décodée(s) : signal trop faible ou déformé`);
 else why.unshift('aucune trame FT8 repérée dans l’audio (synchronisation absente)');
 return why.join(' · ');
}
async function pump(){
 if(pumping)return;pumping=true;
 try{while(queue.length){
  const pair=queue.shift();if(!live)break;
  state(websdrDelay===null?'Calage WebSDR…':'Décodage…');
  const a=await resamplePair(pair);lastPairAudio=a.slice();
  const st=slotStats();
  const r=await call('decodeLive',{buffer:a.buffer,slot:pair.first.start,delay:websdrDelay},[a.buffer]);
  if(!live)break;
  addResults(r.results,pair.first.start);
  if(r.results.length){websdrDelay=r.delay;failedCalibratedSlots=0;}
  else if(websdrDelay!==null&&++failedCalibratedSlots>=2){websdrDelay=null;failedCalibratedSlots=0;}
  const y=r.sync||{};decodedOnce=true;
  if(r.rate&&r.rate!==1)log.push(`${nowUTC()} ATTENTION cadence du micro différente de celle annoncée (${live.fs} Hz) : audio corrigé d’un facteur ${(1/r.rate).toFixed(4)} avant décodage`);
  lastPairInfo=`créneaux ${hhmmss(pair.first.start)}–${hhmmss(pair.second.start+15000)} UTC, ${r.results.length} message(s), synchro Costas max ${y.best}, ${y.count} pic(s), ${y.aligned} aligné(s), retard synchro ${y.delay===null||y.delay===undefined?'—':y.delay+' s'}`;
  log.push(`${nowUTC()} DECODE slot ${hhmmss(pair.first.start)}: ${r.elapsed} ms (synchro ${r.syncMs} ms), ${r.results.length} messages, retard=${r.delay===null?'non déterminé':r.delay.toFixed(2)+'s'}, fenêtres=${r.tried} [${(r.shifts||[]).join(', ')}]`);
  log.push(`${nowUTC()} MESURES slot ${hhmmss(pair.first.start)}: synchro max=${y.best} pics=${y.count} alignés=${y.aligned} retard_synchro=${y.delay} fréquences=${(y.freqs||[]).join('/')} | fenêtre 12 kHz : ${r.level?.rmsDb} dBFS efficace, crête ${r.level?.peakDb} dBFS`+
   (st?` | micro : ${st.rmsDb} dBFS, crête ${st.peakDb} dBFS, écrêtage ${st.clipPct} %, coupures ${st.gaps} (${st.gapMs} ms, ${st.gapsTotal} depuis le début), créneaux incomplets ${st.discarded}, paires abandonnées ${st.dropped}, horloge audio−UTC ${st.clockMs} ms (dérive ${st.driftMs} ms)`:''));
  while(log.length>400)log.shift();
  const rateNote=r.rate&&r.rate!==1?` Cadence du micro corrigée (×${(1/r.rate).toFixed(3)}).`:'';
  if(r.results.length)status(`Slot ${hhmmss(pair.first.start)} : ${r.results.length} message(s) FT8 décodé(s). Retard WebSDR estimé : ${websdrDelay.toFixed(1)} s.${rateNote}`);
  else status(`Slot ${hhmmss(pair.first.start)} : 0 message — ${explainZero(r,st)}.${rateNote}`);
  state(live?'Réception':'Prêt');
 }}catch(e){status('Erreur décodage direct : '+e.message,true);}
 finally{pumping=false;}
}
async function startReceive(){if(live||busy)return;busy=true;ui.start.disabled=true;state('Démarrage…');let stream=null,ac=null;try{
 if(!navigator.mediaDevices?.getUserMedia||!window.AudioWorkletNode)throw Error('Microphone AudioWorklet non disponible. HTTPS requis.');
 // Ask the microphone directly from the click event, before asynchronous engine loading.
 stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:ui.device.value?{exact:ui.device.value}:undefined,echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1},video:false});
 await ensureEngine();ac=new (window.AudioContext||window.webkitAudioContext)();await ac.resume();await ac.audioWorklet.addModule('./ft8-audio-worklet.js?v=0201');
 const src=ac.createMediaStreamSource(stream),tap=new AudioWorkletNode(ac,'ft8-capture'),mute=ac.createGain();mute.gain.value=0;src.connect(tap);tap.connect(mute);mute.connect(ac.destination);
 const epoch=Date.now()-ac.currentTime*1000;live={stream,ac,src,tap,mute,fs:ac.sampleRate,epoch};clearSlotBuffers();rx=newRxStats();lastPairAudio=null;lastPairInfo='';lastSlotRaw=null;
 {const tr=stream.getAudioTracks()[0],set=tr?.getSettings?.()||{};log.push(`${nowUTC()} RECEPTION ${navigator.userAgent} | AudioContext ${ac.sampleRate} Hz, latence ${((ac.baseLatency||0)*1000).toFixed(0)}+${((ac.outputLatency||0)*1000).toFixed(0)} ms | micro « ${tr?.label||'?'} » réglages appliqués ${JSON.stringify(set)}`);
  const on=['echoCancellation','noiseSuppression','autoGainControl'].filter(k=>set[k]===true);if(on.length)log.push(`${nowUTC()} ATTENTION traitement vocal du micro encore actif : ${on.join(', ')} (peut effacer les tonalités FT8)`);}
 tap.port.onmessage=({data})=>onAudioBlock(data.firstFrame,data.samples);
 ui.stop.disabled=false;state('Réception');ui.settingsDialog.close();wakeActive=true;lockIndex++;void requestWake();status('Microphone actif. Le calage automatique WebSDR utilise deux cycles UTC consécutifs ; premiers résultats après 30 à 45 secondes.');
 }catch(e){stream?.getTracks().forEach(t=>t.stop());try{await ac?.close()}catch{}ui.start.disabled=false;state('Erreur');status('Réception impossible : '+e.message,true);}finally{busy=false;}
}
async function stopReceive(){if(!live)return;const l=live;live=null;ui.start.disabled=false;ui.stop.disabled=true;
 if(l.sdr){await releaseWake();clearSlotBuffers();state('Prêt');status('Réception PCM SDR arrêtée.');return;}
 try{l.tap.port.onmessage=null;l.stream.getTracks().forEach(t=>t.stop());l.src.disconnect();l.tap.disconnect();l.mute.disconnect();await l.ac.close();}catch(e){log.push(nowUTC()+' stop '+e.message);}await releaseWake();clearSlotBuffers();state('Prêt');status('Réception arrêtée. Microphone libéré.');}
// Pixel-exact HFtools/Wefax 4-block menu; current mode FT8 remains highlighted.
const modes=[
 {id:'wefax',label:'WEFAX',hint:'Fax météo HF',ready:true,path:'../wefax/'},
 {id:'ft8',label:'FT8',hint:'Trames numériques · essai',ready:true,path:'./'},
 {id:'sstv',label:'SSTV',hint:'Images radio',ready:true,path:'../sstv/'},
 {id:'cw',label:'CW',hint:'Télégraphie Morse · suspendu',ready:false,path:'../cw/'}
];
for(const m of modes){const b=document.createElement('button');b.type='button';b.className='mode-entry'+(m.ready?' active':'');b.disabled=!m.ready;b.setAttribute('aria-label',m.label+(m.ready?' disponible':' indisponible'));if(m.id==='ft8')b.setAttribute('aria-current','page');const title=document.createElement('strong');title.textContent=m.label;const info=document.createElement('small');info.textContent=m.hint;b.append(title,info);if(m.ready)b.addEventListener('click',()=>{ui.modeDialog.close();if(m.id!=='ft8')location.assign(m.path);});ui.modeList.appendChild(b);}
ui.modeToggle.addEventListener('click',()=>ui.modeDialog.showModal());ui.modeClose.addEventListener('click',()=>ui.modeDialog.close());ui.modeDialog.addEventListener('click',e=>{if(e.target===ui.modeDialog)ui.modeDialog.close();});
ui.settingsToggle.addEventListener('click',()=>ui.settingsDialog.showModal());ui.settingsClose.addEventListener('click',()=>ui.settingsDialog.close());ui.settingsDialog.addEventListener('click',e=>{if(e.target===ui.settingsDialog)ui.settingsDialog.close();});
function updateFullscreen(){const active=Boolean(document.fullscreenElement);ui.fullscreenToggle.title=active?'Quitter le plein écran':'Plein écran';ui.fullscreenToggle.setAttribute('aria-label',active?'Quitter le plein écran':'Passer en plein écran');}
ui.fullscreenToggle.addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else throw Error('Plein écran indisponible');}catch(e){status('Plein écran : '+e.message,true);}updateFullscreen();});document.addEventListener('fullscreenchange',updateFullscreen);updateFullscreen();
ui.loadEngine.addEventListener('click',async()=>{reportTest('Chargement du moteur FT8 local…');try{await ensureEngine();reportTest('Moteur FT8 local chargé. Tu peux lancer le WAV de référence.');}catch(e){reportTest('Moteur FT8 : '+e.message,true);}});ui.demo.addEventListener('click',demo);ui.sample.addEventListener('click',decodeReference);
ui.decodeFile.addEventListener('click',()=>decodeAudioFile(ui.file.files?.[0]));ui.start.addEventListener('click',startReceive);ui.stop.addEventListener('click',stopReceive);
ui.save.addEventListener('click',()=>{if(processed.length)fileSave('HFtools_FT8_'+nowUTC().replace(/[:.]/g,'-')+'.txt',processed.map(x=>[x.utc,x.snr,x.dt,x.hz,x.message].join('\t')).join('\n')+'\n');});
function wavBase64(x,fs){const n=x.length,b=new ArrayBuffer(44+2*n),v=new DataView(b),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 w(0,'RIFF');v.setUint32(4,36+2*n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,fs,true);v.setUint32(28,2*fs,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,2*n,true);
 for(let i=0;i<n;i++)v.setInt16(44+2*i,Math.max(-32768,Math.min(32767,Math.round(x[i]*32767))),true);
 const u=new Uint8Array(b);let t='';for(let i=0;i<u.length;i+=32768)t+=String.fromCharCode.apply(null,u.subarray(i,i+32768));const out=btoa(t);return out.replace(/.{76}/g,'$&\n');}
ui.diag.addEventListener('click',()=>{
 // Même bouton, même fichier TXT. Depuis la V0.2c : en-tête technique et, en fin de fichier, l'audio de la dernière paire de
 // créneaux décodée (WAV 12 kHz encodé en base64) pour la rejouer sur un banc d'essai.
 const head=[`HFtools FT8 laboratoire V0.2d — diagnostic ${nowUTC()}`,`Navigateur : ${navigator.userAgent}`,`Moteur : ${ui.engineState.textContent}`,
  `Réglages : bande ${ui.freqLow.value}–${ui.freqHigh.value} Hz, profondeur ${ui.depth.value}`,`Retard WebSDR courant : ${websdrDelay===null?'non déterminé':websdrDelay.toFixed(2)+' s'}`,`Messages affichés : ${processed.length}`,''];
 const tail=lastPairAudio?['',`=== AUDIO DE LA DERNIÈRE PAIRE DÉCODÉE (${lastPairInfo}) — WAV 12 kHz mono 16 bits, base64 ===`,wavBase64(lastPairAudio,12000),'=== FIN AUDIO ==='] :
  lastSlotRaw?['',`=== AUDIO DU DERNIER CRÉNEAU REÇU (${hhmmss(lastSlotRaw.start)} UTC, aucune paire décodée) — WAV ${lastSlotRaw.fs} Hz mono 16 bits, base64 ===`,wavBase64(lastSlotRaw.audio,lastSlotRaw.fs),'=== FIN AUDIO ==='] :
  ['','(aucun créneau complet reçu : pas d’audio joint)'];
 fileSave('HFtools_FT8_diagnostic.txt',head.join('\n')+log.join('\n')+'\n'+tail.join('\n')+'\n');});
ui.permissions.addEventListener('click',async()=>{try{
 // V0.2d : pendant la réception, le micro n'est pas rouvert (sous Firefox Android, cela a coupé l'audio 0,6 s) ;
 // l'autorisation étant déjà accordée, la liste des entrées est simplement relue.
 if(live)log.push(nowUTC()+' Recherche des entrées pendant la réception : micro non rouvert');
 else{const s=await navigator.mediaDevices.getUserMedia({audio:true});s.getTracks().forEach(t=>t.stop());}const devices=await navigator.mediaDevices.enumerateDevices();ui.device.replaceChildren(new Option('Périphérique par défaut',''));for(const d of devices)if(d.kind==='audioinput')ui.device.add(new Option(d.label||'Entrée audio',d.deviceId));status(`${ui.device.options.length-1} entrée(s) audio détectée(s).`);}catch(e){status('Microphone indisponible : '+e.message,true);}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&wakeActive&&!wake)void requestWake();});window.addEventListener('pagehide',()=>{if(live)void stopReceive();});
window.addEventListener('error',e=>status('Erreur JavaScript : '+e.message,true));
window.addEventListener('unhandledrejection',e=>status('Erreur : '+String(e.reason?.message||e.reason),true));
window.__HFTOOLS_FT8_UI_READY__=true;


// F5PGP V0.4 — PCM SDR via le collecteur de créneaux FT8 existant.
// L'horloge UTC est estimée à l'arrivée des paquets au navigateur : précision non garantie.
const ft8SdrMode=new URLSearchParams(location.search).get('source')==='f5pgp';
if(ft8SdrMode){
  const btn=$('sdrStart');btn.hidden=false;ui.start.hidden=true;
  let active=false,rate=0,pending=[],pick=null,last=0,packets=0,frame=0;
  function resetSdr(){active=false;rate=0;pending=[];if(pick!==null)clearTimeout(pick);pick=null;btn.disabled=false;btn.textContent='▶ Décoder le SDR';}
  btn.addEventListener('click',()=>{
    if(active||live||busy)return;
    active=true;rate=0;pending=[];packets=0;last=Date.now();frame=0;
    btn.disabled=true;btn.textContent='⏳ Attente PCM';ui.stop.disabled=false;
    status('FT8 : attente PCM SDR. Le décodage exige deux créneaux UTC consécutifs (≈30 s).');
    // Chargement du moteur en parallèle, sans attendre un accès microphone.
    void ensureEngine().catch(()=>{});
  });
  function initRate(){
    if(!active||rate)return;
    if(pick!==null)clearTimeout(pick);pick=null;
    rate=pending.some(b=>b.rate===48000)?48000:12000;
    frame=0;live={sdr:true,fs:rate,epoch:Date.now()-pending.reduce((n,b)=>n+(b.rate===rate?b.pcm.length:0),0)*1000/rate-70};
    clearSlotBuffers();rx=newRxStats();lastPairAudio=null;lastPairInfo='';lastSlotRaw=null;
    state('Réception SDR');btn.textContent='● PCM reçu';
    for(const b of pending)if(b.rate===rate){onAudioBlock(frame,b.pcm);frame+=b.pcm.length;}
    pending=[];
    status('FT8 : PCM SDR '+rate+' Hz actif · horloge approximative, attendre deux créneaux UTC.');
  }
  ui.stop.addEventListener('click',resetSdr);
  window.addEventListener('message',ev=>{
    if(ev.source!==parent||ev.origin!==location.origin||!ev.data)return;
    const data=ev.data;
    if(data.type==='F5PGP_HFTOOLS_CLOSE_V1'){resetSdr();void stopReceive();return;}
    if(data.type!=='F5PGP_HFTOOLS_PCM_V1'||!active||!(data.pcm instanceof ArrayBuffer))return;
    const sr=Number(data.sampleRate);if(sr!==12000&&sr!==48000)return;
    last=Date.now();packets++;
    const pcm=new Float32Array(data.pcm);
    if(!rate){pending.push({pcm,rate:sr});if(pending.length===1)pick=setTimeout(initRate,600);if(pending.length>140)initRate();return;}
    if(sr===rate){onAudioBlock(frame,pcm);frame+=pcm.length;}
  });
  parent.postMessage({type:'F5PGP_HFTOOLS_READY_V1'},location.origin);
  window.F5PGP_SDR_LAB_STATUS=()=>({active,rate,packets,seconds:frame/(rate||1),messages:processed.length,slots:slots.size});
  setInterval(()=>{if(active&&Date.now()-last>4500)status('FT8 : aucun PCM SDR depuis 4 s · vérifier la connexion.',true);},2200);
}
