# HFtools WEFAX V0.7a — application WEFAX de la suite HFtools

## Installation dans la suite HFtools
Copier tout le contenu de ce dossier dans `/HFtools/wefax/` (remplacement intégral possible).
L'application suppose que l'accueil est en `/HFtools/` et la SSTV en `/HFtools/sstv/` (liens relatifs `../` et `../sstv/`).
Elle ne lit ni n'écrit rien dans `/HFtools/sstv/`, `/HFtools/ft8/` ni `/HFtools/cw/`.

## V0.7a : mode automatique et galerie
- Réglages › « Mode automatique et galerie » (case, désactivée par défaut ; durée maximale d'une carte 10/15/20 min).
- Après « Recevoir » (ou à la lecture d'un fichier), l'appli attend une transmission. Début d'une carte :
  signal APT de début (300 Hz, ≥ 3 s, IOC 576 ; 675 Hz signalé pour l'IOC 288) ou, à défaut, phasage cohérent
  (10 lignes). Fin : signal APT de fin (450 Hz, ≥ 3 s), nouveau début, nouveau phasage après 100 s de carte,
  durée maximale ou arrêt de la réception. Chaque carte (≥ 30 s) est enregistrée dans la galerie avec ses
  métadonnées PNG (début/fin détectés), puis l'appli attend la suivante.
- Détection dans les lignes décodées (`wefax-apt.js`) : à 120 LPM, 300/450/675 Hz donnent 150/225/337,5 périodes
  par ligne ; une ligne est « tonale » si plus de 30 % de sa puissance y est concentrée. Aucun changement
  du démodulateur ni des corrections.
- Galerie (`wefax-gallery.js`) : stockage local IndexedDB (base `hftools-wefax-galerie`), 60 cartes au plus ;
  PNG par carte, suppression, export de tout en ZIP. Rien n'est envoyé au serveur.
- Mesuré (moteur de l'appli, hors navigateur) : vos 5 enregistrements réels → tous les signaux présents détectés
  (début ×2, fin ×5), aucun faux ; 10 min de bruit → aucun ; session de synthèse de 3 cartes à 15 et 6 dB de S/B,
  avec réverbération, dérive et insertions → 3 cartes sur 3 (le signal de début manqué après 15 s de bruit avec
  égaliseur est rattrapé par le phasage).

## V0.6g : navigation multimode (aucun changement du décodage)
- Sélecteur de modes (même apparence, même place) : WEFAX = application actuelle ; SSTV ouvre `../sstv/` ;
  FT8 et CW visibles mais désactivés.
- Bloc « HFtools » de la barre supérieure = lien discret vers l'accueil `../`.
- Avant de quitter : si une réception est en cours, confirmation, puis arrêt propre (diagnostic finalisé, micro libéré,
  contexte audio fermé) et navigation normale. Départ par le bouton retour : le micro est libéré (pagehide).
- Service worker limité à `/HFtools/wefax/` ; cache `hftools-wefax-…` ; seuls les anciens caches WEFAX sont supprimés ;
  requêtes hors périmètre ignorées. Aucun service worker global.
- Mise à jour WEFAX : changer `CACHE` dans `service-worker.js` (et le `?v=` des scripts dans `index.html`).

## V0.6f-exp : réglages par défaut
- Déviation ±425 Hz (DWD), netteté « Fine », aide à l'accord et égaliseur d'échos cochés,
  étalonnage automatique des WAV, calage automatique, calage horizontal, compensation des ruptures,
  diagnostic de réception activé.
- Rubrique « Diagnostic de réception (expérimental) » renommée « Options d'enregistrement ».
- Clé de mémorisation des réglages changée (`hftools-exp-reglages-v06f`) : les réglages mémorisés
  par la V0.6e ne masquent pas ces nouveaux défauts ; ensuite, les choix de l'utilisateur sont mémorisés.
- Décodage, corrections et diagnostic inchangés par rapport à la V0.6e-exp. V0.5g non modifiée.
- Aide à l'accord plus sûre : un pic ne compte que s'il dépasse le bruit de 15 dB (au lieu de 12) et si l'écart
  noir-blanc est cohérent à 40 Hz près (au lieu de 80) ; sinon seul le pic le plus fort sert et le triangle douteux
  n'est pas dessiné. Dernière mesure maintenue 3 s pendant un fading. Cause : sur une carte DWD, le noir (traits fins)
  ne donne pas de pic (≈ 1 dB) ; une bosse de bruit près de 1475 Hz était prise pour le noir.
  Mesuré (WAV DWD du 23/11) : phasage → pics 1485 et 2307 Hz, écart affiché ≈ 0 ; carte → blanc seul 2309 Hz,
  écart −13 à −19 Hz ; mires de synthèse +50 / −100 Hz inchangées.

# (V0.6e-exp)

## Nouveauté V0.6e-exp
- **Réparation de la ligne de rupture** (`wefax-repair.js`, affichage et PNG uniquement, liée à « Compenser les ruptures
  validées ») : la ligne qui contient les échantillons ajoutés/perdus ne correspond ni à la précédente ni à la suivante.
  Pour chaque rupture validée, la ligne r-1 ou r est remplacée par la moyenne de ses voisines seulement si elle s'en écarte
  d'au moins 6 niveaux et 2,5 fois plus que les voisines entre elles. Les lignes décodées ne sont jamais modifiées.
  Mesuré : 3 réceptions Android réelles → la ligne touchée est réparée (644, 690, 203) ; mires de synthèse avec ruptures
  connues → 55 lignes sur 57 plus proches de la référence propre (écart moyen 14-24 → 2-8 niveaux).
- Le rapport indique « ligne N réparée à l'affichage » pour chaque rupture concernée.
- **Déviation ±425 Hz (DWD)** ajoutée au choix de la déviation (400 norme, 425 DWD, 150) ; la déviation est mémorisée.
- **Stations WEFAX en Europe** (`wefax-stations.js`, dans les réglages) : DWD Pinneberg, Northwood GYA, Athènes SVJ4,
  Mourmansk RBW, Boston NMF (DX). Pour chaque station : état (confirmé / probable / incertain), fréquences en USB
  (publiée − 1,9 kHz) touchables (détail + copie), horaires UTC avec indication « en cours », et bouton qui applique
  IOC, LPM, déviation et inversion (désactivé pendant une réception). Sources : guide NOAA de mars 2025, programme DWD,
  relevés d'écouteurs ; informations vérifiées le 23/11/2026.
- **Aide à l'accord** (`wefax-tuning.js`, `tuning-v06e.css`) en bas de la carte, pendant la réception en direct :
  spectre 1100-2700 Hz, deux repères pointillés aux fréquences attendues (centre ∓ déviation : 1500 Hz noir, 2300 Hz blanc),
  triangles aux pics mesurés et écart incrusté au centre (vert ≤ 20 Hz, orange ≤ 60 Hz, rouge au-delà ; « trop haut/bas »).
  Bande compacte (≈ 44 px en portrait, ≈ 33 px en paysage) : l'écran principal tient sans défilement de 360×640 à 915×412
  (mesuré dans Chrome de bureau en émulation mobile ; à confirmer sous Firefox Android).
  Branchée en parallèle (AnalyserNode) : décodage, WAV et diagnostic inchangés. Désactivable (Réglages du WEFAX, mémorisé).
  Mesuré (Chrome de bureau, faux micro) : mires décalées de +50 et −100 Hz → +50 et −100 Hz affichés ; votre réception
  du 23/11 → « Accord correct » (−8 à +12 Hz). Les premières secondes (signal de début APT) ne sont pas significatives.

# (V0.6d-exp)

## Nouveautés V0.6d-exp
- Détection des ruptures plus sensible quand le contenu change vite (comparaison de blocs de 4 lignes, 3 confirmations
  concordantes acceptées) ; toujours 0 fausse rupture sur les 18 signaux de référence.
- « Compenser les ruptures validées » activé par défaut (décochable).
- Réglages expérimentaux mémorisés sur le téléphone (localStorage) : netteté, égaliseur, corrections, diagnostic.
- Conseil affiché : réception par micro → égaliseur d'échos + netteté Fine (meilleur résultat mesuré).

# (V0.6c-exp) (P0, P1, P2 + recalage rapide + netteté + égaliseur d'échos)

## Nouveauté V0.6c-exp
- **Égaliseur d'échos** (`wefax-cma.js`, case dans « Réglages du WEFAX », désactivé par défaut) : CMA normalisé de 12 ms
  appliqué entre la sonde (le WAV enregistré reste brut) et le décodeur, dont les filtres ne changent pas.
  Mesuré sur la réception Android du 23/11 : dépassement 14 → 5 %, bruit dans le blanc ÷ 2, écart noir/blanc de 15 dB compensé.
  À réserver à la réception acoustique (téléphone près d'un haut-parleur).

# (V0.6b-exp)

## Nouveautés V0.6b-exp (par rapport à la V0.6a-exp)
- **Recalage horizontal rapide** sous la carte (curseur, boutons ±1 et ±10 px, remise à zéro). C'est le même réglage que
  « Décalage horizontal » des réglages ; il ne touche ni au signal ni à la mesure, seulement à l'affichage et au PNG.
- **Netteté du démodulateur** (Réglages du WEFAX) : « Standard » = filtrage V0.5g **identique à l'octet près** (par défaut) ;
  « Intermédiaire » (lissage 500 Hz) ; « Fine » (Butterworth ordre 4 à 1000 Hz sur I/Q + lissage 800 Hz).
  Plus net = plus de bruit et d'échos visibles. Mesures dans le compte rendu.
- Cache PWA `hftools-v06b-exp-*` : remplace les caches d'essai V0.6*, ne touche jamais à la V0.5g.

---
Historique V0.6a-exp :

Version d'essai **séparée** de la V0.5g, qui reste la référence et n'est pas modifiée.
À installer dans un **dossier HTTPS distinct** (ex. `/hftools-exp/`), sans écraser la V0.5g.
Cache PWA distinct (`hftools-v06a-exp-*`) : il ne supprime pas les caches de la V0.5g et la V0.5g ne supprime pas le sien.
Nom installé : « HFtools exp ».

## Ce qui change par rapport à la V0.5g
- **Filtres de démodulation FM : inchangés** (`wefax-core.js` identique octet pour octet).
- **P2 — `wefax-drift.js`** : mesure de la période réelle des lignes (dérive en ppm ± incertitude) par corrélation entre lignes,
  séparée des **ruptures ponctuelles** (pertes/ajouts d'échantillons, datées et chiffrées). Une correction n'est appliquée
  qu'après validation, et seulement si elle est significative.
- **P1 — `wefax-sync-safe.js`** : calage horizontal uniquement sur repère confirmé (phasage strict, ou marge sombre stable
  pendant 96 s). Les motifs d'une mire sont rejetés. Plus aucune pente estimée sur un repère douteux.
- **P0 — `wefax-probe.js`, `wefax-diag.js`, `wefax-worklet-exp.js`** : diagnostic de réception désactivable,
  enregistrement facultatif du signal exactement remis au décodeur, rapport exportable (texte + JSON), WAV exportable.
- Étalonnage des WAV PCM : par la mesure P2 (`wefax-calibration-p2.js`) au lieu de l'ancien estimateur, qui se trompait
  sur une mire.
- Bloc AudioWorklet sans canal : remplacé par des zéros (le temps est conservé) au lieu d'être ignoré ; il est compté.
- PNG : métadonnées de provenance (version, réglages, corrections) ; pixels inchangés.

## Réglages ajoutés
- « Corriger l'image » : calage horizontal, redressement de la dérive, compensation des ruptures (cases séparées, sous la case
  principale existante qui désactive tout). Cocher/décocher redessine la même réception.
- « Diagnostic de réception (expérimental) » : activer/désactiver, enregistrer le WAV, durée maximale, exporter rapport et WAV.

Fichiers retirés de ce dossier (non utilisés par cette version) : `wefax-sync.js`, `wefax-calibration.js`, `wefax-worklet.js`.
