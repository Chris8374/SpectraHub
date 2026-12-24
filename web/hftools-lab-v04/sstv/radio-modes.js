// Navigation du portail HFtools. Les décodeurs restent physiquement indépendants.
export const RADIO_MODES = Object.freeze([
  {id:'wefax',label:'WEFAX',hint:'Fax météo · V0.6e expérimentale',ready:true,href:'../wefax/'},
  {id:'sstv',label:'SSTV',hint:'Images radio · laboratoire V0.1',ready:true,href:'../sstv/'},
  {id:'ft8',label:'FT8',hint:'Messages numériques · à venir',ready:false,href:null},
  {id:'cw',label:'CW',hint:'Télégraphie Morse · à venir',ready:false,href:null},
]);
