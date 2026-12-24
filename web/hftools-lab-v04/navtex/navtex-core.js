// HFtools NAVTEX - moteur expérimental SITOR-B / CCIR-476.
// Sans dépendance réseau. Fréquence BF libre (p. ex. 950, 1000, 1500 Hz).
// Tous les traitements sont réalisés localement.
export const BAUD = 100;
export const FS = 8000;

const ROWS = `
0001111|<ALPHA>|<ALPHA>
0010111|J|\\
0011011|F|!
0011101|C|:
0011110|K|(
0100111|W|2
0101011|Y|6
0101101|P|0
0101110|Q|1
0110011|<BETA>|<BETA>
0110101|G|&
0110110|<FIGS>|<FIGS>
0111001|M|.
0111010|X|/
0111100|V|=
1000111|A|-
1001011|S|'
1001101|I|8
1001110|U|7
1010011|D|$
1010101|R|4
1010110|E|3
1011001|N|,
1011010|<LTRS>|<LTRS>
1011100| | 
1100011|Z|+
1100101|L|)
1100110|<RC>|<RC>
1101001|H|#
1101010|<CH32>|<CH32>
1101100|\\r|\\r
1110001|O|9
1110010|B|?
1110100|T|5
1111000|\\n|\\n
`.trim();
const LETTERS=new Array(128).fill(null), FIGURES=new Array(128).fill(null);
for (const line of ROWS.split('\n')) {
  const [bits, l, f] = line.split('|');
  const code=parseInt(bits,2);
  LETTERS[code]=l==='\\r'?'\r':l==='\\n'?'\n':l;
  FIGURES[code]=f==='\\r'?'\r':f==='\\n'?'\n':f;
}

// Rééchantillonnage fenêtre-sinc avec un filtre anti-repliement court.
export function to8k(samples, inputRate) {
  if (inputRate===FS) return samples instanceof Float32Array ? samples : Float32Array.from(samples);
  if (!(inputRate>FS) || !Number.isFinite(inputRate)) throw new Error('Fréquence audio non prise en charge : '+inputRate);
  const count=Math.floor(samples.length*FS/inputRate);
  const result=new Float32Array(count);
  const step=inputRate/FS;
  const cutoff=Math.min(.47, 3400/inputRate);
  const radius=16;
  for (let out=0;out<count;out++) {
    const at=out*step, base=Math.floor(at); let sum=0,norm=0;
    for (let tap=-radius+1;tap<=radius;tap++) {
      const ix=base+tap;if(ix<0||ix>=samples.length)continue;
      const dt=at-ix;
      const sinc=Math.abs(dt)<1e-10 ? 2*cutoff : Math.sin(2*Math.PI*cutoff*dt)/(Math.PI*dt);
      const w=.5+.5*Math.cos(Math.PI*dt/radius);
      if(w<=0)continue;
      const k=sinc*w;sum+=samples[ix]*k;norm+=k;
    }
    result[out]=norm>0?sum/norm:0;
  }
  return result;
}

function goertzelPower(data, start, length, freq) {
  const coeff=2*Math.cos(2*Math.PI*freq/FS);
  let a=0,b=0;
  for(let i=0;i<length;i++) {
    const w=.5-.5*Math.cos(2*Math.PI*i/(length-1));
    const z=data[start+i]*w+coeff*a-b;
    b=a;a=z;
  }
  return Math.max(0, a*a+b*b-coeff*a*b);
}

function candidateCenters(data, requested='auto', previous=null) {
  if(Number.isFinite(+requested) && requested!=='' && requested!=='auto') return [Number(requested)];
  const n=4096, available=Math.floor(data.length/n);
  if(available<2) return previous ? [previous, 1500,1000]:[1000,1500];
  const windows=Math.min(6, available);
  const bins=[];
  for(let f=400;f<=2670;f+=10){
    let power=0;
    for(let j=0;j<windows;j++) {
      const p=Math.floor(j*(available-1)/Math.max(1,windows-1))*n;
      power+=goertzelPower(data,p,n,f);
    }
    bins.push(power/windows);
  }
  const candidates=[];
  for (let f=500;f<=2550;f+=10) {
    const lo=Math.round((f-85-400)/10),hi=Math.round((f+85-400)/10);
    if (lo<0||hi>=bins.length)continue;
    const l=Math.max(bins[lo],bins[Math.max(0,lo-1)],bins[lo+1]);
    const h=Math.max(bins[hi],bins[hi-1],bins[Math.min(bins.length-1,hi+1)]);
    candidates.push({f,score:Math.sqrt(l*h)});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const result=[];
  function add(f){if(f>=500&&f<=2550&&!result.some(v=>Math.abs(v-f)<26))result.push(f);}
  if(previous) add(previous);
  for (const c of candidates) {add(c.f);if(result.length>=5)break;}
  if(result.length===0)add(1000);
  return result;
}

const kernelCache=new Map();
function kernels(center) {
  const key=Math.round(center*10)/10;
  if(kernelCache.has(key))return kernelCache.get(key);
  const result=[];
  const window=new Float32Array(80);
  for(let n=0;n<80;n++)window[n]=.5-.5*Math.cos(2*Math.PI*n/79);
  for(const f of [center-85,center+85]) {
    const cos=new Float32Array(80),sin=new Float32Array(80);
    for(let n=0;n<80;n++) {
      cos[n]=Math.cos(2*Math.PI*f*n/FS)*window[n];
      sin[n]=Math.sin(2*Math.PI*f*n/FS)*window[n];
    }
    result.push({cos,sin});
  }
  kernelCache.set(key,result);
  if(kernelCache.size>50)kernelCache.delete(kernelCache.keys().next().value);
  return result;
}

function classify(data, center, phase) {
  const k=kernels(center);const n=Math.floor((data.length-phase)/80);
  const out=new Uint8Array(n);
  for(let i=0;i<n;i++) {
    const ix=phase+i*80;
    let pow0=0,pow1=0;
    for(let t=0;t<2;t++) {
      const {cos,sin}=k[t]; let re=0,im=0;
      for(let j=0;j<80;j++) {
        const v=data[ix+j];re+=v*cos[j];im+=v*sin[j];
      }
      if(t===0)pow0=re*re+im*im; else pow1=re*re+im*im;
    }
    out[i]=pow1>pow0?1:0;
  }
  return out;
}

function reverse7(bits, index, flip){
  let code=0;
  for(let j=0;j<7;j++) code=(code<<1)|(bits[index+j]^flip);
  // Prior Python reference uses reversed bit order to find CCIR-476 words.
  let rev=0;for(let j=0;j<7;j++){rev=(rev<<1)|(code&1);code>>=1;}
  return rev;
}
function score(bits, flip, shift, parity){
  const len=Math.floor((bits.length-shift)/7);
  if(len<20)return null;
  const codes=new Uint8Array(len);let valid=0;
  for(let i=0;i<len;i++){ const v=reverse7(bits,shift+i*7,flip);codes[i]=v;if(LETTERS[v]!==null)valid++; }
  let compare=0,match=0,primary=0,backup=0;
  for(let i=parity;i<len-5;i+=2){
    compare++;
    if(codes[i]===codes[i+5]&&LETTERS[codes[i]]!==null)match++;
    if(LETTERS[codes[i]]!==null)primary++;
    else if(LETTERS[codes[i+5]]!==null)backup++;
  }
  return {codes, valid:valid/len, match:match/Math.max(compare,1),fec:backup,ratio:(primary+backup)/Math.max(compare,1),len};
}
function toTokens(codes, {offset=0,phase=0,shift=0,parity=0,originSample=0}) {
  const tokens=[];
  for(let i=parity;i<codes.length-5;i+=2){
    const pri=codes[i],other=codes[i+5];
    const okay=LETTERS[pri]!==null;
    const fallback=LETTERS[other]!==null;
    const ch=okay?pri:fallback?other:-1;
    tokens.push({t:(originSample + phase + (shift+i*7)*80+40)/FS,code:ch,q:okay&&fallback&&pri===other?3:okay?2:fallback?1:0});
  }
  return tokens;
}
export function renderCodes(tokens){
  let figs=false,out='';
  for(const tok of tokens){
    const value=tok.code;
    if(value<0){out+='�';continue;}
    const ch=(figs?FIGURES:LETTERS)[value];
    if(ch==='<FIGS>')figs=true;
    else if(ch==='<LTRS>')figs=false;
    else if(ch==='<ALPHA>'||ch==='<BETA>'||ch==='<RC>'||ch==='<CH32>')continue;
    else if(ch==='\r')continue;
    else if(ch==='\n')out+='\n';
    else if(ch)out+=ch;
  }
  return out;
}
export function decodeWindow(input, sampleRate, {centerHz='auto',previousCenter=null,originSample=0,minValid=.50,minMatch=.10}={}) {
  if(input.length<sampleRate*4) throw new Error('Il faut au moins 4 secondes d’audio');
  const data=to8k(input,sampleRate);
  const centers=candidateCenters(data,centerHz,previousCenter);
  let best=null;
  for(const center of centers){
    for(let phase=0;phase<80;phase+=10){
      const b=classify(data,center,phase);
      for(const flip of [0,1]) for(let shift=0;shift<7;shift++) for(const parity of [0,1]) {
        const r=score(b,flip,shift,parity);
        if(!r)continue;
        const weighted=r.valid+1.6*r.match;
        if(!best||weighted>best.quality){
          best={quality:weighted, center,phase,flip,shift,parity,valid:r.valid,match:r.match,fec:r.fec,ratio:r.ratio,codes:r.codes};
        }
      }
    }
    // Si la classification est quasi parfaite et cohérente, arrêter la recherche.
    if(best&&best.valid>.985&&best.match>.70)break;
  }
  if(!best) return {found:false,centerHz:null,valid:0,match:0,tokens:[],text:'',estimatedCenters:centers};
  const found=best.valid>=minValid&&best.match>=minMatch;
  const tokens=found?toTokens(best.codes,{offset:0,phase:best.phase,shift:best.shift,parity:best.parity,originSample}):[];
  return {found,centerHz:best.center,valid:best.valid,match:best.match,fec:best.fec,quality:best.quality,
    phase:best.phase,flip:best.flip,shift:best.shift,parity:best.parity,
    tokens,text:renderCodes(tokens),estimatedCenters:centers};
}

// =====================================================================================================================
// V0.2 — décodage CONTINU (réception micro et fichiers).
// Le moteur à fenêtres ci-dessus (decodeWindow) est conservé tel quel mais n'est plus utilisé par le worker.
// Différences démontrées sur banc d'essai :
//  1. chaque échantillon est rééchantillonné et démodulé une seule fois (plus de recalcul de 75 s toutes les 10 s) ;
//  2. la cadence des bits est suivie en permanence (écart d'horloge WebSDR/Mac/téléphone, micro-coupures) et le cadrage
//     des caractères est retrouvé automatiquement après une perte ;
//  3. les deux copies FEC (DX/RX) de chaque caractère sont combinées : on retient le code CCIR-476 valide le plus probable
//     au vu des 14 bits reçus, au lieu d'afficher « � » dès que les deux copies sont abîmées ;
//  4. le texte est cumulé sur toute la réception : un message ZCZC … NNNN est reconnu quelle que soit sa durée.
// =====================================================================================================================
const SPB = FS / BAUD;                          // 80 échantillons par bit à 8 kHz
const PHASE_A = 0b0001111, PHASE_B = 0b0110011;   // signaux de phasage α et β (CCIR-476)
const VALID_CODES = [];
for (let c = 0; c < 128; c++) if (LETTERS[c] !== null) VALID_CODES.push(c);
const VALID_SIGNS = VALID_CODES.map(c => { const s = new Float32Array(7); for (let j = 0; j < 7; j++) s[j] = (c >> j) & 1 ? 1 : -1; return s; });
// bit j du flux reçu (ordre d'émission) = (code >> j) & 1 : convention de reverse7() ci-dessus.

/** Rééchantillonneur vers 8 kHz avec état (même noyau fenêtré que to8k), utilisable bloc par bloc. */
class StreamTo8k {
  constructor(rate) {
    if (!(rate >= FS) || !Number.isFinite(rate)) throw new Error('Fréquence audio non prise en charge : ' + rate);
    this.rate = rate; this.step = rate / FS; this.cutoff = Math.min(.47, 3400 / rate); this.radius = 16;
    this.buf = new Float32Array(0); this.base = 0; this.out = 0;
  }
  push(x) {
    if (this.rate === FS) return Float32Array.from(x);
    const m = new Float32Array(this.buf.length + x.length); m.set(this.buf); m.set(x, this.buf.length); this.buf = m;
    const end = this.base + this.buf.length, R = this.radius, res = [];
    for (;;) {
      const at = this.out * this.step, b = Math.floor(at);
      if (b + R >= end) break;
      let sum = 0, norm = 0;
      for (let tap = -R + 1; tap <= R; tap++) {
        const ix = b + tap; if (ix < this.base) continue;
        const dt = at - ix, sinc = Math.abs(dt) < 1e-10 ? 2 * this.cutoff : Math.sin(2 * Math.PI * this.cutoff * dt) / (Math.PI * dt);
        const w = .5 + .5 * Math.cos(Math.PI * dt / R); if (w <= 0) continue;
        const k = sinc * w; sum += this.buf[ix - this.base] * k; norm += k;
      }
      res.push(norm > 0 ? sum / norm : 0); this.out++;
    }
    const keep = Math.floor(this.out * this.step) - R - 1;
    if (keep > this.base) { this.buf = this.buf.slice(keep - this.base); this.base = keep; }
    return Float32Array.from(res);
  }
}

/** Démodulateur FSK ±85 Hz autour d'un centre, avec suivi de la cadence des bits. Produit des bits « souples »
 *  dans [-1, 1] (positif = tonalité haute). */
class FskDemod {
  constructor(center) {
    this.center = center; this.n = 0;
    this.w = [2 * Math.PI * (center - 85) / FS, 2 * Math.PI * (center + 85) / FS];
    this.ring = [new Float64Array(SPB * 2), new Float64Array(SPB * 2)];       // I/Q mélangés, sur un bit
    this.sum = [new Float64Array(2), new Float64Array(2)];
    this.d = new Float32Array(512); this.mag = 0;                          // historique du discriminant (512 éch.)
    this.next = null; this.bits = []; this.bitBase = 0; this.lockedPhase = false;
  }
  _d(t) { const i = Math.round(t); return this.d[((i % 512) + 512) % 512]; }
  push(x) {
    for (let k = 0; k < x.length; k++) {
      const v = x[k], n = this.n, slot = n % SPB;
      const e = [0, 0];
      for (let t = 0; t < 2; t++) {
        const r = this.ring[t], s = this.sum[t], ph = this.w[t] * n, re = v * Math.cos(ph), im = -v * Math.sin(ph);
        s[0] += re - r[2 * slot]; s[1] += im - r[2 * slot + 1]; r[2 * slot] = re; r[2 * slot + 1] = im;
        e[t] = s[0] * s[0] + s[1] * s[1];
      }
      this.d[n % 512] = (e[1] - e[0]) / (e[1] + e[0] + 1e-20);   // discriminant sur le bit qui se termine en n
      this.n++;
      if (this.next === null) { if (this.n >= 2 * SPB) this.next = this.n - 1; else continue; }
      if (this.n - 1 >= this.next + SPB / 2 + 2) this._bit();
    }
  }
  _bit() {
    // Échantillonnage en fin de bit (intégration sur 80 éch.). Erreur de phase mesurée seulement aux changements de bit :
    // la fenêtre centrée sur la frontière (t + 40) doit être équilibrée ; si elle penche vers le bit suivant, on est en
    // retard. Indépendant des motifs de bits (pas de biais sur les suites de caractères répétés).
    const t = this.next, s = this._d(t), prev = this.bits.length ? this.bits[this.bits.length - 1] : 0;
    this.bits.push(s);
    let corr = 0;
    if (prev * s < 0) {                                                // le bit précédent et celui-ci diffèrent
      const mid = this._d(t - SPB / 2);                                // fenêtre à cheval sur leur frontière
      const e = mid * Math.sign(s);                                    // > 0 : la fenêtre contient trop du bit courant → en retard
      corr = -Math.max(-2, Math.min(2, (this.bits.length < 200 ? 20 : 10) * e));
    }
    this.next = t + SPB + corr;
    if (this.bits.length > 4000) { this.bits.splice(0, 2000); this.bitBase += 2000; }
  }
  get bitCount() { return this.bitBase + this.bits.length; }
  bit(i) { return this.bits[i - this.bitBase]; }
}

function hardCode(dm, pos, flip) {
  let c = 0; for (let j = 0; j < 7; j++) { const b = dm.bit(pos + j); if ((b > 0) !== !!flip) c |= 1 << j; }
  return c;
}
/** Décision combinée des deux copies (DX et RX) : code valide de corrélation maximale avec les 14 bits souples. */
function combinedCode(dm, posA, posB, flip) {
  const sg = flip ? -1 : 1; let best = -1, bestV = -1e9, second = -1e9;
  for (let k = 0; k < VALID_CODES.length; k++) {
    const s = VALID_SIGNS[k]; let v = 0;
    for (let j = 0; j < 7; j++) { v += s[j] * dm.bit(posA + j) * sg; if (posB !== null) v += s[j] * dm.bit(posB + j) * sg; }
    if (v > bestV) { second = bestV; bestV = v; best = VALID_CODES[k]; } else if (v > second) second = v;
  }
  return {code: best, score: bestV / (posB !== null ? 14 : 7), margin: (bestV - second) / (posB !== null ? 14 : 7)};
}

// V0.2e : en réception réelle, le phasage observé en position DX est aussi le code 1100110 (noté <RC> dans la table),
// toujours avec α en position RX. Les deux formes sont reconnues, dans ce sens-là seulement (DX = β ou <RC>, RX = α) :
// accepter aussi le sens inverse laisse la synchro se poser sur la mauvaise parité pendant le phasage.
const PHASE_RC = 0b1100110, PHASE_DX = [PHASE_B, PHASE_RC];
function isPhasePair(ha, hb) { return PHASE_DX.includes(ha) && hb === PHASE_A; }
/** Décision sur les 14 bits souples, l'hypothèse « paire de phasage » comprise (renvoie alors α, qui n'affiche rien). */
function combinedPair(dm, posA, posB, flip) {
  const r = combinedCode(dm, posA, posB, flip), sg = flip ? -1 : 1;
  let best = r.score * 14, code = r.code, second = (r.score - r.margin) * 14;
  for (const P of PHASE_DX) {
    let v = 0; for (let j = 0; j < 7; j++) v += (((P >> j) & 1) ? 1 : -1) * dm.bit(posA + j) * sg + (((PHASE_A >> j) & 1) ? 1 : -1) * dm.bit(posB + j) * sg;
    if (v > best) { second = best; best = v; code = PHASE_A; } else if (v > second) second = v;
  }
  return {code, score: best / 14, margin: (best - second) / 14};
}

export class NavtexStream {
  constructor(rate, {centerHz = 'auto'} = {}) {
    this.rs = new StreamTo8k(rate); this.manual = centerHz !== 'auto' && Number.isFinite(+centerHz) ? +centerHz : null;
    this.hist = new Float32Array(FS * 10); this.histN = 0;            // 10 s d'audio à 8 kHz pour l'estimation du centre
    this.demods = []; this.lock = null; this.lastCenters = 0; this.samples8k = 0;
    this.text = ''; this.figs = false; this.messages = new Map(); this.scanFrom = 0; this.quality = [];
    this.stats = {chars: 0, erasures: 0, corrected: 0};
    this.events = [];                                                // journal : synchro, perte, recadrage
    this.rec = new Float32Array(FS * 120); this.recN = 0;            // 2 dernières minutes à 8 kHz (diagnostic)
    if (this.manual) this.demods = [new FskDemod(this.manual)];
  }
  _centers() {
    const n = Math.min(this.histN, this.hist.length), data = new Float32Array(n), w = this.histN % this.hist.length;
    if (this.histN <= this.hist.length) data.set(this.hist.subarray(0, n)); else { data.set(this.hist.subarray(w)); data.set(this.hist.subarray(0, w), this.hist.length - w); }
    return candidateCenters(data, 'auto', null).slice(0, 3);
  }
  push(x) {
    // Traitement par sous-blocs fixes : le résultat ne dépend pas de la taille des blocs fournis (micro ou fichier).
    const step = Math.max(256, Math.round(this.rs.rate / 16));
    for (let p = 0; p < x.length; p += step) this._push(x.subarray(p, Math.min(x.length, p + step)));
  }
  _push(x) {
    const y = this.rs.push(x);
    for (let i = 0; i < y.length; i++) { this.hist[this.histN % this.hist.length] = y[i]; this.histN++; this.rec[this.recN % this.rec.length] = y[i]; this.recN++; }
    this.samples8k += y.length;
    // Centre(s) candidat(s) : réévalués toutes les 5 s tant qu'aucune synchro n'est acquise.
    if (!this.manual && !this.lock && this.samples8k >= 4 * FS && this.samples8k - this.lastCenters >= 5 * FS) {
      this.lastCenters = this.samples8k;
      const want = this._centers();
      this.demods = want.map(c => this.demods.find(d => Math.abs(d.center - c) < 15) || new FskDemod(c));
      // un démodulateur ajouté en cours de route est amorcé avec les 10 dernières secondes (bloc courant compris)
      for (const d of this.demods) if (d.n === 0) { const back = Math.min(this.histN, this.hist.length); const tmp = new Float32Array(back);
        for (let i = 0; i < back; i++) tmp[i] = this.hist[(this.histN - back + i) % this.hist.length]; d.push(tmp); d.primed = true; }
    }
    for (const d of this.demods) { if (d.primed) { d.primed = false; continue; } d.push(y); }
    if (this.lock) this._decodeLocked(); else this._search();
  }
  // ------------------------------------------------------------------ acquisition du cadrage (sans synchro)
  _search() {
    let best = null;
    for (const dm of this.demods) {
      const N = dm.bitCount, span = 7 * 48;                            // 48 caractères = 24 paires DX/RX ≈ 3,4 s
      if (N - dm.bitBase < span + 7) continue;
      if (dm.lastSearch !== undefined && N - dm.lastSearch < 7) continue; dm.lastSearch = N;
      for (let flip = 0; flip < 2; flip++) for (let shift = 0; shift < 7; shift++) {
        const first = N - span - ((N - span - shift) % 7 + 7) % 7;       // position ≡ shift (mod 7)
        const codes = []; for (let p = first; p + 7 <= N; p += 7) codes.push(hardCode(dm, p, flip));
        let valid = 0; for (const c of codes) if (LETTERS[c] !== null) valid++;
        for (let par = 0; par < 2; par++) {
          let cmp = 0, match = 0;
          for (let i = par; i + 5 < codes.length; i += 2) { cmp++; if (codes[i] === codes[i + 5] && LETTERS[codes[i]] !== null) match++; }
          const v = valid / codes.length, m = match / Math.max(1, cmp), q = v + 1.6 * m;
          if (!best || q > best.q) best = {q, v, m, dm, flip, first, par};
        }
      }
    }
    if (!best || best.v < .80 || best.m < .45) return;
    // Synchro acquise : le premier caractère DX à sortir est celui de la fenêtre examinée (rien n'est perdu).
    const {dm, flip, first, par} = best; let startDX = first + 7 * par;
    // Après une perte sur ce même démodulateur : ne jamais réémettre un caractère déjà sorti ; coupure marquée « � ».
    const prev = this.prevLock;
    if (prev && prev.dm === dm) while (startDX < prev.next) startDX += 14;
    if (this.resumeAfter !== undefined) this._emit(-1);
    this.resumeAfter = undefined; this.prevLock = null;
    this.lock = {dm, flip, next: startDX, center: dm.center};
    this._event('synchro', `centre ${dm.center} Hz, inversion ${flip ? 'oui' : 'non'}, concordance ${Math.round(best.m * 100)} %`);
    this.demods = [dm]; this.quality = []; this._decodeLocked();
  }
  // ------------------------------------------------------------------ décodage synchronisé
  _decodeLocked() {
    const L = this.lock, dm = L.dm;
    while (L.next + 7 * 5 + 7 <= dm.bitCount) {                         // la copie RX (5 caractères plus loin) est arrivée
      if (L.next < dm.bitBase) { L.next += 14; continue; }
      const a = L.next, b = L.next + 35, ha = hardCode(dm, a, L.flip), hb = hardCode(dm, b, L.flip);
      const va = LETTERS[ha] !== null, vb = LETTERS[hb] !== null;
      let code;
      // Règle de la V0.1 conservée quand une copie est valide (DX d'abord, sinon RX) ; la combinaison souple des deux
      // copies n'intervient que lorsqu'aucune n'est valide, là où la V0.1 affichait « � ».
      // V0.2d → V0.2e : quand les deux copies ne concordent pas, la décision tient compte des 14 bits souples
      // (diagnostic terrain du 24/11 : « 07.6Q$ YTAEEMYMN » pour « 07.6W, 65-33.6N », copie DX valide mais fausse).
      //  - copies valides et identiques, ou paire de phasage → ce code ;
      //  - deux copies valides mais différentes → la copie la plus nette (corrélation souple sur ses 7 bits) ;
      //  - une seule copie valide → elle, sauf si la décision sur les 14 bits (paire de phasage comprise) désigne
      //    nettement un autre code (marge ≥ 0,04) ;
      //  - aucune copie valide → décision sur les 14 bits si elle est sûre, sinon « � » (comme avant).
      const r = combinedPair(dm, a, b, L.flip);
      if (va && vb && (ha === hb || isPhasePair(ha, hb))) code = ha;
      else if (va && vb) code = combinedCode(dm, b, null, L.flip).score > combinedCode(dm, a, null, L.flip).score ? hb : ha;
      else if (va || vb) { const h = va ? ha : hb; code = r.code !== h && r.margin >= .04 ? r.code : h; }
      else { code = r.score > .25 && r.margin > .04 ? r.code : -1; if (code >= 0) this.stats.corrected++; }
      // Qualité : les deux copies sont identiques, ou forment la paire de phasage β/α (DX ≠ RX par nature pendant le
      // phasage). Un cadrage décalé de quelques bits donne encore des codes « valides », mais plus de copies concordantes.
      const ok = va && vb && (ha === hb || isPhasePair(ha, hb));
      this.quality.push(ok ? 1 : 0); if (this.quality.length > 40) this.quality.shift();
      this._emit(code);
      if (this.quality[this.quality.length - 1]) this.good = {len: this.text.length, figs: this.figs, pos: L.next, dm};
      L.next += 14;
      // Glissement de bits (micro-coupure audio) : les copies DX/RX ne concordent presque plus sur les 8 derniers
      // caractères. On cherche un cadrage décalé de quelques bits qui concorde ; s'il existe, on bascule, on retire le
      // texte émis depuis le dernier caractère sûr et on le redécode avec le bon cadrage, sans perdre la synchro.
      const q = this.quality;
      if (q.length >= 8 && q.slice(-8).reduce((s, v) => s + v, 0) <= 2 && this._reframe()) continue;
      // Perte du signal : moins de 25 % de copies concordantes sur les 40 derniers caractères (bruit pur : environ 1 % ;
      // signal exploitable : plus de 60 %) → nouvelle recherche, sur ce centre comme sur les autres.
      if (q.length >= 40 && q.reduce((s, v) => s + v, 0) < 10) {
        this.prevLock = {dm, next: L.next}; this._event('perte', 'copies DX/RX concordantes < 25 % sur 40 caractères');
        this.lock = null; this.resumeAfter = this.text.length; this.lastCenters = this.manual ? 0 : this.samples8k - 5 * FS;
        if (this.manual) this.demods = [dm];
        dm.lastSearch = dm.bitCount; return;
      }
    }
  }
  _concord(dm, pos, flip) {
    const ha = hardCode(dm, pos, flip), hb = hardCode(dm, pos + 35, flip);
    return LETTERS[ha] !== null && LETTERS[hb] !== null && (ha === hb || isPhasePair(ha, hb));
  }
  _reframe() {
    const L = this.lock, dm = L.dm; let best = null;
    for (let d = -6; d <= 6; d++) {
      if (!d) continue;
      let n = 0;
      for (let j = 3; j <= 12; j++) { const p = L.next + d - 14 * j; if (p >= dm.bitBase && p + 42 <= dm.bitCount && this._concord(dm, p, L.flip)) n++; }
      if (n >= 7 && (!best || n > best.n)) best = {d, n};
    }
    if (!best) return false;
    const g = this.good;
    let p = L.next + best.d;
    if (g && g.dm === dm && g.len <= this.text.length && L.next - g.pos <= 60 * 14) {
      this.text = this.text.slice(0, g.len); this.figs = g.figs; this.scanFrom = Math.min(this.scanFrom, this.text.length);
      while (p - 14 > g.pos && p - 14 >= dm.bitBase) p -= 14;
      while (p <= g.pos) p += 14;
    }
    L.next = p; this.quality = []; this.stats.reframes = (this.stats.reframes || 0) + 1;
    this._event('recadrage', `glissement de ${best.d} bit(s) corrigé`);
    return true;
  }
  _event(type, detail) { this.events.push({t: +(this.samples8k / FS).toFixed(1), type, detail}); if (this.events.length > 300) { this.events.shift(); this.eventBase = (this.eventBase || 0) + 1; } }
  /** Les 2 dernières minutes d'audio telles que le décodeur les a reçues (8 kHz). */
  recording() {
    const n = Math.min(this.recN, this.rec.length), out = new Float32Array(n), w = this.recN % this.rec.length;
    if (this.recN <= this.rec.length) out.set(this.rec.subarray(0, n)); else { out.set(this.rec.subarray(w)); out.set(this.rec.subarray(0, w), this.rec.length - w); }
    return out;
  }
  _emit(code) {
    this.stats.chars++;
    if (code < 0) { this.stats.erasures++; this.text += '�'; }
    else {
      const ch = (this.figs ? FIGURES : LETTERS)[code];
      if (ch === '<FIGS>') this.figs = true; else if (ch === '<LTRS>') this.figs = false;
      else if (ch === '<ALPHA>' || ch === '<BETA>' || ch === '<RC>' || ch === '<CH32>' || ch === '\r') {}
      else if (ch) this.text += ch;
    }
    if (this.text.length > 300000) { const cut = this.text.length - 100000; this.text = this.text.slice(cut); this.scanFrom = Math.max(0, this.scanFrom - cut); }
  }
  /** Messages complets ZCZC … NNNN trouvés dans le texte cumulé (même extraction et même dédoublonnage que la V0.1). */
  collect() {
    const re = /ZCZC\s+([A-Z]{2}\d{2})[\s\S]*?NNNN/g; re.lastIndex = this.scanFrom; let m, end = this.scanFrom;
    while ((m = re.exec(this.text))) {
      const id = m[1], content = m[0].trim(), key = id + ':' + content.slice(0, 80);
      if (!this.messages.has(key) || this.messages.get(key).text.length < content.length) this.messages.set(key, {id, text: content});
      end = re.lastIndex;
    }
    // Reprendre la recherche au dernier « ZCZC » non refermé (message encore en cours).
    const open = this.text.lastIndexOf('ZCZC'); this.scanFrom = open >= end ? open : end;
    return [...this.messages.values()];
  }
  status() {
    const q = this.quality.length ? this.quality.reduce((s, v) => s + v, 0) / this.quality.length : 0;
    return {found: !!this.lock, centerHz: this.lock ? this.lock.center : (this.demods[0]?.center ?? null), valid: q, match: q};
  }
  /** Fin de fichier : décoder les derniers caractères dont la copie RX manque (copie DX seule). */
  flush() {
    const L = this.lock; if (!L) return; const dm = L.dm;
    while (L.next + 7 <= dm.bitCount) { const r = combinedCode(dm, L.next, null, L.flip); this._emit(r.score > .5 ? r.code : -1); L.next += 14; }
  }
}
