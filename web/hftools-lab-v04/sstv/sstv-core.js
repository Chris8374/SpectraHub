/* HFtools SSTV laboratory — independent implementation, 2026.
   No third-party source copied. All time values in milliseconds unless noted.
   Offline WAV and live microphone share the same demodulator and raster engine.
*/

export const MODES = Object.freeze({
  M1: { name: 'Martin M1', vis:44, w:320, h:256, rows:256, line:446.446,
    sync: {off:0, dur:4.862}, planes:[['G',5.434,146.432],['B',152.438,146.432],['R',299.442,146.432]]},
  M2: { name: 'Martin M2', vis:40, w:320, h:256, rows:256, line:226.798,
    sync: {off:0, dur:4.862}, planes:[['G',5.434,73.216],['B',79.222,73.216],['R',153.010,73.216]]},
  S1: { name: 'Scottie S1', vis:60, w:320, h:256, rows:256, line:428.220, preSync:9,
    sync: {off:279.480, dur:9}, planes:[['G',1.5,138.240],['B',141.240,138.240],['R',289.980,138.240]]},
  S2: { name: 'Scottie S2', vis:56, w:320, h:256, rows:256, line:277.692, preSync:9,
    sync: {off:179.128, dur:9}, planes:[['G',1.5,88.064],['B',91.064,88.064],['R',189.628,88.064]]},
  // V0.2 — nouveaux modes, durées vérifiées sur des enregistrements reçus (période des impulsions mesurée) :
  // Scottie DX : comme S1/S2, balayage 345,6 ms par couleur (mesuré 1050,355 ms/ligne).
  SDX: { name: 'Scottie DX', vis:76, w:320, h:256, rows:256, line:1050.300, preSync:9,
    sync: {off:694.200, dur:9}, planes:[['G',1.5,345.600],['B',348.600,345.600],['R',704.700,345.600]]},
  // Wraase SC2 : synchro 5,5225 ms, palier 0,5 ms, puis rouge, vert, bleu sans séparateur.
  // SC2-180 : 84,383 lignes/min, rouge, vert et bleu de 235 ms chacun (mesuré 711,058 ms/ligne).
  // SC2-120 : vert de 235 ms, rouge et bleu de 117,5 ms (moitié) — ligne 476,02 ms (mesuré 475,97 ms ; les trois
  // plans d'une même forme observés sur la réception réelle ont bien des largeurs ½, 1, ½).
  SC2_180: { name: 'Wraase SC2-180', vis:55, w:320, h:256, rows:256, line:711.0225,
    sync: {off:0, dur:5.5225}, planes:[['R',6.0225,235.000],['G',241.0225,235.000],['B',476.0225,235.000]]},
  SC2_120: { name: 'Wraase SC2-120', vis:63, w:320, h:256, rows:256, line:476.0225,
    sync: {off:0, dur:5.5225}, planes:[['R',6.0225,117.500],['G',123.5225,235.000],['B',358.5225,117.500]]},
  // V0.2b — Robot 36 : lignes de 150 ms (synchro 9 ms, palier 3 ms, Y 88 ms, séparateur 4,5 ms, palier 1,5 ms,
  // chrominance 44 ms) ; R-Y sur les lignes paires (séparateur 1500 Hz), B-Y sur les impaires (séparateur 2300 Hz).
  // Une « ligne » du moteur = deux lignes Robot (300 ms) : Y0, R-Y, Y1, B-Y, comme un bloc PD.
  // V0.2c : la 2e ligne de la paire a sa propre synchro (halfSync) ; elle est recalée séparément (mesuré sur une
  // réception réelle : décalage de ~1 ms entre lignes paires et impaires → contours en dents de scie).
  R36: { name: 'Robot 36', vis:8, w:320, h:240, rows:120, line:300.000, halfSync:150, separator:{off:102.25, even:1500, odd:2300},
    sync:{off:0, dur:9}, planes:[['Y0',12.000,88.000],['Cr',106.000,44.000],['Y1',162.000,88.000],['Cb',256.000,44.000]]},
  // V0.2a — PD50 : même structure que PD90 (synchro 20 ms, palier 2,08 ms, Y, R-Y, B-Y, Y), 91,52 ms par composante.
  PD50: { name: 'PD50', vis:93, w:320, h:256, rows:128, line:388.160,
    sync:{off:0, dur:20}, planes:[['Y0',22.080,91.520],['Cr',113.600,91.520],['Cb',205.120,91.520],['Y1',296.640,91.520]]},
  PD90: { name: 'PD90', vis:99, w:320, h:256, rows:128, line:703.040,
    // V0.1e : ordre normalisé des modes PD — Y (ligne paire), R-Y (Cr), B-Y (Cb), Y (ligne impaire).
    // V0.1d et antérieures lisaient Cb puis Cr : rouge et bleu permutés (vérifié sur l'émission ISS reçue le 24/11/2026).
    sync:{off:0, dur:20}, planes:[['Y0',22.080,170.240],['Cr',192.320,170.240],['Cb',362.560,170.240],['Y1',532.800,170.240]]}
});

export class FmStream {
  constructor(sampleRate) {
    if (!(sampleRate >= 8000 && sampleRate <= 192000)) throw Error('Fréquence non prise en charge (8–192 kHz).');
    this.rate = sampleRate;
    this.dec = Math.max(1, Math.floor(sampleRate/12000));
    this.freqRate = sampleRate/this.dec;
    this.step = 2*Math.PI*1900/sampleRate;
    this.oscCos=1;this.oscSin=0;
    this.stepCos=Math.cos(this.step);this.stepSin=Math.sin(this.step);
    this.i1=0;this.q1=0;this.i2=0;this.q2=0;this.prevI=0;this.prevQ=0;
    this.alpha=1-Math.exp(-2*Math.PI*1050/sampleRate);
    this.beta=1-Math.exp(-2*Math.PI*650/sampleRate);
    this.f=1900;this.count=0;this.position=0;this.capacity=32768;
    this.values=new Float32Array(this.capacity);
  }
  push(block) {
    const fs=this.rate, df=fs/(2*Math.PI);
    let pos=this.position, values=this.values;
    for(let n=0;n<block.length;n++) {
      let s=Number.isFinite(block[n]) ? block[n] : 0;
      const ci=this.oscCos,si=this.oscSin;
      const nc=ci*this.stepCos-si*this.stepSin;
      this.oscSin=si*this.stepCos+ci*this.stepSin;this.oscCos=nc;
      this.i1+=this.alpha*(s*ci-this.i1);
      this.q1+=this.alpha*(-s*si-this.q1);
      this.i2+=this.alpha*(this.i1-this.i2);
      this.q2+=this.alpha*(this.q1-this.q2);
      const p=this.i2*this.i2+this.q2*this.q2;
      if (this.count>30 && p>1e-11){
        const re=this.i2*this.prevI+this.q2*this.prevQ;
        const im=this.q2*this.prevI-this.i2*this.prevQ;
        let f=1900+Math.atan2(im,re)*df;
        f=Math.max(650,Math.min(2800,f));
        this.f+=this.beta*(f-this.f);
      }
      this.prevI=this.i2;this.prevQ=this.q2;
      this.count++;
      if ((this.count & 32767) === 0){
        const inv=1/Math.hypot(this.oscCos,this.oscSin);
        this.oscCos*=inv;this.oscSin*=inv;
      }
      if (this.count%this.dec===0){
        if(pos===values.length){
          const enlarged=new Float32Array(values.length*2);
          enlarged.set(values);this.values=values=enlarged;
        }
        values[pos++]=this.f;
      }
    }
    this.position=pos;
  }
  get seconds(){return this.position/this.freqRate;}
  finish(){return this.values.subarray(0,this.position);}
}

export class FrequencySignal {
  constructor(fm) {
    this.rate=fm.freqRate;
    this.f=null;this.count=0;this.total=0;
    this.prefix=new Float64Array(Math.max(1024,fm.position+1));
    this.updateFrom(fm);
  }
  updateFrom(fm){
    if(fm.freqRate!==this.rate)throw Error('Fréquence décimée modifiée durant la réception.');
    if(fm.position+1>this.prefix.length){
      let size=this.prefix.length;
      while(size<fm.position+1)size*=2;
      const enlarged=new Float64Array(size);enlarged.set(this.prefix);this.prefix=enlarged;
    }
    const values=fm.values;
    for(let i=this.count;i<fm.position;i++)this.prefix[i+1]=this.prefix[i]+values[i];
    this.count=fm.position;
    this.f=values.subarray(0,fm.position);
    this.total=this.count/this.rate;
  }
  mean(t0,t1){
    const a=Math.max(0,Math.min(this.count-1,Math.round(t0*this.rate)));
    const b=Math.max(a+1,Math.min(this.count,Math.round(t1*this.rate)));
    return (this.prefix[b]-this.prefix[a])/(b-a);
  }
  tone(t,windowMs=12){return this.mean(t-windowMs/2000,t+windowMs/2000);}
  segment(t0,t1){return this.f.subarray(Math.max(0,Math.round(t0*this.rate)),Math.min(this.count,Math.round(t1*this.rate)));}
}

/* V0.1d — en-tête VIS plus robuste (audit du 24/11/2026 sur l'enregistrement PD90 de l'utilisateur).
   V0.1c rejetait tout l'en-tête dès qu'une seule mesure sortait de sa tolérance. Deux faiblesses mesurées :
   1. les tonalités étaient évaluées par la MOYENNE de la fréquence instantanée, que les « clics » du bruit tirent vers
      le milieu de la bande (à 5 dB de rapport signal/bruit : 1900 → 1870 Hz, 1200 → 1400 Hz) ;
   2. la coupure de 10 ms à 1200 Hz était mesurée sur 4 ms et devait tomber à ±85 Hz : elle échouait dès 5 dB de
      rapport signal/bruit ou avec un écho de pièce de 30 ms, alors que les 8 bits restaient parfaitement lisibles.
   Désormais : présélection rapide par la moyenne (comme avant, tolérances élargies), puis mesures par la MÉDIANE de la
   fréquence instantanée (insensible aux clics) ; les 8 bits et la parité sont obligatoires et décidés au plus proche de
   1100/1300 Hz ; pour la coupure, le bit de départ et le bit d'arrêt, deux sur trois suffisent. detectVIS n'accepte plus
   qu'un code VIS de mode pris en charge (voir plus bas). */
function medianTone(sig,t,windowMs){
  const seg=sig.segment(t-windowMs/2000,t+windowMs/2000);
  if(!seg.length)return NaN;
  const step=Math.max(1,Math.floor(seg.length/240));   // ≤ 240 valeurs triées, même sur les 170 ms du signal d'appel
  const v=[];for(let i=0;i<seg.length;i+=step)v.push(seg[i]);v.sort((x,y)=>x-y);const n=v.length;
  return n&1?v[n>>1]:(v[n/2-1]+v[n/2])/2;
}
function visCandidate(sig,start){
  if(start+0.915>sig.total)return null;
  // présélection rapide (moyennes cumulées) : un signal d'appel 1900 Hz doit être présent
  const a0=sig.mean(start+0.07,start+0.24),b0=sig.mean(start+0.39,start+0.53);
  if(Math.abs((a0+b0)/2-1900)>220||Math.abs(a0-b0)>120)return null;
  // les 8 bits (1100/1300 Hz) sont sous la plage vidéo (1500-2300 Hz) : une image claire ne passe pas ce filtre
  const off0=(a0+b0)/2-1900;
  for(let k=0;k<8;k++){const m=sig.mean(start+0.645+k*0.03,start+0.665+k*0.03)-off0;if(m<950||m>1480)return null;}
  const a=medianTone(sig,start+0.155,170),b=medianTone(sig,start+0.46,140);
  const offset=(a+b)/2-1900;
  if(Math.abs(offset)>175||Math.abs(a-b)>60)return null;
  const brk=medianTone(sig,start+0.305,8);
  const initial=medianTone(sig,start+0.625,20);
  const stop=medianTone(sig,start+0.895,20);
  const marks=[Math.abs(brk-(1200+offset)),Math.abs(initial-(1200+offset)),Math.abs(stop-(1200+offset))];
  if(marks.filter(e=>e<=150).length<2)return null;
  let vis=0,parity=0,score=Math.abs(a-b)+marks.reduce((x,e)=>x+Math.min(e,300),0);
  for(let k=0;k<8;k++){
    const tone=medianTone(sig,start+0.655+k*0.03,20)-offset;
    const b=Math.abs(tone-1100)<Math.abs(tone-1300)?1:0;
    if(Math.min(Math.abs(tone-1100),Math.abs(tone-1300))>150 || Math.abs(tone-1200)<15)return null;
    if(k<7){vis|=b<<k;parity^=b;}
    else if(b!==parity)return null;
    score+=Math.min(Math.abs(tone-1100),Math.abs(tone-1300));
  }
  const mode=Object.entries(MODES).find(([,m])=>m.vis===vis)?.[0];
  return {leaderStart:start,vis,mode,offset,score:score/12,imageStart:start+0.910};
}

export function detectVIS(sig, from=0){
  if(sig.total<0.92)return null;
  const end=sig.total-0.915;
  let best=null;
  // The coarse/fine search also works when the recording begins before the header.
  for(let t=Math.max(0,from);t<end;t+=0.01){
    const c=visCandidate(sig,t);
    // V0.1d : un code VIS valide mais d'un mode non pris en charge (ou une coïncidence dans le bruit) ne bloque plus la
    // recherche : on passe à la suite au lieu de s'arrêter dessus.
    if(!c||!c.mode)continue;
    // Refine onset; do not confuse a shifted VIS start with a frequency offset.
    for(let dt=-0.008;dt<=0.008;dt+=0.001){
      if(t+dt<0)continue;
      const r=visCandidate(sig,t+dt);
      if(r && r.mode===c.mode && (!best||r.score<best.score)) best=r;
    }
    if(best){best.imageStart+=(MODES[best.mode]?.preSync||0)/1000;return best;}
  }
  return null;
}

/** V0.1d — diagnostic : position la plus proche d'un signal d'appel 1900 Hz entre from et la fin, et les tonalités
 *  mesurées (médianes) à l'emplacement de chaque élément de l'en-tête VIS. Sert uniquement au journal. */
export function visDiagnostic(sig, from=0){
  const end=sig.total-0.915;
  let best=null;
  for(let t=Math.max(0,from);t<end;t+=0.01){
    const e=Math.abs(sig.mean(t+0.07,t+0.24)-1900)+Math.abs(sig.mean(t+0.39,t+0.53)-1900);
    if(!best||e<best.e)best={t,e};
  }
  if(!best)return null;
  const t=best.t,M=(c,ms)=>Math.round(medianTone(sig,t+c,ms));
  return {t,leader:[M(0.155,170),M(0.46,140)],coupure:M(0.305,8),depart:M(0.625,20),
    bits:[...Array(8)].map((_,k)=>M(0.655+k*0.03,20)),arret:M(0.895,20)};
}

function freqToByte(f,offset){return Math.max(0,Math.min(255,Math.round((f-offset-1500)*255/800)));}
function planeValues(sig, startMs, lengthMs, w,offset){
  const out=new Uint8Array(w);
  const step=lengthMs/w;
  for(let x=0;x<w;x++){
    const a=(startMs+x*step)/1000,b=(startMs+(x+1)*step)/1000;
    out[x]=freqToByte(sig.mean(a,b),offset);
  }
  return out;
}
function clampByte(v){return Math.min(255,Math.max(0,Math.round(v)));}

export class SstvRaster {
  constructor(sig,modeKey,beginSeconds,offsetHz=0,{shiftMs=0,clockPpm=0}={}){
    if(!MODES[modeKey])throw Error('Mode inconnu : '+modeKey);
    this.sig=sig;this.mode=MODES[modeKey];this.modeKey=modeKey;this.offsetHz=offsetHz;
    this.begin=beginSeconds*1000+shiftMs;this.clock=1+clockPpm/1e6;
    this.next=0;this.data=new Uint8ClampedArray(this.mode.w*this.mode.h*4);
    this.syncCorrections=[];this.errors=[];
    // initialize to neutral gray (not a transmitted image)
    for(let p=0;p<this.data.length;p+=4){this.data[p]=this.data[p+1]=this.data[p+2]=237;this.data[p+3]=255;}
  }
  rowOrigin(i){return this.begin+i*this.mode.line*this.clock;}
  /* V0.1f — synchro suivie par médiane glissante (réception Martin M2 réelle du 24/11/2026).
     V0.1e appliquait à chaque ligne la mesure brute de son impulsion (recherche ±7 ms, pas 0,35 ms) : sur cette
     réception, écart moyen appliqué 2,1 ms alors que les vraies impulsions restaient à moins de 1 ms d'une droite
     → lignes décalées au hasard de 5 à 10 pixels (M2 : 0,23 ms par pixel). Désormais la mesure (même plage, pas 0,1 ms,
     fenêtre 10-90 % de l'impulsion) n'est qu'un échantillon : la correction appliquée est la MÉDIANE des 9 dernières
     mesures acceptées. Une mesure aberrante isolée n'a plus d'effet ; une dérive d'horloge lente est suivie. */
  syncNudge(startMs,key='a'){
    const mode=this.mode,sync=mode.sync;
    if(!this.syncHists)this.syncHists={};
    const hist=(this.syncHists[key]||=[]);
    const applied=()=>{if(hist.length<3)return 0;const v=hist.slice(-9).sort((x,y)=>x-y);return v[v.length>>1];};
    // V0.2 : recherche centrée sur la correction en cours, pour suivre une horloge d'émission décalée (pente).
    const track=applied();
    const expected=startMs+sync.off*this.clock+track;
    const half=Math.max(6,Math.min(15,sync.dur*1.5));
    if(expected-half<0||expected+half+sync.dur>=this.sig.total*1000)return track;
    let best=Infinity,dtBest=0;
    for(let d=-half;d<=half;d+=0.1){
      const a=(expected+d+sync.dur*0.1)/1000;
      const b=(expected+d+sync.dur*0.9)/1000;
      const e=Math.abs(this.sig.mean(a,b)-(1200+this.offsetHz));
      if(e<best){best=e;dtBest=d;}
    }
    // A low-frequency sync tone can occur elsewhere; limit corrections.
    if(best<=65&&Math.abs(dtBest)<=half-0.3)hist.push(track+dtBest);
    return applied();
  }
  renderAvailable(maxRows=1000){
    const m=this.mode,sig=this.sig;
    // V0.2b — Robot 36 : la 1re ligne doit porter R-Y (séparateur 1500 Hz) ; si c'est B-Y (2300 Hz), décaler d'une ligne.
    if(m.separator&&this.next===0&&!this.parityChecked){
      // V0.2c : décision sur les 8 premières lignes (paires contre impaires) plutôt que sur une seule mesure.
      // (fichier : this.final, on se contente des lignes disponibles s'il y en a moins de 8)
      const half=m.line/2,avail=Math.floor((sig.total*1000-this.begin-m.separator.off-10)/half)+1;
      const K=this.final?Math.min(8,avail):8;
      if(K<1||avail<K)return 0;
      this.parityChecked=true;
      let score=0;
      for(let k=0;k<K;k++){const t=(this.begin+k*half+m.separator.off)/1000;score+=(k&1?-1:1)*(sig.mean(t-0.0015,t+0.0015)-this.offsetHz);}
      if(score>0)this.begin+=half;   // lignes « paires » plus aiguës que les impaires : on a commencé sur une ligne B-Y
    }
    let processed=0;
    while(this.next<m.rows && processed<maxRows){
      const i=this.next,t0=this.rowOrigin(i);
      if ((t0+m.line*this.clock)/1000>sig.total)break;
      const nudge=this.syncNudge(t0);
      // V0.2c : modes à deux synchros par bloc (Robot 36) : la seconde moitié suit sa propre synchro.
      const nudge2=m.halfSync?this.syncNudge(t0+m.halfSync*this.clock,'b'):nudge;
      this.syncCorrections.push(nudge);
      const chans={};
      for(const [name,off,dur] of m.planes){
        const n=m.halfSync&&off>=m.halfSync?nudge2:nudge;
        chans[name]=planeValues(sig,t0+n+off*this.clock,dur*this.clock,m.w,this.offsetHz);
      }
      // Each PD transmission line contains two image lines sharing chroma.
      for(let k=0;k<(m.planes.length===4?2:1);k++){
        const y=(m.planes.length===4?2*i+k:i);
        for(let x=0;x<m.w;x++){
          let r,g,b;
          if(m.planes.length===4){
            const lum=chans[k?'Y1':'Y0'][x],cb=chans.Cb[x]-128,cr=chans.Cr[x]-128;
            r=clampByte(lum+1.402*cr);g=clampByte(lum-0.344136*cb-0.714136*cr);b=clampByte(lum+1.772*cb);
          }else{r=chans.R[x];g=chans.G[x];b=chans.B[x];}
          const p=4*(y*m.w+x);
          this.data[p]=r;this.data[p+1]=g;this.data[p+2]=b;
        }
      }
      this.next++;processed++;
    }
    return processed;
  }
  get lines(){return this.mode.planes.length===4?this.next*2:this.next;}
  get completed(){return this.next>=this.mode.rows;}
}

export function parseWav(buffer){
  const view=new DataView(buffer);
  if(view.byteLength<44||String.fromCharCode(...new Uint8Array(buffer.slice(0,4)))!=='RIFF'||String.fromCharCode(...new Uint8Array(buffer.slice(8,12)))!=='WAVE')throw Error('Fichier non WAV RIFF.');
  let offset=12,format=null,data=null;
  while(offset+8<=view.byteLength){
    const name=String.fromCharCode(...new Uint8Array(buffer,offset,4));
    const length=view.getUint32(offset+4,true),begin=offset+8;
    if(length>view.byteLength-begin)throw Error('Bloc WAV tronqué.');
    if(name==='fmt '){
      if(length<16)throw Error('Entête fmt invalide.');
      format={kind:view.getUint16(begin,true),ch:view.getUint16(begin+2,true),fs:view.getUint32(begin+4,true),block:view.getUint16(begin+12,true),bits:view.getUint16(begin+14,true)};
    }
    if(name==='data')data={begin,length};
    offset=begin+length+(length&1);
  }
  if(!format||!data)throw Error('Entête WAV incomplet.');
  const {kind,ch,fs,block,bits}=format;
  if(!([1,3].includes(kind)&&[8,16,24,32].includes(bits))||ch<1||ch>2||!Number.isFinite(fs)||fs<8000||fs>192000)throw Error('PCM/float WAV non pris en charge.');
  if(kind===3&&bits!==32)throw Error('Float WAV doit être 32 bits.');
  const frames=Math.floor(data.length/block);
  return {sampleRate:fs,frames,seconds:frames/fs,
    async *blocks(size=16384){
      for(let f0=0;f0<frames;f0+=size){
        const n=Math.min(size,frames-f0),out=new Float32Array(n);
        for(let i=0;i<n;i++){
          let sum=0;
          for(let c=0;c<ch;c++){
            const p=data.begin+(f0+i)*block+c*bits/8;
            let v;
            if(kind===3)v=view.getFloat32(p,true);
            else if(bits===8)v=(view.getUint8(p)-128)/128;
            else if(bits===16)v=view.getInt16(p,true)/32768;
            else if(bits===24){let n=view.getUint8(p)|(view.getUint8(p+1)<<8)|(view.getUint8(p+2)<<16);if(n&0x800000)n-=0x1000000;v=n/8388608;}
            else v=view.getInt32(p,true)/2147483648;
            sum+=v;
          }
          out[i]=sum/ch;
        }
        yield {pcm:out,percent:Math.round((f0+n)*100/frames)};
      }
    }
  };
}
