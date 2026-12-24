'use strict';
// Choix du module WDSP selon le navigateur : SIMD si disponible, sinon la même version sans SIMD.
// Les deux donnent exactement le même son que le module d'origine. « ?moteur=scalaire » force le second, pour les essais.
const WDSP_SIMD=new URL(self.location.href).searchParams.get('moteur')!=='scalaire'&&WebAssembly.validate(new Uint8Array(
  [0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));
const WDSP_FILE=(p,base)=>new URL(p==='wdsp.wasm'?(WDSP_SIMD?'wdsp-simd.wasm':'wdsp-scalaire.wasm'):p,base).href;
