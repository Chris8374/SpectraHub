// Capture audio seule : ne passe jamais par le serveur.
// V0.2b : chaque bloc porte le numéro de son premier échantillon (currentFrame), pour détecter les trous d'audio.
class NavtexAudioCapture extends AudioWorkletProcessor {
 constructor(){super();this.frames=new Float32Array(4096);this.used=0;this.first=0;}
 process(inputs,outputs){
   const first=inputs[0],audio=first&&first[0];
   if(audio){
     let off=0;
     while(off<audio.length){
       if(this.used===0)this.first=currentFrame+off;
       const n=Math.min(audio.length-off, this.frames.length-this.used);
       this.frames.set(audio.subarray(off,off+n),this.used);
       off+=n;this.used+=n;
       if(this.used===this.frames.length){
         this.port.postMessage({type:'audio',samples:this.frames,frame:this.first},[this.frames.buffer]);
         this.frames=new Float32Array(4096);this.used=0;
       }
     }
   }
   if(outputs[0]) for(const channel of outputs[0]) channel.fill(0);
   return true;
 }
}
registerProcessor('navtex-audio',NavtexAudioCapture);
