// Raw PCM blocks forwarded to the local SSTV laboratory, no audio processing.
class SstvMicWorklet extends AudioWorkletProcessor {
  constructor(){super();this.buf=new Float32Array(4096);this.n=0;}
  process(inputs,outputs){
    const input=inputs[0]; const data=input?.[0];
    if (data){
      for(let i=0;i<data.length;i++){
        this.buf[this.n++]=data[i];
        if(this.n===this.buf.length){this.port.postMessage(this.buf,[this.buf.buffer]);this.buf=new Float32Array(4096);this.n=0;}
      }
    }
    for(const output of outputs)for(const ch of output)ch.fill(0);
    return true;
  }
}
registerProcessor('hftools-sstv-microphone',SstvMicWorklet);
