// HFtools V0.6f-exp — stations WEFAX audibles en Europe (informations vérifiées le 23/11/2026).
//
// Fréquences « publiées » = fréquences assignées (centre du signal FAX), sauf mention contraire.
// Réception en BLU supérieure (USB) : afficher la fréquence publiée − 1,9 kHz (tonalité centrale 1900 Hz).
// Les horaires sont en UTC. Les états indiquent ce qui est confirmé ou non : les listes officielles
// ne sont pas toujours à jour (le guide NOAA le précise lui-même).

export const STATIONS = [
  {
    id: 'dwd', short: 'DWD', name: 'DWD Pinneberg (Allemagne)', calls: 'DDH3 · DDK3 · DDK6',
    status: 'active', statusText: 'Active : réception confirmée avec HFtools le 23/11/2026 (DDK3).',
    shift: 425, ioc: 576, lpm: 120, invert: false,
    coverage: 'Atlantique Nord, Europe, mer du Nord, Baltique, Méditerranée',
    frequencies: [
      {khz: 3855, call: 'DDH3', hours: null},
      {khz: 7880, call: 'DDK3', hours: null},
      {khz: 13882.5, call: 'DDK6', hours: null},
    ],
    notes: 'Déviation ±425 Hz (blanc +425, noir −425). Programme quotidien publié par le DWD (dwd.de, « Radiofax ») ; premières cartes vers 04h30 UTC.',
    source: 'Guide NOAA « Worldwide Marine Radiofacsimile Broadcast Schedules » (mars 2025) ; programme DWD.',
  },
  {
    id: 'gya', short: 'GYA', name: 'Northwood (Royaume-Uni)', calls: 'GYA',
    status: 'probable', statusText: 'Probablement active : signalée par des écouteurs, sans date récente certaine.',
    shift: 400, ioc: 576, lpm: 120, invert: false,
    coverage: 'Atlantique Nord-Est, Europe (cartes du Met Office pour la Royal Navy)',
    frequencies: [
      {khz: 2618.5, call: 'GYA', hours: [22, 5]},
      {khz: 4610, call: 'GYA', hours: null},
      {khz: 8040, call: 'GYA', hours: null, note: 'fréquence alternative 24 h'},
      {khz: 11086.5, call: 'GYA', hours: [6, 20]},
    ],
    notes: 'Déviation non précisée dans le guide NOAA : ±400 Hz (norme) par défaut.',
    source: 'Guide NOAA (mars 2025, informations datées du 05/01/2022).',
  },
  {
    id: 'svj4', short: 'SVJ4', name: 'Athènes (Grèce)', calls: 'SVJ4',
    status: 'incertaine', statusText: 'État incertain : listée par la NOAA en 2025, mais avec des informations de 2019 ; pas d’écoute récente trouvée.',
    shift: 400, ioc: 576, lpm: 120, invert: false,
    coverage: 'Méditerranée, mer Égée',
    frequencies: [
      {khz: 4482.9, call: 'SVJ4', hours: null, dialGiven: 4481},
      {khz: 8106.9, call: 'SVJ4', hours: null, dialGiven: 8105},
    ],
    notes: 'La NOAA publie 4481 et 8105 kHz en précisant que la fréquence centrale est 1,9 kHz plus haut : ce sont donc déjà les fréquences à afficher en USB.',
    source: 'Guide NOAA (mars 2025, informations datées de 01/2019).',
  },
  {
    id: 'rbw', short: 'RBW', name: 'Mourmansk (Russie)', calls: 'RBW',
    status: 'incertaine', statusText: 'État incertain : la NOAA indique que le programme « n’est peut-être plus diffusé » ; une carte a été reçue sur 8444 kHz en octobre 2024.',
    shift: 400, ioc: 576, lpm: 120, invert: true,
    coverage: 'Mer de Barents, Arctique',
    frequencies: [
      {khz: 5336, call: 'RBW41', hours: null},
      {khz: 6445.5, call: 'RBW', hours: null},
      {khz: 7908.8, call: 'RBW', hours: [19, 6]},
      {khz: 10130, call: 'RBW48', hours: [6, 19]},
      {khz: 8444, call: 'RBW', hours: null, note: 'reçue en octobre 2024 vers 20h UTC'},
    ],
    notes: 'Signalée avec une déviation inversée : « Inverser noir et blanc » est coché par ce préréglage. Cartes souvent en 90 ou 120 lignes/minute.',
    source: 'Guide NOAA (mars 2025) ; relevés d’écouteurs (HFUnderground).',
  },
  {
    id: 'nmf', short: 'NMF', name: 'Boston (États-Unis) — DX transatlantique', calls: 'NMF (US Coast Guard)',
    status: 'active-dx', statusText: 'Active aux États-Unis ; audible en Europe surtout la nuit, selon la propagation.',
    shift: 400, ioc: 576, lpm: 120, invert: false,
    coverage: 'Atlantique Nord-Ouest',
    frequencies: [
      {khz: 4235, call: 'NMF', hours: [2.5, 10.65]},
      {khz: 6340.5, call: 'NMF', hours: null},
      {khz: 9110, call: 'NMF', hours: null},
      {khz: 12750, call: 'NMF', hours: [14, 22.65]},
    ],
    notes: 'Puissance 4 kW : réception en Europe possible mais irrégulière.',
    source: 'Guide NOAA (mars 2025).',
  },
];

/** Fréquence à afficher en USB (kHz). */
export function dialKhz(f) { return f.dialGiven ?? Math.round((f.khz - 1.9) * 10) / 10; }

/** Indication générale de propagation (non spécifique à la station). */
export function bandHint(khz) {
  if (khz < 5000) return 'plutôt la nuit et en hiver';
  if (khz < 10000) return 'jour et nuit selon la distance';
  return 'plutôt le jour';
}

/** true / false si la fréquence a un horaire et qu'il est ouvert ou fermé à l'heure UTC donnée ; null si 24 h ou inconnu. */
export function onAirNow(f, date = new Date()) {
  if (!f.hours) return null;
  const h = date.getUTCHours() + date.getUTCMinutes() / 60;
  const [a, b] = f.hours;
  return a < b ? (h >= a && h < b) : (h >= a || h < b);
}

function fmtKhz(v) { return String(v).replace('.', ','); }
function fmtHours([a, b]) {
  const p = x => `${String(Math.floor(x)).padStart(2, '0')}h${String(Math.round((x % 1) * 60)).padStart(2, '0')}`;
  return `${p(a)}–${p(b)} UTC`;
}

/**
 * Construit la liste dans `root`. onApply(station) applique les réglages de la station ;
 * onCopy(text) copie une fréquence.
 */
export function renderStations(root, {onApply, onCopy}) {
  root.textContent = '';
  const now = new Date();
  const utc = `${String(now.getUTCHours()).padStart(2, '0')}h${String(now.getUTCMinutes()).padStart(2, '0')} UTC`;
  const head = document.createElement('p');
  head.className = 'tip';
  head.textContent = `Toucher une fréquence pour voir le détail et la copier. En BLU (USB), régler le récepteur 1,9 kHz sous la fréquence publiée. Il est ${utc}.`;
  root.append(head);
  for (const s of STATIONS) {
    const card = document.createElement('details');
    card.className = 'station';
    const sum = document.createElement('summary');
    sum.innerHTML = `<span class="st-dot" data-status="${s.status}"></span><span class="st-name"></span><span class="st-calls"></span>`;
    sum.querySelector('.st-name').textContent = s.name;
    sum.querySelector('.st-calls').textContent = s.calls;
    card.append(sum);
    const body = document.createElement('div');
    body.className = 'st-body';
    const p = (cls, text) => { const e = document.createElement('p'); e.className = cls; e.textContent = text; body.append(e); return e; };
    p('st-status', s.statusText);
    p('st-meta', `${s.lpm} lignes/min · IOC ${s.ioc} · déviation ±${s.shift} Hz${s.invert ? ' · inversée' : ''} · ${s.coverage}`);
    const list = document.createElement('div');
    list.className = 'st-freqs';
    const detail = document.createElement('p');
    detail.className = 'st-detail';
    detail.hidden = true;
    for (const f of s.frequencies) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-freq';
      const live = onAirNow(f, now);
      if (live === true) b.dataset.now = 'on';
      if (live === false) b.dataset.now = 'off';
      b.innerHTML = `<strong></strong><small></small>`;
      b.querySelector('strong').textContent = `${fmtKhz(dialKhz(f))} USB`;
      b.querySelector('small').textContent = f.hours ? fmtHours(f.hours) : (f.note ? f.note : 'horaire selon programme');
      b.addEventListener('click', () => {
        for (const o of list.children) o.classList.toggle('selected', o === b);
        const publ = f.dialGiven ? `${fmtKhz(f.dialGiven)} kHz publiée (déjà la fréquence USB)` : `${fmtKhz(f.khz)} kHz publiée`;
        const when = f.hours ? `émission ${fmtHours(f.hours)}, ${live ? 'en cours à cette heure' : 'hors horaire à cette heure'}` : 'horaire : voir le programme de la station';
        detail.textContent = `${f.call} · ${publ} → récepteur en USB sur ${fmtKhz(dialKhz(f))} kHz (copiée). ${when[0].toUpperCase() + when.slice(1)}. Bande : ${bandHint(f.khz)} (indication générale).${f.note && f.hours ? ' ' + f.note + '.' : ''}`;
        detail.hidden = false;
        onCopy(String(dialKhz(f)));
      });
      list.append(b);
    }
    body.append(list, detail);
    p('st-notes', s.notes);
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'btn-alt st-apply';
    apply.textContent = `Appliquer les réglages ${s.short} (±${s.shift} Hz${s.invert ? ', inversé' : ''})`;
    apply.addEventListener('click', () => onApply(s));
    body.append(apply);
    p('st-source', `Source : ${s.source}`);
    card.append(body);
    root.append(card);
  }
}
