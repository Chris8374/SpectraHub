# Inventaire HFtools WEFAX V0.7a (par rapport à la V0.6g)

## Fichiers ajoutés (2)
| Fichier | Rôle |
|---|---|
| wefax-apt.js | Détection des signaux APT de début (300/675 Hz) et de fin (450 Hz), et du phasage, dans les lignes décodées (lecture seule) |
| wefax-gallery.js | Galerie locale (IndexedDB `hftools-wefax-galerie`), vignettes, export ZIP |

## Fichiers modifiés (8)
| Fichier | Modification |
|---|---|
| app.js | Mode automatique ajouté en fin de fichier ; 5 points d'accroche : imports, mémorisation des 2 nouveaux réglages, liste des éléments, `autoBegin()` au début d'une réception/lecture, `autoOnStop()` au début de `stopInput()`, renvoi des lignes au mode automatique dans `receiveLine()` (et diagnostic non doublé lors des relectures internes). Mode désactivé : comportement inchangé |
| index.html | Rubrique « Mode automatique et galerie » dans les réglages ; version v0.7a |
| tuning-v06e.css | Styles de la galerie (ajout en fin de fichier) |
| service-worker.js | Cache `hftools-wefax-v07a-1` ; 2 nouveaux fichiers en cache |
| wefax-diag.js | Constante de version uniquement |
| manifest.json | Description (version) |
| README.md, INVENTAIRE_V0_7a.md | Notes |

## Inchangés
Démodulation, reconstruction, synchronisation, dérive, ruptures, netteté, égaliseur, diagnostic (hors version),
aide à l'accord, stations, navigation multimode, service worker limité à /HFtools/wefax/.

## Vérifications
- Moteur de l'appli hors navigateur : 5 enregistrements réels → 2 débuts et 5 fins détectés, 0 faux ; 10 min de bruit → 0 ;
  3 cartes de synthèse enchaînées (15 dB, 6 dB, réverbération + dérive −94 ppm + insertions) → 3/3.
- Chrome de bureau (format smartphone, maquette /HFtools/) :
  - lecture de fichier, mode auto : session de 3 cartes → 3 cartes en galerie (360 lignes, début et fin par signaux APT),
    ZIP valide, PNG avec métadonnées ; DWD du 23/11 11h35 → 1 carte (début par le phasage) ; mire YouTube → 1 carte ;
    DWD 11h15 pris en cours de carte → aucune carte (comportement prévu) ;
  - réception en direct (faux micro), mode auto : 2 cartes enchaînées → 2 cartes en galerie, sans erreur ;
  - mode auto désactivé : image identique pixel pour pixel à la V0.6f ; écran sans défilement (9 tailles) ;
    navigation WEFAX ⇄ SSTV ⇄ accueil inchangée.
- Non vérifié : Firefox Android, longue durée (plusieurs heures), écran éteint.
