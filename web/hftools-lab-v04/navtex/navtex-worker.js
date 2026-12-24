// HFtools NAVTEX — worker. V0.2 : décodage continu (NavtexStream) pour le micro comme pour les fichiers.
// V0.2b : journal des événements du décodeur et export des 2 dernières minutes d'audio (diagnostic).
// Messages échangés avec navtex-app.js : start / audio / file / stop / wav → ready / result / progress / finished / error / wav.
import {NavtexStream} from './navtex-core.js?v=navtex-v02h';

const TICK_SECONDS=2;                    // compte rendu à l'interface toutes les 2 s d'audio
let current=0, sampleRate=48000, stream=null, lastStream=null, total=0, nextReport=TICK_SECONDS, fileBusy=false, center='auto', sentEvents=0;
function report(requestId,isFile){
 const st=stream.status(), messages=stream.collect(), ev=stream.events, events=ev.slice(Math.max(0,sentEvents-(stream.eventBase||0)));
 sentEvents=(stream.eventBase||0)+ev.length;
 postMessage({type:'result',requestId,isFile,found:st.found,centerHz:st.centerHz,valid:st.valid,match:st.match,
   preview:stream.text.slice(-5000),messages:messages.slice(-60),position:total/sampleRate,events,
   stats:{...stream.stats}});
}
function newStream(rate){stream=new NavtexStream(rate,{centerHz:center});lastStream=stream;sentEvents=0;}
function receive(chunk,id){
 if(id!==current||fileBusy||!stream)return;
 try{
   stream.push(chunk);total+=chunk.length;
   if(total/sampleRate>=nextReport){nextReport=total/sampleRate+TICK_SECONDS;report(id,false);}
 }catch(error){postMessage({type:'error',requestId:id,detail:String(error)});}
}
async function analyzeFile(samples,rate,id){
 fileBusy=true;sampleRate=rate;total=0;
 const duration=samples.length/rate, block=Math.round(rate*5), count=Math.ceil(samples.length/block);
 try{
   newStream(rate);
   for(let i=0;i<count;i++){
     if(id!==current)return;
     const part=samples.subarray(i*block,Math.min(samples.length,(i+1)*block));
     stream.push(part);total+=part.length;
     if(i===count-1)stream.flush();
     if(i%3===2||i===count-1)report(id,true);
     postMessage({type:'progress',requestId:id,completed:i+1,total:count});
     await new Promise(resolve=>setTimeout(resolve,0));
   }
   if(id===current)postMessage({type:'finished',requestId:id,messages:stream.collect(),duration});
 }catch(error){postMessage({type:'error',requestId:id,detail:String(error)});}finally{fileBusy=false;}
}
function wavFile(x,fs){
 const n=x.length,b=new ArrayBuffer(44+2*n),v=new DataView(b),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 w(0,'RIFF');v.setUint32(4,36+2*n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,fs,true);v.setUint32(28,2*fs,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,2*n,true);
 for(let i=0;i<n;i++)v.setInt16(44+2*i,Math.max(-32768,Math.min(32767,Math.round(x[i]*32767))),true);
 return b;
}
globalThis.onmessage=({data})=>{
 const {type,requestId}=data;
 if(type==='start'){
   current=requestId;fileBusy=false;sampleRate=data.rate;center=data.centerHz??'auto';total=0;nextReport=TICK_SECONDS;
   try{newStream(sampleRate);postMessage({type:'ready',requestId});}
   catch(error){stream=null;postMessage({type:'error',requestId,detail:String(error)});}
 }else if(type==='audio')receive(data.samples,requestId);
 else if(type==='file'){
   current=requestId;center=data.centerHz??'auto';
   void analyzeFile(data.samples,data.rate,requestId);
 }else if(type==='stop'){
   current=requestId;fileBusy=false;stream=null;
 }else if(type==='wav'){
   // Disponible aussi après « Arrêter » : dernier flux reçu (micro ou fichier), tel que le décodeur l'a vu, à 8 kHz.
   const x=lastStream?lastStream.recording():new Float32Array(0), buffer=wavFile(x,8000);
   postMessage({type:'wav',requestId,buffer,seconds:x.length/8000,stats:lastStream?{...lastStream.stats}:null,
     events:lastStream?lastStream.events.slice(-100):[]},[buffer]);
 }
};
