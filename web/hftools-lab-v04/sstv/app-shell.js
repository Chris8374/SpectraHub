import {RADIO_MODES} from './radio-modes.js';
const byId = id => document.getElementById(id);
const modeDialog=byId('modeDialog'),modeToggle=byId('modeToggle'),modeClose=byId('modeClose');
const current = document.documentElement.dataset.mode || '';
if (modeDialog && modeToggle && modeClose) {
  const home = document.createElement('a');
  home.className = 'mode-home-link'; home.href = '../';
  home.textContent = '⌂  Accueil HFtools';
  home.setAttribute('aria-label','Revenir à l’accueil HFtools');
  byId('modeList').before(home);
  for (const mode of RADIO_MODES) {
    const button=document.createElement('button');
    button.type='button';
    button.className='mode-entry'+(mode.id===current?' active':'');
    button.disabled=!mode.ready;
    button.setAttribute('aria-label',mode.label+(mode.ready?' disponible':' à venir'));
    if (mode.id===current) button.setAttribute('aria-current','page');
    const title=document.createElement('strong');title.textContent=mode.label;
    const info=document.createElement('small');info.textContent=mode.hint;
    button.append(title,info);
    if(mode.ready) button.addEventListener('click',()=>{
      if(mode.id===current) modeDialog.close();
      else window.location.assign(mode.href);
    });
    byId('modeList').append(button);
  }
  modeToggle.addEventListener('click',()=>modeDialog.showModal());
  modeClose.addEventListener('click',()=>modeDialog.close());
  modeDialog.addEventListener('click',e=>{if(e.target===modeDialog)modeDialog.close();});
  modeDialog.addEventListener('close',()=>modeToggle.focus({preventScroll:true}));
}
const fsButton=byId('fullscreenToggle');
if(fsButton){
 const update=()=>{const active=!!document.fullscreenElement;
  fsButton.setAttribute('aria-label',active?'Quitter le plein écran':'Passer en plein écran');
  fsButton.title=active?'Quitter le plein écran':'Plein écran';};
 fsButton.addEventListener('click',async()=>{
   try {if(document.fullscreenElement) await document.exitFullscreen();
        else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();
        else throw new Error('Plein écran non disponible');}
   catch(e){const msg=byId('message');if(msg)msg.textContent='Plein écran indisponible ; utiliser l’option d’installation proposée par le navigateur.';}
   update();});
 document.addEventListener('fullscreenchange',update);update();
}
if('serviceWorker' in navigator && window.isSecureContext){
 // Laboratoire : ne pas installer de service worker qui figerait une ancienne copie.
}
