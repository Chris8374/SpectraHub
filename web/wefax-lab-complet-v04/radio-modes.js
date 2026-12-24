// Applications de la suite HFtools. Chaque mode est une application indépendante,
// ouverte par navigation normale (aucun moteur d'un autre mode n'est chargé ici).
// href relatif à /HFtools/wefax/ ; null = application courante ; ready:false = à venir (désactivé).
export const RADIO_MODES = Object.freeze([
  {id:'wefax',label:'WEFAX',hint:'Fax météo HF · application actuelle',ready:true,href:null},
  {id:'sstv',label:'SSTV',hint:'Images radio · ouvrir le décodeur',ready:true,href:'../sstv/'},
  {id:'ft8',label:'FT8',hint:'Trames numériques · à venir',ready:false,href:null},
  {id:'cw',label:'CW',hint:'Télégraphie Morse · à venir',ready:false,href:null},
]);
export const HOME_HREF = '../';
