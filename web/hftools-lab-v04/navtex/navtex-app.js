/* HFtools NAVTEX: classic script to avoid .mjs MIME issues on shared hosting. */
/* V0.2h : aide à l'accord lisible sur téléphone (écart sur sa propre ligne, spectre dégagé).
   V0.2g : aide à l'accord (spectre et repères FSK), reprise du WEFAX.
   V0.2f : démarrage du micro repris du WEFAX V0.7a (bouton « Activer audio » compris).
   V0.2e : décodeur seul modifié (choix entre copies DX/RX discordantes, phasage <RC>/α reconnu).
   V0.2d : la réception n'attend plus l'état « running » (comme WEFAX) : le graphe audio est branché tout de suite et le
   décodage démarre dès que les échantillons arrivent ; tant que l'audio est retenu, toucher n'importe où l'active.
   V0.2c : activation de l’audio renouvelée une fois le micro ouvert, contexte audio recréé si nécessaire (Firefox Android).
   V0.2b : démarrage de « Recevoir » fiabilisé (audio activé dans le geste, toucher pendant le démarrage sans effet
   destructeur, message à chaque étape) et diagnostic exportable (journal + 2 dernières minutes d'audio). */
const NAVTEX_VERSION='V0.2h';
/**
 * Screen Wake Lock pour Radio Web.
 * Gère uniquement l'écran ; ne promet pas de traitement audio en arrière-plan.
 * Aucune dépendance externe ; aucun enregistrement ni accès réseau.
 */
class ScreenAwake {
  constructor(indicator, {onReturnToForeground} = {}) {
    this.indicator = indicator;
    this.onReturnToForeground = onReturnToForeground;
    this.active = false;
    this.lock = null;
    this.pending = false;
    this.revision = 0;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    this.show('idle');

    document.addEventListener('visibilitychange', () => {
      if (!this.active) return;
      if (document.visibilityState === 'hidden') {
        this.wasHiddenDuringReception = true;
        this.show('background');
      } else {
        if (this.wasHiddenDuringReception) {
          this.wasHiddenDuringReception = false;
          this.onReturnToForeground?.();
        }
        // Il arrive que la libération demandée par le système soit
        // notifiée APRÈS le retour au premier plan.
        if (this.lock) this.reacquireOnRelease = true;
        else void this.acquire();
      }
    });
    // Retour depuis le cache de navigation : la sentinelle peut avoir ete perdue.
    window.addEventListener('pageshow', () => {
      if (this.active && document.visibilityState === 'visible' && !this.lock)
        void this.acquire();
    });
    window.addEventListener('pagehide', () => {
      ++this.revision;
      this.detachAndRelease();
      if (this.active) this.show('background');
    });
  }

  show(status) {
    const labels = {
      idle: ['', ''],
      pending: ['Écran…', 'Demande de maintien de l’écran actif…'],
      active: ['Écran actif', 'Mise en veille automatique de l’écran empêchée tant que la page est visible.'],
      unsupported: ['Veille possible', 'Ce navigateur ne propose pas la fonction de maintien de l’écran actif.'],
      denied: ['Veille possible', 'Android ou le navigateur a refusé le maintien de l’écran actif (ex. batterie faible ou économie d’énergie).'],
      lost: ['Veille possible', 'Le verrouillage de l’écran a été libéré par le système. La réception peut être interrompue.'],
      background: ['En arrière-plan', 'La page n’est plus visible : la capture audio peut être suspendue.']
    };
    const [label, explanation] = labels[status] || labels.lost;
    this.indicator.hidden = status === 'idle';
    this.indicator.dataset.wakeState = status;
    this.indicator.textContent = label;
    this.indicator.title = explanation;
    this.indicator.setAttribute('aria-label', explanation || 'Maintien de l’écran inactif');
  }

  start() {
    this.active = true;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    ++this.revision;
    void this.acquire();
  }

  stop() {
    this.active = false;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    ++this.revision;
    this.detachAndRelease();
    this.show('idle');
  }

  detachAndRelease() {
    const old = this.lock;
    this.lock = null;
    if (old) {
      // Ignorer les erreurs : fermer la capture n'en depend pas.
      try { void old.release().catch(() => {}); } catch (_) {}
    }
  }

  async acquire() {
    if (!this.active || this.lock || this.pending) return;
    if (document.visibilityState !== 'visible') {
      this.show('background');
      return;
    }
    if (!window.isSecureContext || !navigator.wakeLock?.request) {
      this.show('unsupported');
      return;
    }
    const startedAt = this.revision;
    this.pending = true;
    this.show('pending');
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.active || startedAt !== this.revision || document.visibilityState !== 'visible') {
        try { await sentinel.release(); } catch (_) {}
        return;
      }
      this.lock = sentinel;
      this.show('active');
      sentinel.addEventListener('release', () => {
        if (this.lock !== sentinel) return;
        this.lock = null;
        if (this.active) {
          const returnPending = this.reacquireOnRelease && document.visibilityState === 'visible';
          this.reacquireOnRelease = false;
          if (returnPending) void this.acquire();
          else this.show(document.visibilityState === 'visible' ? 'lost' : 'background');
        }
      });
    } catch (_) {
      if (this.active && this.revision === startedAt)
        this.show('denied');
    } finally {
      this.pending = false;
      // start/stop puis nouvel appel pendant une demande en cours :
      // ne jamais conserver une sentinelle de la session precedente.
      if (this.active && startedAt !== this.revision && !this.lock && document.visibilityState === 'visible')
        void this.acquire();
    }
  }
}




const $=id=>document.getElementById(id);
const el={
  start:$('start'),stop:$('stop'),save:$('save'),settingsToggle:$('settingsToggle'),settingsDialog:$('settingsDialog'),settingsClose:$('settingsClose'),
  file:$('file'),decodeFile:$('decodeFile'),demo:$('demo'),fileStatus:$('fileStatus'),center:$('center'),device:$('device'),permissions:$('permissions'),
  state:$('state'),dot:$('dot'),message:$('message'),tone:$('tone'),lines:$('lines'),syncState:$('syncState'),clockState:$('clockState'),
  meterFill:$('meterFill'),level:$('level'),wakeIndicator:$('wakeIndicator'),messages:$('messages'),messageGroup:$('messageGroup'),
  livePreview:$('livePreview'),emptyMessage:$('emptyMessage'),imageMeta:$('imageMeta'),modeDialog:$('modeDialog'),modeToggle:$('modeToggle'),modeClose:$('modeClose'),
  resumeAudio:$('resumeAudio'),tuningWrap:$('tuningWrap'),tuningCanvas:$('tuningCanvas'),tuningOut:$('tuningOut'),tuningShow:$('tuningShow'),diagExport:$('diagExport'),wavExport:$('wavExport'),diagStatus:$('diagStatus')
};
let worker=null,session=0,running=false,readingFile=false,starting=null;
// V0.2g — aide à l'accord (comme le WEFAX), branchée en parallèle sur la source micro ; sans effet sur le décodage.
const tuning=window.NavtexTuning?new NavtexTuning(el.tuningCanvas,el.tuningOut):null;
// ------------------------------------------------------------------ journal de diagnostic (V0.2b)
const diagLog=[];
function diag(msg){diagLog.push(new Date().toISOString().slice(11,23)+' '+msg);if(diagLog.length>2000)diagLog.splice(0,500);}
let rx=null;   // mesures de la réception en cours : niveaux, continuité de l'audio
function newRx(){return{blocks:0,gaps:0,gapSamples:0,next:null,lvMin:1e9,lvMax:-1e9,lvSum:0,lvN:0,clip:0,n:0,lastLog:0};}
let stream=null,ctx=null,source=null,audioNode=null,mute=null,scriptNode=null;
let foundMessages=[],latestPreview='',captureStartedAt=0,receivingSamples=0;
const awake=new ScreenAwake(el.wakeIndicator,{onReturnToForeground:()=>{
  if(!running)return;
  // comme le WEFAX : au retour au premier plan, proposer « Activer audio » si l'audio a été suspendu
  if(!ctx||ctx.state!=='running'){el.resumeAudio.hidden=false;labelState('Audio suspendu');status('Retour au premier plan : audio suspendu. Toucher « Activer audio » pour reprendre.',true);}
  else status('Retour au premier plan : vérifier la continuité du microphone.');
}});
function status(s,error=false){el.message.textContent=s;el.dot.classList.toggle('error',error);el.dot.classList.toggle('active',running&&!error);}
function resetUI(){foundMessages=[];latestPreview='';el.messages.replaceChildren();el.messageGroup.hidden=true;el.emptyMessage.hidden=false;el.livePreview.textContent='En attente d’un signal NAVTEX…';el.lines.textContent='0';el.tone.textContent='Auto';el.syncState.textContent='Recherche';el.clockState.textContent='—';el.save.disabled=true;}
function labelState(s){el.state.textContent=s;}
function updateControls(){el.start.disabled=running||readingFile;el.stop.disabled=!(running||readingFile||starting);el.decodeFile.disabled=running||readingFile||!!starting;el.demo.disabled=running||readingFile||!!starting;}
function getWorker(){
 if(worker)return worker;
 worker=new Worker('./navtex-worker.js?v=navtex-v02h',{type:'module'});
 worker.addEventListener('message',({data})=>{
   if(data.type==='wav'){onWav(data);return;}
   if(data.requestId!==session)return;
   if(data.type==='ready'){diag('Moteur NAVTEX prêt (worker).');return;}
   if(data.events)for(const e of data.events)diag(`Décodeur ${e.t} s : ${e.type} — ${e.detail}`);
   if(data.type==='error'){
     diag('ERREUR moteur : '+data.detail);
     status('Erreur du moteur NAVTEX : '+data.detail,true);
     el.fileStatus.textContent=data.detail;
     if(readingFile)finishFile();
   }else if(data.type==='progress'){
     el.fileStatus.textContent=`Analyse de l’enregistrement : fenêtre ${data.completed} / ${data.total}.`;
   }else if(data.type==='result'){
     const signal=data.found;
     el.tone.textContent=data.centerHz?Math.round(data.centerHz)+' Hz':'—';
     if(tuning&&!data.isFile&&running)tuning.setLock(signal?data.centerHz:null);
     el.syncState.textContent=signal?'Acquise':'Recherche';
     el.clockState.textContent=signal?Math.round(data.match*100)+' %':'—';
     if(signal&&data.preview){latestPreview=data.preview;el.livePreview.textContent=data.preview;el.emptyMessage.hidden=true;}
     if(data.messages){foundMessages=data.messages;renderMessages();}
     if(data.isFile){
       const prefix=data.found?'Synchro NAVTEX détectée':'Recherche de synchro';
       status(`${prefix} · ${foundMessages.length} message(s) complet(s) · ${Math.round(data.position)} s analysées`);
     }else{
       status(`${data.found?'Synchro NAVTEX détectée':'Recherche de synchro'} · ${foundMessages.length} message(s) complet(s) · ${(receivingSamples/(ctx?.sampleRate||48000)).toFixed(0)} s enregistrées`);
     }
   }else if(data.type==='finished'){
     if(data.messages){foundMessages=data.messages;renderMessages();}
     const summary=`Terminé : ${foundMessages.length} message(s) complet(s) reconnus dans ${Math.round(data.duration)} secondes.`;
     el.fileStatus.textContent=summary;status(summary);finishFile();
   }
 });
 worker.onerror=(e)=>{diag('ERREUR chargement du worker : '+e.message);status('Erreur de chargement du moteur NAVTEX : '+e.message,true);if(readingFile)finishFile();};
 return worker;
}
function renderMessages(){
 const oldCount=el.messages.children.length;
 el.messages.replaceChildren();
 for(const m of foundMessages){
   const card=document.createElement('article');card.className='navtex-card';
   const header=document.createElement('header');
   const title=document.createElement('strong');title.textContent='NAVTEX '+m.id;
   const meta=document.createElement('small');meta.textContent='Message complet · NNNN';
   const pre=document.createElement('pre');pre.textContent=m.text;
   header.append(title,meta);card.append(header,pre);el.messages.append(card);
 }
 el.messageGroup.hidden=foundMessages.length===0;
 if(foundMessages.length)el.emptyMessage.hidden=true;
 el.lines.textContent=String(foundMessages.length);
 el.save.disabled=foundMessages.length===0 && !latestPreview;
 if(foundMessages.length>oldCount){const pane=$('canvasScroll');pane.scrollTop=0;}
}
async function closeAudio(){
 awake.stop();
 if(tuning){tuning.detach();el.tuningWrap.hidden=true;}
 if(audioNode){try{audioNode.port.onmessage=null;audioNode.disconnect();}catch(_){}audioNode=null;}
 if(scriptNode){try{scriptNode.disconnect();scriptNode.onaudioprocess=null;}catch(_){}scriptNode=null;}
 if(source){try{source.disconnect();}catch(_){}source=null;}
 if(mute){try{mute.disconnect();}catch(_){}mute=null;}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
 if(ctx){try{await ctx.close();}catch(_){}ctx=null;}
 el.level.textContent='—';el.meterFill.style.width='0%';
}
async function stop({notify=true}={}){
 const wasBusy=running||readingFile||!!starting;
 if(running)diag('Arrêter : réception arrêtée');
 ++session;running=false;readingFile=false;el.resumeAudio.hidden=true;
 if(worker){worker.postMessage({type:'stop',requestId:session});}
 await closeAudio();updateControls();
 if(wasBusy&&notify){labelState('Arrêté');status('Réception arrêtée. Les textes reçus restent affichés.');}
}
function sendPcm(data,frame){
 if(!running)return;
 if(!firstAudioAt){firstAudioAt=performance.now();diag(`Premiers échantillons reçus (audio ${ctx?.state})`);}
 receivingSamples+=data.length;
 let power=0,clip=0;for(let i=0;i<data.length;i++){power+=data[i]*data[i];if(data[i]>=.98||data[i]<=-.98)clip++;}
 const rms=Math.sqrt(power/Math.max(1,data.length));
 const db=20*Math.log10(Math.max(1e-6,rms));
 if(rx){
   rx.blocks++;if(Number.isFinite(frame)){if(rx.next!==null&&frame!==rx.next){rx.gaps++;rx.gapSamples+=frame-rx.next;if(rx.gaps<=30)diag(`Trou d'audio : ${frame-rx.next} échantillons`);}rx.next=frame+data.length;}
   rx.lvMin=Math.min(rx.lvMin,db);rx.lvMax=Math.max(rx.lvMax,db);rx.lvSum+=db;rx.lvN++;rx.clip+=clip;rx.n+=data.length;
   const t=receivingSamples/(ctx?.sampleRate||48000);
   if(t-rx.lastLog>=10){rx.lastLog=t;diag(`Audio ${t.toFixed(0)} s : niveau ${(rx.lvSum/rx.lvN).toFixed(0)} dB (min ${rx.lvMin.toFixed(0)}, max ${rx.lvMax.toFixed(0)}), écrêtage ${(100*rx.clip/Math.max(1,rx.n)).toFixed(2)} %, trous ${rx.gaps} · synchro ${el.syncState.textContent}, BF ${el.tone.textContent}, FEC ${el.clockState.textContent}, messages ${foundMessages.length}`);
     rx.lvMin=1e9;rx.lvMax=-1e9;rx.lvSum=0;rx.lvN=0;rx.clip=0;rx.n=0;}
 }const percentage=Math.max(0,Math.min(100,(db+70)*2.2));
 el.meterFill.style.width=percentage.toFixed(0)+'%';el.level.textContent=db.toFixed(0)+' dB';
 getWorker().postMessage({type:'audio',requestId:session,samples:data},[data.buffer]);
}
// V0.2f — démarrage repris tel quel du WEFAX V0.7a, qui fonctionne sur le même téléphone :
//  contexte audio créé et activé dans le toucher (avant tout await), jamais d'attente sur resume(), réception lancée
//  aussitôt le micro branché, et bouton « Activer audio » affiché tant que le navigateur laisse l'audio suspendu.
let firstAudioAt=0;
function tryResumeAudio(){
 const c=ctx;
 if(!c)return;
 diag(`Activation audio demandée (état ${c.state})`);
 try{const promise=c.resume();promise?.catch(err=>{diag(`Activation audio : ${err.name||'Erreur'} — ${err.message}`);status(`Activation audio : ${err.name||'Erreur'} — ${err.message}`,true);});}
 catch(err){diag('Activation audio impossible : '+err.message);status('Activation audio impossible : '+err.message,true);}
 setTimeout(()=>{
   if(c!==ctx||!running)return;
   const active=c.state==='running';
   el.resumeAudio.hidden=active;
   labelState(active?'En réception':'Audio suspendu');
   if(active)status(`Microphone et moteur audio actifs (${Math.round(c.sampleRate)} Hz). Recherche de synchro NAVTEX : laisser passer une transmission complète.`);
   else status(`Microphone accessible, mais moteur audio ${c.state}. Appuyer sur « Activer audio » ; garder l’application au premier plan.`,true);
 },450);
}
// Ouverture du micro comme le WEFAX : périphérique choisi exigé, repli sur l'entrée par défaut s'il n'existe plus.
async function openAudioInput(){
 const options={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}};
 if(el.device.value)options.deviceId={exact:el.device.value};
 try{return{stream:await navigator.mediaDevices.getUserMedia({audio:options,video:false}),fallback:false};}
 catch(err){
   if(!['NotFoundError','OverconstrainedError'].includes(err.name))throw err;
   return{stream:await navigator.mediaDevices.getUserMedia({audio:true,video:false}),fallback:true};
 }
}
async function start(){
 if(starting){diag('Recevoir touché pendant le démarrage : ignoré');return;}
 if(running||readingFile){diag(`Recevoir ignoré : ${running?'réception déjà active':'lecture de fichier en cours'}`);return;}
 resetUI();const requestId=++session,t0=performance.now();
 const own={ctx:null,stream:null,source:null,node:null,script:null};
 starting=own;updateControls();labelState('Connexion…');status('Démarrage : accès au microphone…');
 diag(`Recevoir : démarrage n° ${requestId}`);
 try{
   if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Capture micro indisponible : ouvrir le site en HTTPS (pas HTTP).');
   const AudioCtor=window.AudioContext||window.webkitAudioContext;
   if(!AudioCtor)throw new Error('Web Audio indisponible dans ce navigateur.');
   // IMPORTANT : ces deux appels restent synchrones dans le geste utilisateur (comme le WEFAX).
   own.ctx=new AudioCtor();
   const unlock=own.ctx.resume();
   unlock?.catch(()=>{});   // diagnostiqué ensuite sans attente infinie
   diag(`AudioContext : ${own.ctx.sampleRate} Hz, état ${own.ctx.state}`);
   const {stream:st,fallback}=await openAudioInput();own.stream=st;
   if(fallback)el.device.value='';
   const tr=own.stream.getAudioTracks()[0];diag(`Micro autorisé en ${Math.round(performance.now()-t0)} ms${fallback?' (repli entrée par défaut)':''} : « ${tr?.label||'?'} », réglages ${JSON.stringify(tr?.getSettings?.()||{})}`);
   if(requestId!==session)throw new Error('annulé');
   getWorker().postMessage({type:'start',requestId,rate:own.ctx.sampleRate,centerHz:el.center.value});
   let useLegacy=!window.AudioWorkletNode||!own.ctx.audioWorklet;
   if(!useLegacy){
     try{
       await own.ctx.audioWorklet.addModule('./navtex-audio-worklet.js?v=navtex-v02h');
       own.node=new AudioWorkletNode(own.ctx,'navtex-audio',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
       own.node.port.onmessage=e=>{if(e.data.type==='audio'&&requestId===session)sendPcm(e.data.samples,e.data.frame);};
     }catch(err){diag('AudioWorklet indisponible, repli ScriptProcessor : '+(err?.message||err));try{own.node?.disconnect();}catch(_){}own.node=null;useLegacy=true;}
   }
   if(useLegacy){
     own.script=own.ctx.createScriptProcessor(4096,1,1);
     own.script.onaudioprocess=e=>{e.outputBuffer.getChannelData(0).fill(0);if(requestId!==session)return;sendPcm(new Float32Array(e.inputBuffer.getChannelData(0)));};
   }
   if(requestId!==session)throw new Error('annulé');
   own.source=own.ctx.createMediaStreamSource(own.stream);
   const proc=own.node||own.script;
   own.source.connect(proc);
   proc.connect(own.ctx.destination);   // sortie 100 % silencieuse (comme le WEFAX)
   if(tuning){tuning.setManual(el.center.value);tuning.setLock(null);if(el.tuningShow.checked){tuning.attach(own.ctx,own.source);el.tuningWrap.hidden=false;}}
   ({ctx,stream,source}=own);mute=null;audioNode=own.node;scriptNode=own.script;
   rx=newRx();receivingSamples=0;firstAudioAt=0;running=true;captureStartedAt=Date.now();starting=null;
   awake.start();updateControls();
   diag(`Réception lancée en ${Math.round(performance.now()-t0)} ms (audio ${ctx.state}, ${useLegacy?'ScriptProcessor':'AudioWorklet'})`);
   const context=ctx;
   context.onstatechange=()=>{
     if(ctx!==context||!running)return;
     diag(`Audio : état ${context.state} après ${Math.round(performance.now()-t0)} ms`);
     const active=context.state==='running';
     el.resumeAudio.hidden=active;
     labelState(active?'En réception':'Audio suspendu');
     if(active)status('Microphone actif. Recherche de synchro NAVTEX : laisser passer une transmission complète.');
     else status(`Moteur audio ${context.state}. Appuyer sur « Activer audio ».`,true);
   };
   if(context.state!=='running'){
     el.resumeAudio.hidden=false;
     labelState('Activation audio…');
     status('Microphone ouvert. Si le niveau ne bouge pas, appuyer sur « Activer audio ».');
     tryResumeAudio();
   }else{
     labelState('En réception');
     status(`Microphone ouvert (${Math.round(context.sampleRate)} Hz), moteur ${useLegacy?'compatibilité':'AudioWorklet'} actif. Recherche de synchro NAVTEX : laisser passer une transmission complète.`);
   }
   await listDevices();
 }catch(err){
   const cancelled=err?.message==='annulé';
   try{own.node&&(own.node.port.onmessage=null,own.node.disconnect());own.script&&own.script.disconnect();own.source&&own.source.disconnect();}catch(_){}
   own.stream?.getTracks().forEach(t=>t.stop());try{await own.ctx?.close();}catch(_){}
   if(starting===own)starting=null;
   diag(cancelled?'Démarrage annulé (Arrêter)':'ERREUR démarrage : '+(err?.message||String(err)));
   if(!cancelled){running=false;labelState('Erreur');status('Impossible de démarrer l’écoute : '+(err?.message||String(err))+(err?.name?` (${err.name})`:''),true);}
   updateControls();
 }
}
async function listDevices(){
 try{
   const list=await navigator.mediaDevices.enumerateDevices();
   const old=el.device.value;
   const actual=list.filter(x=>x.kind==='audioinput');
   el.device.replaceChildren(new Option('Périphérique par défaut',''));
   for(const device of actual)el.device.append(new Option(device.label||'Microphone '+(el.device.length),device.deviceId));
   if(actual.some(x=>x.deviceId===old))el.device.value=old;
 }catch(_){}
}
function parseWav(buffer){
 const v=new DataView(buffer);
 if(v.byteLength<44||v.getUint32(0,false)!==0x52494646||v.getUint32(8,false)!==0x57415645)return null;
 let pos=12,fmt=0,channels=0,rate=0,bits=0,start=-1,size=0;
 while(pos+8<=v.byteLength){
   const tag=v.getUint32(pos,false),len=v.getUint32(pos+4,true);pos+=8;
   if(tag===0x666d7420&&len>=16){fmt=v.getUint16(pos,true);channels=v.getUint16(pos+2,true);rate=v.getUint32(pos+4,true);bits=v.getUint16(pos+14,true);}
   if(tag===0x64617461){start=pos;size=Math.min(len,v.byteLength-pos);break;}
   pos+=len+(len&1);
 }
 if(start<0||rate<=0||!channels||!(fmt===1||fmt===3))return null;
 if(fmt===3&&bits!==32)return null;
 if(fmt===1&&![8,16,24,32].includes(bits))return null;
 const bytes=bits/8,frames=Math.floor(size/(bytes*channels));
 const out=new Float32Array(frames);
 for(let i=0;i<frames;i++){
   let sum=0;for(let c=0;c<channels;c++){
     const o=start+(i*channels+c)*bytes;
     if(fmt===3)sum+=v.getFloat32(o,true);
     else if(bits===8)sum+=(v.getUint8(o)-128)/128;
     else if(bits===16)sum+=v.getInt16(o,true)/32768;
     else if(bits===24){let z=v.getUint8(o)|v.getUint8(o+1)<<8|v.getUint8(o+2)<<16;if(z&0x800000)z-=0x1000000;sum+=z/8388608;}
     else sum+=v.getInt32(o,true)/2147483648;
   }
   out[i]=sum/channels;
 }
 return {samples:out,rate};
}
async function decodeBuffer(arrayBuffer){
 const wav=parseWav(arrayBuffer);if(wav)return wav;
 const temp=new AudioContext();
 try{const audio=await temp.decodeAudioData(arrayBuffer);const out=new Float32Array(audio.length);for(let c=0;c<audio.numberOfChannels;c++){
   const data=audio.getChannelData(c);for(let i=0;i<out.length;i++)out[i]+=data[i]/audio.numberOfChannels;
 }return {samples:out,rate:audio.sampleRate};}
 finally{await temp.close();}
}
async function loadFile(fileOrUrl){
 if(running||readingFile){el.fileStatus.textContent='Arrête d’abord la réception en cours.';return;}
 resetUI();readingFile=true;const id=++session;
 updateControls();labelState('Lecture WAV');
 try{
   el.fileStatus.textContent='Chargement de l’enregistrement…';status('Chargement du WAV…');
   const buffer=typeof fileOrUrl==='string'?await fetch(fileOrUrl).then(r=>{if(!r.ok)throw new Error('WAV inaccessible (HTTP '+r.status+')');return r.arrayBuffer();}):await fileOrUrl.arrayBuffer();
   if(id!==session)return;
   const {samples,rate}=await decodeBuffer(buffer);
   if(id!==session)return;
   el.fileStatus.textContent=`Audio disponible : ${(samples.length/rate).toFixed(1)} s · ${rate} Hz. Décodage…`;
   status('Décodage du signal NAVTEX réel en cours…');
   el.settingsDialog.close(); // Résultats visibles : ne pas les cacher derrière les réglages.
   getWorker().postMessage({type:'file',requestId:id,samples,rate,centerHz:el.center.value},[samples.buffer]);
 }catch(err){finishFile();status('Impossible de décoder ce fichier : '+(err.message||err),true);el.fileStatus.textContent=err.message||String(err);}
}
function finishFile(){readingFile=false;updateControls();labelState('Prêt');}
// ------------------------------------------------------------------ exports de diagnostic (V0.2b)
function saveBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
const stamp=()=>new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
function exportDiag(){
 const head=[`HFtools NAVTEX ${NAVTEX_VERSION} — diagnostic ${new Date().toISOString()}`,`Navigateur : ${navigator.userAgent}`,
   `État : ${running?'réception':readingFile?'lecture de fichier':starting?'démarrage':'arrêté'} · audio ${ctx?.state||'—'} ${ctx?.sampleRate||''} Hz · tonalité réglée ${el.center.value}`,
   `Affichage : synchro ${el.syncState.textContent}, BF ${el.tone.textContent}, FEC ${el.clockState.textContent}, messages ${foundMessages.length}`,
   rx?`Continuité de l'audio : ${rx.blocks} blocs, ${rx.gaps} trou(s), ${rx.gapSamples} échantillons manquants`:'',
   '','--- Journal ---',...diagLog,'','--- Dernier texte décodé ---',latestPreview||'(aucun)'];
 saveBlob(new Blob([head.filter(x=>x!==null).join('\n')+'\n'],{type:'text/plain;charset=utf-8'}),`HFtools_NAVTEX_diagnostic_${stamp()}.txt`);
 el.diagStatus.textContent='Diagnostic exporté.';
}
function onWav(data){
 if(!data.buffer||data.seconds<1){el.diagStatus.textContent='Aucun audio reçu pour l’instant.';return;}
 saveBlob(new Blob([data.buffer],{type:'audio/wav'}),`HFtools_NAVTEX_audio_${stamp()}.wav`);
 el.diagStatus.textContent=`Audio exporté : ${data.seconds.toFixed(0)} s à 8 kHz, tel que le décodeur l’a reçu.`;
}
function downloadText(){
 if(!foundMessages.length&&!latestPreview)return;
 const content=foundMessages.length?foundMessages.map(m=>m.text).join('\n\n---\n\n'):latestPreview;
 const url=URL.createObjectURL(new Blob(['HFtools NAVTEX — laboratoire v0.1\nFichiers d’archives : ne pas utiliser pour naviguer.\n\n'+content],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='HFtools_NAVTEX_'+new Date().toISOString().slice(0,10)+'.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500);
}
function configureNavigation(){
 // Menu de secours identique au menu commun si hftools-menu.js n'est pas chargé.
 const modes=[
   {label:'WEFAX',hint:'Fax météo HF',href:'../wefax/'},
   {label:'NAVTEX',hint:'Messages maritimes',active:true},
   {label:'SSTV',hint:'Images radio',href:'../sstv/'},
   {label:'FT8',hint:'Trames numériques',href:'../ft8/'}
 ];
 async function leave(href){if(running||readingFile){if(!confirm('Arrêter la réception et quitter NAVTEX ?'))return;await stop({notify:false});}location.assign(href);}
 for(const m of modes){const button=document.createElement('button');button.type='button';button.className='mode-entry'+(m.active?' active':'');button.disabled=!!m.disabled;
 const title=document.createElement('strong');title.textContent=m.label;const sub=document.createElement('small');sub.textContent=m.hint;button.append(title,sub);
 button.addEventListener('click',()=>{el.modeDialog.close();if(m.href)void leave(m.href);});$('modeList').append(button);}
 el.modeToggle.addEventListener('click',()=>el.modeDialog.showModal());el.modeClose.addEventListener('click',()=>el.modeDialog.close());el.modeDialog.addEventListener('click',e=>{if(e.target===el.modeDialog)el.modeDialog.close();});
 $('homeLink').addEventListener('click',e=>{e.preventDefault();void leave('../');});
 const full=$('fullscreenToggle');full.addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(_){status('Plein écran indisponible dans ce navigateur.');}});
}
el.start.addEventListener('click',()=>void start());
el.resumeAudio.addEventListener('click',tryResumeAudio);
el.center.addEventListener('change',()=>tuning?.setManual(el.center.value));
el.tuningShow.addEventListener('change',()=>{
 if(!tuning)return;
 if(!el.tuningShow.checked){tuning.detach();el.tuningWrap.hidden=true;}
 else if(running&&ctx&&source){tuning.attach(ctx,source);el.tuningWrap.hidden=false;}
});
el.diagExport.addEventListener('click',exportDiag);
el.wavExport.addEventListener('click',()=>{el.diagStatus.textContent='Préparation de l’audio…';getWorker().postMessage({type:'wav',requestId:session});});el.stop.addEventListener('click',()=>void stop());el.save.addEventListener('click',downloadText);
el.settingsToggle.addEventListener('click',()=>el.settingsDialog.showModal());el.settingsClose.addEventListener('click',()=>el.settingsDialog.close());
el.settingsDialog.addEventListener('click',e=>{if(e.target===el.settingsDialog)el.settingsDialog.close();});
el.permissions.addEventListener('click',async()=>{try{const s=await navigator.mediaDevices.getUserMedia({audio:true});s.getTracks().forEach(t=>t.stop());await listDevices();el.fileStatus.textContent='Microphone autorisé. Choisir « Recevoir » pour commencer.';}catch(e){el.fileStatus.textContent='Microphone refusé : '+(e?.message||e);}});
el.decodeFile.addEventListener('click',()=>{if(!el.file.files?.[0]){el.fileStatus.textContent='Choisis d’abord un fichier audio.';return;}void loadFile(el.file.files[0]);});
el.demo.addEventListener('click',()=>void loadFile('./navtex_reference_SA97_80s.wav'));
window.addEventListener('pagehide',()=>{diag('Page masquée ou quittée (pagehide)');if(running||readingFile||starting)void stop({notify:false});});
window.addEventListener('pageshow',e=>{if(e.persisted)diag('Retour sur la page (cache de navigation)');updateControls();});
document.addEventListener('visibilitychange',()=>diag('Page '+(document.visibilityState==='visible'?'visible':'masquée')));
window.addEventListener('error',e=>diag('ERREUR JavaScript : '+e.message));
diag(`NAVTEX ${NAVTEX_VERSION} chargé · ${navigator.userAgent}`);
// Contrat de navigation du menu commun HFtools, sans intervention sur le moteur NAVTEX.
// Le menu effectue la confirmation utilisateur ; nous declarons l'etat puis attendons l'arret.
document.addEventListener('hftools:query', event => {
  if(running || readingFile) event.detail.running = true;
});
document.addEventListener('hftools:leave', event => {
  if(running || readingFile) event.detail.wait.push(stop({notify:false}));
});
configureNavigation();updateControls();
// Cette option est un diagnostic local, inactif en utilisation normale.
if(new URLSearchParams(location.search).has('selftest')){
 window.setTimeout(()=>{void loadFile('./navtex_reference_SA97_80s.wav');},150);
}

window.__NAVTEX_UI_READY__ = true;


// F5PGP RADIO SDR V0.4 — adaptateur PCM ajouté UNIQUEMENT dans la copie laboratoire.
// Aucun changement à NavtexStream, au worker ou aux réglages de décodage.
const navSdrMode=new URLSearchParams(location.search).get('source')==='f5pgp';
if(navSdrMode){
  const btn=$('sdrStart');btn.hidden=false;el.start.hidden=true;
  const name=document.querySelector('.meter-wrap span');if(name)name.textContent='Audio SDR';
  let active=false,rate=0,pending=[],pick=null,last=0,packets=0,firstHd=0;
  function resetSdr(){active=false;rate=0;pending=[];if(pick!==null)clearTimeout(pick);pick=null;btn.disabled=false;btn.textContent='▶ Décoder le SDR';}
  btn.addEventListener('click',()=>{
    if(active||running||readingFile||starting)return;
    active=true;rate=0;pending=[];packets=0;last=Date.now();firstHd=0;
    btn.disabled=true;btn.textContent='⏳ Attente PCM';
    ++session;running=true;resetUI();rx=newRx();receivingSamples=0;firstAudioAt=0;
    captureStartedAt=Date.now();
    updateControls();labelState('SDR');status('NAVTEX : démarré, attente d’audio numérique (sans microphone).');
  });
  function initRate(){
    if(!active||rate)return;
    if(pick!==null)clearTimeout(pick);pick=null;
    rate=pending.some(b=>b.rate===48000)?48000:12000;
    // La cadence du SDR est connue : le moteur reçoit directement le PCM.
    ctx={sampleRate:rate,state:'running',close:async()=>{}};
    getWorker().postMessage({type:'start',requestId:session,rate,centerHz:el.center.value});
    btn.textContent='● PCM reçu';
    for(const entry of pending)if(entry.rate===rate)sendPcm(entry.pcm);
    pending=[];
    status('NAVTEX : PCM SDR '+rate+' Hz reçu · recherche SITOR-B.');
  }
  el.stop.addEventListener('click',resetSdr);
  window.addEventListener('message',ev=>{
    if(ev.source!==parent||ev.origin!==location.origin||!ev.data)return;
    const data=ev.data;
    if(data.type==='F5PGP_HFTOOLS_NAVTEX_CONFIG_V1'&&!active&&!running){if(['auto','1000','1500','1700'].includes(String(data.center)))el.center.value=String(data.center);return;}
    if(data.type==='F5PGP_HFTOOLS_CLOSE_V1'){resetSdr();void stop({notify:false});return;}
    if(data.type!=='F5PGP_HFTOOLS_PCM_V1'||!active||!(data.pcm instanceof ArrayBuffer))return;
    const sr=Number(data.sampleRate);if(sr!==12000&&sr!==48000)return;
    last=Date.now();packets++;
    const pcm=new Float32Array(data.pcm);
    if(!rate){pending.push({pcm,rate:sr});if(pending.length===1)pick=setTimeout(initRate,600);if(pending.length>140)initRate();return;}
    if(sr===rate)sendPcm(pcm);
  });
  parent.postMessage({type:'F5PGP_HFTOOLS_READY_V1'},location.origin);
  window.F5PGP_SDR_LAB_STATUS=()=>({active,rate,packets,receivedSamples:receivingSamples,messages:foundMessages.length});
  setInterval(()=>{if(active&&Date.now()-last>4500)status('NAVTEX : aucun PCM SDR depuis 4 s · vérifier la connexion.');},2200);
}
