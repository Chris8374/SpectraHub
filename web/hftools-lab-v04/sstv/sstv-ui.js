const dialog=document.getElementById('settingsDialog');
const open=document.getElementById('settingsToggle'),close=document.getElementById('settingsClose');
open.addEventListener('click',()=>{dialog.showModal();document.body.classList.add('settings-modal-open');});
close.addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{document.body.classList.remove('settings-modal-open');open.focus({preventScroll:true});});
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
