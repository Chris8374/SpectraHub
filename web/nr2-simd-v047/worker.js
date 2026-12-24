'use strict';
// EXPÉRIMENTAL — WDSP Standard, NR2 sur deux workers. Même ABI, mêmes réglages et mêmes modules que nr-live-v01.
// NR1 : une passe, dans ce worker. NR2 : passe 1 ici, passe 2 dans un second exemplaire de ce même fichier.
// Contrat conservé pour la page : un seul message « audio » par paquet « pcm », dans l'ordre, avec
//   id, pcm, ms, inputMs, t0, t1, inTotal, outTotal   (voir RAPPORT.md pour leur sens exact).
// Champs ajoutés, purement informatifs : ms1, ms2, queueMs, parallel.
const engineBase = new URL('./', self.location.href);
const PART=1024;                                 // à 48 kHz : la passe 2 commence sans attendre la fin du paquet
const CHILD_TIMEOUT_MS = 12000;                  // SpectraHub abandonne une initialisation à 20 s
let engines=[], rate=0, carry=new Float64Array(256), fill=0, history=new Float64Array(24), hp=0;
let busy=false, ready=false, failed=false, startupSkip=0;
let inTotal=0, outTotal=0;                       // échantillons à 48 kHz, cumulés
let child=null;                                  // worker de la passe 2, vu du premier
let isChild=false;                               // vrai dans ce worker
const absolute=()=>performance.timeOrigin+performance.now();
const taps=Array.from({length:4},(_,phase)=>{
  const a=Float64Array.from({length:24},(_,j)=>{
    const x=j-11+phase/4;
    const sinc=x===0?0.9:Math.sin(Math.PI*0.9*x)/(Math.PI*x);
    const win=0.5-0.5*Math.cos(2*Math.PI*j/23);
    return sinc*win;
  });
  const sum=a.reduce((s,v)=>s+v,0);return a.map(v=>v/sum);
});
function resample(x){
  if(rate===48000)return x;
  const y=new Float64Array(x.length*4);
  for(let n=0;n<x.length;n++){
    history[hp]=x[n];
    for(let p=0;p<4;p++){
      let v=0;for(let j=0;j<24;j++)v+=history[(hp-j+24)%24]*taps[p][j];
      y[n*4+p]=v;
    }
    hp=(hp+1)%24;
  }return y;
}
function fail(e){                                // une seule erreur est signalée, puis plus rien ne sort
  if(failed)return;failed=true;
  if(child){child.terminate();child=null;}
  postMessage({type:'error',text:String(e)});
}

// ---------- démarrage ----------
async function addEngine(){
  const m=await createWDSP({locateFile:p=>WDSP_FILE(p,engineBase)});
  const d=m._nr_init(-25);if(d<0)throw Error('Initialisation WDSP : '+d);
  engines.push({m,ptr:m._nr_buffer()/8});return d;
}
function startChild(){
  return new Promise((resolve,reject)=>{
    let w,timer;const give=e=>{clearTimeout(timer);if(w)w.terminate();reject(e);};
    try{w=new Worker(self.location.href);}catch(e){reject(e);return;}
    timer=setTimeout(()=>give(Error('seconde passe : délai dépassé')),CHILD_TIMEOUT_MS);
    w.onerror=e=>{e.preventDefault?.();give(Error(e.message||'second worker indisponible'));};
    w.onmessage=({data:d})=>{
      if(d.type==='error')give(Error(d.text));
      else if(d.type==='child-ready'){clearTimeout(timer);resolve({w,delay:d.delay});}
    };
    w.postMessage({type:'child-init'});
  });
}
async function init(msg){
  if(busy||ready)throw Error('Initialisation répétée');busy=true;
  rate=msg.rate;if(rate!==12000&&rate!==48000)throw Error('Fréquence PCM non prise en charge : '+rate);
  if(msg.passes!==1&&msg.passes!==2)throw Error('Nombre de passages invalide');
  importScripts(new URL('moteur.js',engineBase).href,new URL('wdsp.js',engineBase).href);
  postMessage({type:'status',text:'Initialisation WDSP'+(msg.passes===2?' (2 passes)':'')});
  // Les deux passes démarrent ensemble ; si la seconde échoue, on revient au calcul séquentiel.
  const second=msg.passes===2&&typeof Worker==='function'?startChild().catch(()=>null):Promise.resolve(null);
  let delay;
  try{delay=await addEngine();}catch(e){second.then(s=>s&&s.w.terminate());throw e;}
  const s=await second;
  startupSkip=delay+(rate===12000?44:0);
  if(s){
    child=s.w;child.onerror=e=>{e.preventDefault?.();fail(Error('Seconde passe : '+(e.message||'erreur')));};
    child.onmessageerror=()=>fail(Error('Seconde passe : message illisible'));
    child.onmessage=({data:d})=>{
      if(failed)return;
      if(d.type==='error'){fail(d.text);return;}
      postMessage(d,[d.pcm]);                    // résultat final : simple relais
    };
    // Le retard des deux passes est retiré une seule fois, en sortie : le découpage en blocs de 256 reste identique.
    child.postMessage({type:'child-skip',n:startupSkip});
    delay=s.delay;
  }else if(msg.passes===2){delay=await addEngine();startupSkip+=delay;delay=0;}
  else delay=0;
  const total=startupSkip+delay;if(child)startupSkip=0;
  ready=true;busy=false;postMessage({type:'ready',delay:total/48,parallel:!!child,engine:WDSP_SIMD?'simd':'scalaire'});
}

// ---------- traitement ----------
function run(input,Out){                         // blocs de 256 ; le reste attend dans carry
  const output=new Out(Math.floor((fill+input.length)/256)*256);
  let pos=0,out=0;
  while(pos<input.length){
    const n=Math.min(256-fill,input.length-pos);
    carry.set(input.subarray(pos,pos+n),fill);pos+=n;fill+=n;
    if(fill===256){
      let block=carry;
      for(const {m,ptr} of engines){
        m.HEAPF64.set(block,ptr);m._nr_process();block=m.HEAPF64.subarray(ptr,ptr+256);
      }
      for(let j=0;j<256;j++){
        const v=block[j];if(!Number.isFinite(v))throw Error('Sortie WDSP non finie');output[out++]=v;
      }
      fill=0;
    }
  }
  return output;
}
function trim(output){
  const skip=Math.min(startupSkip,output.length);startupSkip-=skip;
  const usable=skip?output.slice(skip):output;outTotal+=usable.length;return usable;
}
function process(msg){
  if(!ready)throw Error('Moteur non prêt');
  const t0=absolute(),a=performance.now(),input=resample(new Float32Array(msg.pcm));
  const inputMs=input.length/48;
  inTotal+=input.length;                         // tout ce qui est entré, reste du tampon de 256 compris
  if(child){
    for(let p=0;p+PART<input.length;p+=PART){     // 64 bits entre les passes, comme dans la version séquentielle
      const part=run(input.subarray(p,p+PART),Float64Array);
      child.postMessage({type:'child-part',pcm:part.buffer},[part.buffer]);
    }
    const last=run(input.subarray(Math.max(0,Math.ceil(input.length/PART)-1)*PART),Float64Array);
    child.postMessage({type:'child-pcm',id:msg.id,pcm:last.buffer,inputMs,t0,inTotal,ms1:performance.now()-a,sent:absolute()},[last.buffer]);
    return;
  }
  const usable=trim(run(input,Float32Array)),ms=performance.now()-a;
  postMessage({type:'audio',id:msg.id,pcm:usable.buffer,ms,inputMs,t0,t1:absolute(),inTotal,outTotal,ms1:ms,ms2:0,queueMs:0,parallel:false},[usable.buffer]);
}
// Dans le second worker : les compteurs d'entrée sont ceux du premier, transmis avec le paquet.
let parts=[],partsMs=0;
function part(msg){
  const a=performance.now(),usable=trim(run(new Float64Array(msg.pcm),Float32Array));
  if(usable.length)parts.push(usable);partsMs+=performance.now()-a;
}
function processChild(msg){
  const queueMs=Math.max(0,absolute()-msg.sent);
  part(msg);
  let usable=parts.length===1?parts[0]:new Float32Array(parts.reduce((n,p)=>n+p.length,0));
  if(parts.length!==1){let n=0;for(const p of parts){usable.set(p,n);n+=p.length;}}
  const ms2=partsMs;parts=[];partsMs=0;
  if(usable.buffer.byteLength!==usable.byteLength)usable=usable.slice();
  postMessage({type:'audio',id:msg.id,pcm:usable.buffer,ms:msg.ms1+ms2,inputMs:msg.inputMs,t0:msg.t0,t1:absolute(),
    inTotal:msg.inTotal,outTotal,ms1:msg.ms1,ms2,queueMs,parallel:true},[usable.buffer]);
}
self.onmessage=async({data})=>{
  if(failed)return;
  try{
    if(data.type==='pcm')process(data);
    else if(data.type==='init')await init(data);
    else if(data.type==='child-part'&&isChild)part(data);
    else if(data.type==='child-pcm'&&isChild)processChild(data);
    else if(data.type==='child-skip'&&isChild)startupSkip+=data.n;
    else if(data.type==='child-init'&&!busy&&!ready){
      isChild=true;busy=true;rate=48000;importScripts(new URL('moteur.js',engineBase).href,new URL('wdsp.js',engineBase).href);
      startupSkip=await addEngine();ready=true;postMessage({type:'child-ready',delay:startupSkip});
    }
  }catch(e){fail(e);}
};
