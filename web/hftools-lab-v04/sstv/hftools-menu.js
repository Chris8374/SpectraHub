/* HFtools — menu commun des modes radio.
 * Fichier IDENTIQUE dans chaque dossier : /sdr/hftools-lab-v04/wefax/, /sdr/hftools-lab-v04/navtex/, /sdr/hftools-lab-v04/sstv/, /sdr/hftools-lab-v04/ft8/.
 * Pour ajouter, retirer ou réordonner un mode : modifier la liste ci-dessous, puis recopier ce fichier partout.
 *
 * Chargé en dernier par index.html (<script src="hftools-menu.js?v=1" defer></script>), il remplace le contenu de
 * l'élément #modeList construit par l'application. Le mode courant est reconnu d'après l'adresse de la page.
 * Avant de quitter la page, il demande à l'application si une réception est en cours (événements « hftools:query » et
 * « hftools:leave », déjà utilisés par WEFAX) ; une application qui ne les écoute pas est quittée directement.
 * Sans ce fichier (absent du cache hors ligne, par exemple), le menu d'origine de l'application reste en place.
 * Le menu est le même sur toutes les pages : les 4 modes, dans le même ordre, tous disponibles (fond vert), avec la
 * même note en bas de la boîte. Le mode de la page ouverte est indiqué au lecteur d'écran (aria-current). */
(function () {
  'use strict';
  var MODES = [
    {id: 'wefax',  label: 'WEFAX',  hint: 'Fax météo HF',       href: '/sdr/hftools-lab-v04/wefax/'},
    {id: 'navtex', label: 'NAVTEX', hint: 'Messages maritimes', href: '/sdr/hftools-lab-v04/navtex/'},
    {id: 'sstv',   label: 'SSTV',   hint: 'Images radio',       href: '/sdr/hftools-lab-v04/sstv/'},
    {id: 'ft8',    label: 'FT8',    hint: 'Trames numériques',  href: '/sdr/hftools-lab-v04/ft8/'}
  ];
  window.HFTOOLS_MODES = MODES;
  window.HFTOOLS_HOME = '/sdr/hftools-lab-v04/';

  // Mode courant : dossier /sdr/hftools-lab-v04/<id>/ (une variante de laboratoire /sdr/hftools-lab-v04/<id>-xxx/ compte aussi).
  function currentId() {
    var m = /\/hftools-lab-v04\/([a-z0-9]+)\//i.exec(location.pathname);
    return m ? m[1].toLowerCase() : null;
  }

  function leaveTo(href) {
    if (window.parent !== window) {
      var match = href.match(/\/(wefax|navtex|sstv|ft8)\/?$/);
      if (match) {
        window.parent.postMessage({type:'F5PGP_HFTOOLS_NAV_V1',mode:match[1]},location.origin);
        return;
      }
    }
    var query = {running: false, wait: []};
    document.dispatchEvent(new CustomEvent('hftools:query', {detail: query}));
    if (query.running && !window.confirm('Une réception est en cours. L’arrêter et changer de mode ?')) return;
    var leave = {wait: []};
    document.dispatchEvent(new CustomEvent('hftools:leave', {detail: leave}));
    Promise.race([Promise.all(leave.wait), new Promise(function (r) { setTimeout(r, 1500); })])
      .catch(function () {}).then(function () { window.location.assign(href); });
  }

  var NOTE = 'Chaque mode est une application HFtools indépendante, ouverte dans sa propre page.';

  function build(list) {
    var dialog = document.getElementById('modeDialog'), here = currentId();
    var frag = document.createDocumentFragment();
    MODES.forEach(function (mode) {
      var b = document.createElement('button'), current = mode.id === here;
      b.type = 'button';
      b.className = 'mode-entry active';                 // tous les modes sont disponibles
      b.setAttribute('data-hftools-menu', mode.id);
      b.setAttribute('aria-label', mode.label + (current ? ' : mode actuel' : ' : ouvrir'));
      if (current) b.setAttribute('aria-current', 'page');
      var title = document.createElement('strong'); title.textContent = mode.label;
      var info = document.createElement('small'); info.textContent = mode.hint;
      b.appendChild(title); b.appendChild(info);
      b.addEventListener('click', function () {
        if (dialog && dialog.open) dialog.close();
        if (!current) leaveTo(mode.href);
      });
      frag.appendChild(b);
    });
    list.replaceChildren(frag);
    var note = dialog && dialog.querySelector('.mode-note');
    if (note) note.textContent = NOTE;
  }

  function install() {
    var list = document.getElementById('modeList');
    if (!list) return;                                   // page sans menu des modes : rien à faire
    build(list);
    // Si l'application reconstruit son ancien menu plus tard, on remet le menu commun.
    new MutationObserver(function () {
      var kids = list.children, foreign = false;
      for (var i = 0; i < kids.length; i++) if (!kids[i].hasAttribute('data-hftools-menu')) foreign = true;
      if (foreign || kids.length !== MODES.length) build(list);
    }).observe(list, {childList: true});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
