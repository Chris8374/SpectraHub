import {MODES,FmStream,FrequencySignal,detectVIS,SstvRaster,parseWav} from './sstv-core.mjs';
const $=id=>document.getElementById(id);
const ui={file:$('file'),mode:$('mode'),begin:$('begin'),offset:$('offset'),ppm:$('ppm'),msg:$('status'),meta:$('meta'),canvas:$('image'),progress:$('progress'),btnDecode:$('btnDecode'),btnMic:$('btnMic'),btnStop:$('btnStop'),btnPng:$('btnPng'),info:$('info'),wake:$('wake')};
for(const [key,m] of Object.entries(MODES))ui.mode.add(new Option(`${m.name} · VIS ${m.vis}`,key));
let fm=null,freqSignal=null,raster=null,head=null,source=null,ctx=null,stream=null,processor=null,recLive=false,token=0,lastDraw=0,wake=null,manual=false;
const g=ui.canvas.getContext('2d',{willReadFrequently:false});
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
 let mode=ui.mode.value;
 head=detectVIS(sig);
 if(mode==='auto'){
   if(!head||!head.mode){status('Aucun VIS valide reconnu. Choisir le mode et le départ manuel.');return false;}
   mode=head.mode;
 }
 const start=head?.mode===mode?head.imageStart:Number(ui.begin.value);
 if(!Number.isFinite(start)||start<0){status('Début image manuel invalide.');return false;}
 const off=head?.mode===mode?head.offset:Number(ui.offset.value||0);
 raster=new SstvRaster(sig,mode,start,off,imageOptions());
 ui.info.textContent=head?`VIS ${head.vis} · parité OK · décalage tonal estimé ${head.offset.toFixed(1)} Hz · début image ${head.imageStart.toFixed(3)} s`:'Aucune reconnaissance VIS : début/accord manuels';
 ui.canvas.width=raster.mode.w;ui.canvas.height=raster.mode.h;
 return true;
}
function renderNext(sig){
 if(!raster){
   if(!startRaster(sig))return false;
 }
 raster.sig=sig;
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
  fm=new FmStream(wav.sampleRate);
  ui.info.textContent=`WAV : ${wav.seconds.toFixed(1)} s, ${wav.sampleRate} Hz`;
  for await(const b of wav.blocks()){
   if(token!==current)return;
   fm.push(b.pcm);ui.progress.value=b.percent;
   if(b.percent%5===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  const sig=freqSignal=new FrequencySignal(fm);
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
async function stopMic(){
 recLive=false;
 if(processor){processor.port.onmessage=null;try{processor.disconnect();}catch{}processor=null;}
 if(source){try{source.disconnect();}catch{}source=null;}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
 if(ctx){try{await ctx.close();}catch{}ctx=null;}
 await releaseWake();ui.btnMic.disabled=false;ui.btnStop.disabled=true;
}
async function startMic(){
 if(!navigator.mediaDevices?.getUserMedia){status('Micro indisponible. HTTPS ou localhost requis.');return;}
 await stopMic();token++;head=null;raster=null;ui.canvas.style.display='none';$('empty').hidden=false;
 try{
  ui.btnMic.disabled=true;
  const audio={echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1}};const preferred=$('inputDevice')?.value;if(preferred)audio.deviceId={ideal:preferred};stream=await navigator.mediaDevices.getUserMedia({audio});
  ctx=new AudioContext();fm=new FmStream(ctx.sampleRate);freqSignal=new FrequencySignal(fm);source=ctx.createMediaStreamSource(stream);
  if(!ctx.audioWorklet)throw Error('AudioWorklet non disponible dans ce navigateur.');
  await ctx.audioWorklet.addModule('./sstv-worklet.js');
  processor=new AudioWorkletNode(ctx,'hftools-sstv-microphone');
  const mute=ctx.createGain();mute.gain.value=0;
  source.connect(processor);processor.connect(mute).connect(ctx.destination);
  recLive=true;ui.btnStop.disabled=false;ui.progress.value=0;status('Écoute active.');
  processor.port.onmessage=e=>{
   if(!recLive)return;
   fm.push(e.data);
   const now=performance.now();
   if(now-lastDraw<280)return;
   lastDraw=now;
   freqSignal.updateFrom(fm);
   const sig=freqSignal;
   if(!raster){
    const mode=ui.mode.value;
    head=detectVIS(sig);
    if(!head && mode==='auto'){
     status(`Écoute… recherche VIS · ${fm.seconds.toFixed(1)} s`);return;
    }
    if(!head && mode!=='auto' && fm.seconds<1.5){status('Écoute… attente de données.');return;}
    if(!startRaster(sig))return;
   }
   raster.sig=sig;
   if(raster.renderAvailable(200)){redraw();status(`Réception en direct : ${raster.lines}/${raster.mode.h} lignes.`);}
   if(raster.completed){status('Image complète. Réception arrêtée.');stopMic();}
  };
  await ctx.resume();await acquireWake();
  status('Écoute active : en attente du VIS SSTV…');
 }catch(e){await stopMic();status('Micro : '+e.message);console.error(e);}
}
ui.btnDecode.addEventListener('click',decodeFile);
ui.btnMic.addEventListener('click',startMic);
ui.btnStop.addEventListener('click',()=>{stopMic();status('Écoute arrêtée. Image conservée.');});
ui.btnPng.addEventListener('click',()=>{
 if(!raster)return;
 ui.canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`HFtools_SSTV_${raster.modeKey}_${Date.now()}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);},'image/png');
});
window.addEventListener('pagehide',()=>{if(recLive)stopMic();});
document.addEventListener('visibilitychange',()=>{if(recLive&&document.visibilityState==='visible'&&!wake)acquireWake();});

// SSTV-specific source list (UI only; no modification of the FM decoder).
async function listInputDevices(){
  if(!navigator.mediaDevices?.enumerateDevices)return;
  const sel=$('inputDevice'),chosen=sel.value;
  const entries=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput');
  sel.replaceChildren(new Option('Périphérique par défaut',''));
  entries.forEach((d,i)=>sel.add(new Option(d.label||`Entrée audio ${i+1}`,d.deviceId)));
  if([...sel.options].some(o=>o.value===chosen))sel.value=chosen;
}
$('refreshDevices')?.addEventListener('click',async()=>{
  try{
    const s=await navigator.mediaDevices.getUserMedia({audio:true});
    try{await listInputDevices();}finally{s.getTracks().forEach(t=>t.stop());}
  }catch(e){status('Autorisation microphone : '+e.message);}
});
listInputDevices().catch(()=>{});
