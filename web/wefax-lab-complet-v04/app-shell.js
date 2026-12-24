import {RADIO_MODES, HOME_HREF} from './radio-modes.js';
const byId = id => document.getElementById(id);
const modeDialog=byId('modeDialog'),modeToggle=byId('modeToggle'),modeClose=byId('modeClose');
// Navigation vers une autre application HFtools : arrêt propre de la réception
// (micro libéré, audio fermé) puis navigation normale du navigateur.
// app.js répond à l'événement « hftools:leave » en ajoutant sa promesse d'arrêt dans detail.wait.
async function leaveTo(href){
 const detail={running:false,wait:[]};
 document.dispatchEvent(new CustomEvent('hftools:query',{detail}));
 if(detail.running && !window.confirm('Une réception est en cours. L’arrêter et quitter WEFAX ?\nL’image non exportée sera perdue.')) return;
 const leave={wait:[]};
 document.dispatchEvent(new CustomEvent('hftools:leave',{detail:leave}));
 try{ await Promise.race([Promise.all(leave.wait),new Promise(r=>setTimeout(r,1500))]); }catch(_){}
 window.location.assign(href);
}
for (const mode of RADIO_MODES) {
 const button=document.createElement('button');
 const current=mode.ready && !mode.href;
 button.type='button';button.className='mode-entry'+(current?' active':'');
 button.disabled=!mode.ready;
 button.setAttribute('aria-label',mode.label+(current?' actif':mode.ready?' : ouvrir':' à venir'));
 const title=document.createElement('strong');title.textContent=mode.label;
 const info=document.createElement('small');info.textContent=mode.hint;
 button.append(title,info);
 if (current) button.addEventListener('click',()=>modeDialog.close());
 else if (mode.ready) button.addEventListener('click',()=>{modeDialog.close();leaveTo(mode.href);});
 byId('modeList').append(button);
}
// Retour discret à l'accueil HFtools : le bloc « HFtools » de la barre supérieure.
const homeLink=byId('homeLink');
if(homeLink){homeLink.href=HOME_HREF;homeLink.addEventListener('click',e=>{e.preventDefault();leaveTo(HOME_HREF);});}
modeToggle.addEventListener('click',()=>modeDialog.showModal());
modeClose.addEventListener('click',()=>modeDialog.close());
modeDialog.addEventListener('click',e=>{if(e.target===modeDialog)modeDialog.close();});
modeDialog.addEventListener('close',()=>modeToggle.focus({preventScroll:true}));
const fsButton=byId('fullscreenToggle');
const updateFullScreen=()=>{
 const active=!!document.fullscreenElement;
 fsButton.setAttribute('aria-label',active?'Quitter le plein écran':'Passer en plein écran');
 fsButton.title=active?'Quitter le plein écran':'Plein écran';
};
fsButton.addEventListener('click',async()=>{
 try {
  if(document.fullscreenElement) await document.exitFullscreen();
  else if(document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
  else throw new Error('Plein écran non disponible dans ce navigateur.');
 }catch(e){
  const msg=byId('message');
  if(msg) msg.textContent='Plein écran indisponible ici ; utilisez « Ajouter à l’écran d’accueil » si proposé par le navigateur.';
 }
 updateFullScreen();
});
document.addEventListener('fullscreenchange',updateFullScreen);
updateFullScreen();
// L’installation sur Android dépend du navigateur. Aucun faux bouton d’installation.
if('serviceWorker' in navigator && window.isSecureContext){
 window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js',{scope:'./'}).catch(()=>{}),{once:true});
}
