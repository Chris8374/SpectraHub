# Inventaire HFtools WEFAX V0.6g (par rapport à la V0.6f-exp)

Base : V0.6f-exp (dernière version de référence, avec toutes les corrections). Contrôle par empreintes sha256.

## Fichiers modifiés (8)
| Fichier | Modification |
|---|---|
| radio-modes.js | SSTV accessible (`../sstv/`), FT8/CW désactivés, ordre WEFAX·SSTV·FT8·CW, lien accueil `../` |
| app-shell.js | Navigation vers SSTV/accueil avec arrêt propre de la réception ; enregistrement du service worker inchangé (scope `./`) |
| app.js | 7 lignes ajoutées à la fin (réponse à l'arrêt avant navigation, libération du micro sur pagehide). Aucune ligne existante modifiée |
| index.html | Bloc « HFtools » devenu lien vers l'accueil (même apparence) ; libellé « WEFAX · v0.6g » ; note du choix des modes ; titre ; `?v=06g` |
| service-worker.js | Cache `hftools-wefax-v06g-1` ; nettoyage limité aux caches WEFAX ; requêtes hors `/HFtools/wefax/` ignorées |
| manifest.json | Nom « HFtools WEFAX », nom court « WEFAX », description |
| wefax-diag.js | Seule la constante de version (`APP_VERSION = 'HFtools WEFAX V0.6g'`) |
| README.md | Notes d'installation et de version |

## Fichiers identiques à la V0.6f-exp (sha256 vérifiés)
- exp-v06a.css
- fax-view.js
- screen-awake.js
- settings-mobile-v05f.css
- style.css
- tuning-v06e.css
- wefax-calibration-p2.js
- wefax-cma.js
- wefax-core.js
- wefax-drift.js
- wefax-probe.js
- wefax-repair.js
- wefax-stations.js
- wefax-sync-safe.js
- wefax-tuning.js
- wefax-worklet-exp.js
- icons/, WEFAX_DEMO_120LPM.wav, WEFAX_DEMO_REFERENCE.png

## Vérifications (Chrome de bureau, format smartphone, maquette /HFtools/ avec accueil et SSTV fictifs)
- WEFAX → SSTV pendant une réception : confirmation, arrêt propre, micro libéré, ouverture de /HFtools/sstv/.
- SSTV → WEFAX (lien `../wefax/` de la maquette) ; logo HFtools → /HFtools/ ; FT8 désactivé sans effet.
- Service worker WEFAX : portée /HFtools/wefax/ ; SSTV et accueil non contrôlés par lui ; cache SSTV conservé ;
  ancien cache d'essai hftools-v06f-exp-3 supprimé ; hftools-v05g-* et caches SSTV conservés.
- Mise à jour simulée (CACHE v06g-1 → v06g-2) : nouveau cache installé, ancien supprimé, cache SSTV intact.
- Non-régression : même WAV décodé → image identique pixel pour pixel à la V0.6f, mêmes ruptures ;
  écran principal sans défilement sur 9 tailles ; aide à l'accord inchangée.
- Non vérifié : Firefox Android (à tester sur le téléphone).
