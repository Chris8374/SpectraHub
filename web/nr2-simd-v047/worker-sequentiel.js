'use strict';
// Streaming WDSP Standard: the same 48 kHz, 256-sample ABI as NR Lab V0.2.
// Each module owns independent neural state and FFTW buffers.
const engineBase = new URL('./', self.location.href);
let engines=[], rate=0, carry=new Float64Array(256), fill=0, history=new Float64Array(24), hp=0;
let busy=false, ready=false, startupSkip=0;
// Diagnostic V1 : compteurs cumulés et horodatages absolus (aucun effet sur l'audio).
let inTotal=0, outTotal=0;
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
  // Causal 4x polyphase interpolation: preserves history across packet boundaries.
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
async function init(msg){
  if(busy||ready)throw Error('Initialisation répétée');busy=true;
  rate=msg.rate;if(rate!==12000&&rate!==48000)throw Error('Fréquence PCM non prise en charge : '+rate);
  if(msg.passes!==1&&msg.passes!==2)throw Error('Nombre de passages invalide');
  importScripts(new URL('moteur.js',engineBase).href,new URL('wdsp.js',engineBase).href);
  let delay=0;
  for(let i=0;i<msg.passes;i++){
    postMessage({type:'status',text:'Initialisation WDSP '+(i+1)+'/'+msg.passes});
    const m=await createWDSP({locateFile:p=>WDSP_FILE(p,engineBase)});
    const d=m._nr_init(-25);if(d<0)throw Error('Initialisation WDSP : '+d);
    engines.push({m,ptr:m._nr_buffer()/8});delay+=d;
  }
  // Drop the initial algorithmic/resampler delay once, not at each packet.
  startupSkip=delay+(rate===12000?44:0);
  ready=true;busy=false;postMessage({type:'ready',delay:startupSkip/48,engine:WDSP_SIMD?'simd':'scalaire'});
}
function process(msg){
  if(!ready)throw Error('Moteur non prêt');
  const t=performance.now(), t0=performance.timeOrigin+t, input=resample(new Float32Array(msg.pcm));
  const output=new Float32Array(Math.floor((fill+input.length)/256)*256);
  let pos=0, out=0;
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
  const skip=Math.min(startupSkip,output.length);startupSkip-=skip;
  const usable=skip?output.slice(skip):output;
  inTotal+=input.length;outTotal+=usable.length;
  const t1=performance.now();
  postMessage({type:'audio',id:msg.id,pcm:usable.buffer,ms:t1-t,inputMs:input.length/48,t0,t1:performance.timeOrigin+t1,inTotal,outTotal},[usable.buffer]);
}
self.onmessage=async({data})=>{try{if(data.type==='init')await init(data);else if(data.type==='pcm')process(data);}catch(e){postMessage({type:'error',text:String(e)});}};
