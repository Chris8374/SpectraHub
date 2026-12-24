// HFtools FT8 local microphone capture. Quiet output; no signal retransmission.
class FT8Capture extends AudioWorkletProcessor {
  constructor(){super();this.out=new Float32Array(4096);this.used=0;this.first=0;}
  process(inputs,outputs){
    const dst=outputs[0]?.[0];if(dst)dst.fill(0);
    const input=inputs[0],a=input?.[0];if(!a)return true;
    const b=input[1];let i=0;
    while(i<a.length){
      if(this.used===0)this.first=currentFrame+i;
      const n=Math.min(a.length-i,4096-this.used);
      for(let k=0;k<n;k++)this.out[this.used+k]=b?(a[i+k]+b[i+k])/2:a[i+k];
      this.used+=n;i+=n;
      if(this.used===4096){const samples=this.out;this.port.postMessage({firstFrame:this.first,samples},[samples.buffer]);this.out=new Float32Array(4096);this.used=0;}
    }return true;
  }
}
registerProcessor('ft8-capture',FT8Capture);
