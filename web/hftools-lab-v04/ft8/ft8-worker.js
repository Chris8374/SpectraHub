/* HFtools FT8 — worker local, correctif chargement V0.1.1 ; calage par synchronisation Costas V0.2c.
 * Moteur amont e04/ft8ts v0.0.18, GPL-3.0 ; sans dépendance CDN.
 * Le contrat des messages (load/demo/decode) est conservé pour la V0.1.
 */
'use strict';
let enginePromise=null;
let callBook=null;
function engine(){
  if(!enginePromise){
    enginePromise=import('./vendor/ft8ts.js').then(mod=>{
      if(typeof mod.decodeFT8!=='function'||typeof mod.encodeFT8!=='function'||typeof mod.HashCallBook!=='function')
        throw Error('Fichiers ft8ts locaux incompatibles : API attendue absente');
      callBook=new mod.HashCallBook();
      return mod;
    }).catch(err=>{enginePromise=null;throw err;});
  }
  return enginePromise;
}
function opts(o){
  const low=Number(o?.low??200),high=Number(o?.high??3000),depth=Number(o?.depth??2);
  if(!Number.isFinite(low)||!Number.isFinite(high)||high<=low||low<0||high>5000)
    throw Error('Limites de bande FT8 invalides');
  return {sampleRate:12000,freqLow:low,freqHigh:high,depth:Math.max(1,Math.min(3,Math.round(depth))),hashCallBook:callBook};
}
function outResults(list){
  return list.map(r=>({msg:r.msg,freq:r.freq,snr:r.snr,dt:r.dt,sync:r.sync}));
}

// ---------------------------------------------------------------------------------------------------------------
// Mesures de diagnostic et de calage (V0.2c). Indépendantes du moteur ft8ts.
const COSTAS7=[3,1,4,0,6,5,2];
// y[m] = x(m·k) par interpolation cubique (Catmull-Rom) : corrige une cadence d'échantillonnage erronée d'un facteur 1/k.
function stretch(x,k){const n=x.length,y=new Float32Array(n);for(let m=0;m<n;m++){const t=m*k,i=Math.floor(t),f=t-i;if(i+2>=n)break;
  const p0=x[i>0?i-1:0],p1=x[i],p2=x[i+1],p3=x[i+2];y[m]=p1+0.5*f*(p2-p0+f*(2*p0-5*p1+4*p2-p3+f*(3*(p1-p2)+p3-p0)));}return y;}
function circ(a,b){const d=Math.abs(((a-b)%15+15)%15);return Math.min(d,15-d);}
function audioLevel(x){let e=0,p=0;for(let i=0;i<x.length;i++){const v=x[i];e+=v*v;const a=v<0?-v:v;if(a>p)p=a;}
  const rms=Math.sqrt(e/x.length);return{rmsDb:+(20*Math.log10(rms+1e-12)).toFixed(1),peakDb:+(20*Math.log10(p+1e-12)).toFixed(1)};}
function fftReal(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,wr0=Math.cos(a),wi0=Math.sin(a),h=len>>1;for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<h;j++){const u=i+j,v=u+h,tr=re[v]*wr-im[v]*wi,ti=re[v]*wi+im[v]*wr;re[v]=re[u]-tr;im[v]=im[u]-ti;re[u]+=tr;im[u]+=ti;const t=wr*wr0-wi*wi0;wi=wr*wi0+wi*wr0;wr=t;}}}}
/* Recherche des 3 motifs Costas 7x7 d'une trame FT8 (symboles 0-6, 36-42, 72-78), même métrique que sync8 de WSJT-X :
 * puissance sur la tonalité Costas / puissance moyenne des autres tonalités, normalisée par le 40e centile de la bande.
 * Retourne la meilleure valeur, le nombre de signaux distincts au-dessus de 2,1 (seuil sync8 « normal »), combien d'entre eux
 * commencent au même instant à ±1 s près (« alignés » : signature de vraies trames FT8) et le retard modulo 15 s
 * de ce groupe (début nominal d'une trame à 0,5 s dans le créneau). */
function costasSync(x,fLow,fHigh){
  const t0=performance.now(),fs=12000,NS=1920,STEP=480,NF=4096,df=fs/NF,nT=Math.floor((x.length-NS)/STEP)+1;
  const bLo=Math.max(1,Math.floor(fLow/df)),bHi=Math.min(NF/2-1,Math.ceil((fHigh+8*6.25)/df)),nb=bHi-bLo+1;
  const P=new Float32Array(nT*nb),re=new Float64Array(NF),im=new Float64Array(NF),win=new Float64Array(NS);
  for(let i=0;i<NS;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/NS);
  for(let t=0;t<nT;t++){re.fill(0);im.fill(0);const o=t*STEP;for(let i=0;i<NS;i++)re[i]=x[o+i]*win[i];fftReal(re,im);
    for(let b=0;b<nb;b++){const k=bLo+b;P[t*nb+b]=re[k]*re[k]+im[k]*im[k];}}
  const nSym=79*4,nJ=nT-nSym,f0s=[];for(let f=fLow;f<=fHigh-8*6.25;f+=3.125)f0s.push(f);
  const red=new Float64Array(f0s.length),jbest=new Int32Array(f0s.length),bins=new Int32Array(8);
  for(let fi=0;fi<f0s.length;fi++){
    for(let k=0;k<8;k++)bins[k]=Math.round((f0s[fi]+k*6.25)/df)-bLo;
    let bestV=0,bestJ=0;
    for(let j=0;j<nJ;j++){let tc=0,ta=0;
      for(let blk=0;blk<3;blk++)for(let n=0;n<7;n++){const m=j+4*(n+36*blk),row=m*nb;tc+=P[row+bins[COSTAS7[n]]];for(let k=0;k<8;k++)ta+=P[row+bins[k]];}
      const v=ta>tc?tc/((ta-tc)/7):0;if(v>bestV){bestV=v;bestJ=j;}}
    red[fi]=bestV;jbest[fi]=bestJ;}
  const sorted=Float64Array.from(red).sort(),base=sorted[Math.max(0,Math.round(0.4*sorted.length)-1)]||1;
  const peaks=[];for(let fi=0;fi<f0s.length;fi++){const v=red[fi]/base;if(v<2.1)continue;
    let isMax=true;for(let d=-8;d<=8&&isMax;d++){const g=fi+d;if(d&&g>=0&&g<f0s.length&&red[g]>red[fi])isMax=false;}if(isMax)peaks.push({fi,v});}
  let best=0;for(let fi=0;fi<f0s.length;fi++)best=Math.max(best,red[fi]/base);
  // Retard : vote des signaux détectés (un vote chacun), fenêtre de ±1 s pour tolérer l'écart d'horloge des stations ;
  // un battement ou une porteuse isolée, même très fort, ne peut pas imposer son retard.
  let delay=null,aligned=0;
  const ds=peaks.map(p=>((jbest[p.fi]*STEP/fs-0.5)%15+15)%15);
  if(ds.length){let bc=0,bn=-1,bv=-1;
    for(let c=0;c<150;c++){let n=0,v=0;for(let i=0;i<ds.length;i++)if(circ(ds[i],c/10)<=1){n++;v+=peaks[i].v;}if(n>bn||(n===bn&&v>bv)){bn=n;bv=v;bc=c/10;}}
    const near=ds.map(d=>{let e=d-bc;if(e>7.5)e-=15;if(e<-7.5)e+=15;return e;}).filter(e=>Math.abs(e)<=1).sort((u,v)=>u-v);
    aligned=near.length;delay=((bc+near[near.length>>1])%15+15)%15;}
  const freqs=peaks.sort((a,b)=>b.v-a.v).slice(0,5).map(p=>Math.round(f0s[p.fi]));
  return{best:+best.toFixed(2),count:peaks.length,aligned,delay:delay===null?null:+delay.toFixed(2),freqs,ms:+(performance.now()-t0).toFixed(1)};
}
self.onmessage=async ({data})=>{
  const {id,task}=data||{};
  try{
    const mod=await engine();
    if(task==='load'){
      self.postMessage({id,ok:true,task,message:'ft8ts 0.0.18 chargé localement (sans CDN)'});
      return;
    }
    if(task==='demo'){
      const message='CQ F5PGP JN33',fs=12000;
      // Respecter une vraie fenêtre FT8 de 15 s avec début à +0,5 s.
      const tone=mod.encodeFT8(message,{sampleRate:fs,baseFrequency:1000});
      const frame=new Float32Array(15*fs);
      frame.set(tone,Math.round(.5*fs));
      const started=performance.now();
      const decoded=mod.decodeFT8(frame,opts(data.opts));
      const results=outResults(decoded);
      const passed=results.some(r=>r.msg?.trim().toUpperCase()===message);
      self.postMessage({id,ok:true,task,results,passed,expected:message,samples:frame.length,
        elapsed:+(performance.now()-started).toFixed(1)});
      return;
    }
    if(task==='decodeLive'){
      if(!(data.buffer instanceof ArrayBuffer))throw Error('Audio direct dans un format inattendu');
      const samples=new Float32Array(data.buffer),fs=12000;
      if(samples.length<30*fs)throw Error('Deux périodes FT8 consécutives sont nécessaires');
      const base=opts(data.opts),started=performance.now();
      // V0.2c : le retard WebSDR est mesuré directement sur les motifs de synchronisation Costas de la paire de
      // créneaux (une seule analyse spectrale, ~0,1 à 0,5 s), au lieu d'essayer 7 décodages complets. Cette mesure sert
      // aussi au diagnostic : elle distingue « aucune trame FT8 dans l'audio » de « trames présentes mais non décodées ».
      const level=audioLevel(samples);
      const sync0=costasSync(samples,base.freqLow,base.freqHigh);
      const oldDelay=Number.isFinite(data.delay)?Number(data.delay):null;
      const attempt=(src,sync)=>{
        const shifts=[];
        if(sync.delay!==null)shifts.push(sync.delay);
        if(oldDelay!==null&&!shifts.some(v=>circ(v,oldDelay)<0.6))shifts.push(oldDelay);
        if(!shifts.length)shifts.push(0,5,10);           // aucune synchro nette ni retard connu : couverture complète en 3 fenêtres
        let best=[],bestShift=null,bestScore=-Infinity,tried=0;
        for(const shift of shifts){
          const begin=Math.round(Math.max(0,Math.min(15,shift))*fs);
          const results=mod.decodeFT8(src.subarray(begin,begin+15*fs),base);
          tried++;
          if(!results.length)continue;
          const times=results.map(r=>r.dt).filter(Number.isFinite).sort((a,b)=>a-b);
          const median=times.length?times[Math.floor(times.length/2)]:0;
          const score=results.length*1000-Math.abs(median)*10;
          if(score>bestScore){best=results;bestShift=((shift+median)%15+15)%15;bestScore=score;}
          if(shift===shifts[0])break;                    // la fenêtre désignée par la synchronisation a suffi
        }
        return{best,bestShift,tried,shifts};
      };
      let sync=sync0,rate=1,res=attempt(samples,sync0),syncMs=sync0.ms;
      // Aucun message : on teste l'hypothèse d'un micro dont la cadence réelle (44,1 ou 48 kHz) n'est pas celle annoncée au
      // contexte audio. L'audio serait accéléré ou ralenti de 8,8 % : tonalités et symboles décalés, cascade d'apparence
      // normale, aucun décodage possible. On ne retient la correction que si la synchronisation Costas y est nettement
      // meilleure, et elle est signalée (jamais appliquée en silence).
      if(!res.best.length)for(const k of [44100/48000,48000/44100]){
        const y=stretch(samples,k),t=costasSync(y,base.freqLow,base.freqHigh);syncMs+=t.ms;
        if((t.aligned||0)>=5&&(t.aligned||0)>=2*(sync.aligned||0)){const r2=attempt(y,t);res.tried+=r2.tried;
          if(r2.best.length>res.best.length){res={...r2,tried:res.tried};sync=t;rate=k;}}
      }
      const {best,bestShift,tried,shifts}=res;
      self.postMessage({id,ok:true,task,results:outResults(best),delay:bestShift,
        elapsed:+(performance.now()-started).toFixed(1),syncMs:+syncMs.toFixed(1),tried,shifts:shifts.map(v=>+v.toFixed(2)),slot:data.slot||null,
        sync:{best:sync.best,count:sync.count,aligned:sync.aligned,delay:sync.delay,freqs:sync.freqs},rate:+rate.toFixed(5),level});
      return;
    }
    if(task==='decode'){
      if(!(data.buffer instanceof ArrayBuffer))throw Error('Audio reçu dans un format inattendu');
      const samples=new Float32Array(data.buffer);
      if(samples.length<12000*10)throw Error('Enregistrement audio trop court pour une trame FT8');
      const started=performance.now();
      const decoded=mod.decodeFT8(samples,opts(data.opts));
      self.postMessage({id,ok:true,task,results:outResults(decoded),
        elapsed:+(performance.now()-started).toFixed(1),slot:data.slot||null,samples:samples.length});
      return;
    }
    throw Error('Tâche inconnue : '+String(task));
  }catch(err){
    self.postMessage({id,ok:false,task,error:err?.stack||err?.message||String(err)});
  }
};
