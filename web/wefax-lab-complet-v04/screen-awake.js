/**
 * Screen Wake Lock pour Radio Web.
 * Gère uniquement l'écran ; ne promet pas de traitement audio en arrière-plan.
 * Aucune dépendance externe ; aucun enregistrement ni accès réseau.
 */
export class ScreenAwake {
  constructor(indicator, {onReturnToForeground} = {}) {
    this.indicator = indicator;
    this.onReturnToForeground = onReturnToForeground;
    this.active = false;
    this.lock = null;
    this.pending = false;
    this.revision = 0;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    this.show('idle');

    document.addEventListener('visibilitychange', () => {
      if (!this.active) return;
      if (document.visibilityState === 'hidden') {
        this.wasHiddenDuringReception = true;
        this.show('background');
      } else {
        if (this.wasHiddenDuringReception) {
          this.wasHiddenDuringReception = false;
          this.onReturnToForeground?.();
        }
        // Il arrive que la libération demandée par le système soit
        // notifiée APRÈS le retour au premier plan.
        if (this.lock) this.reacquireOnRelease = true;
        else void this.acquire();
      }
    });
    // Retour depuis le cache de navigation : la sentinelle peut avoir ete perdue.
    window.addEventListener('pageshow', () => {
      if (this.active && document.visibilityState === 'visible' && !this.lock)
        void this.acquire();
    });
    window.addEventListener('pagehide', () => {
      ++this.revision;
      this.detachAndRelease();
      if (this.active) this.show('background');
    });
  }

  show(status) {
    const labels = {
      idle: ['', ''],
      pending: ['Écran…', 'Demande de maintien de l’écran actif…'],
      active: ['Écran actif', 'Mise en veille automatique de l’écran empêchée tant que la page est visible.'],
      unsupported: ['Veille possible', 'Ce navigateur ne propose pas la fonction de maintien de l’écran actif.'],
      denied: ['Veille possible', 'Android ou le navigateur a refusé le maintien de l’écran actif (ex. batterie faible ou économie d’énergie).'],
      lost: ['Veille possible', 'Le verrouillage de l’écran a été libéré par le système. La réception peut être interrompue.'],
      background: ['En arrière-plan', 'La page n’est plus visible : la capture audio peut être suspendue.']
    };
    const [label, explanation] = labels[status] || labels.lost;
    this.indicator.hidden = status === 'idle';
    this.indicator.dataset.wakeState = status;
    this.indicator.textContent = label;
    this.indicator.title = explanation;
    this.indicator.setAttribute('aria-label', explanation || 'Maintien de l’écran inactif');
  }

  start() {
    this.active = true;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    ++this.revision;
    void this.acquire();
  }

  stop() {
    this.active = false;
    this.wasHiddenDuringReception = false;
    this.reacquireOnRelease = false;
    ++this.revision;
    this.detachAndRelease();
    this.show('idle');
  }

  detachAndRelease() {
    const old = this.lock;
    this.lock = null;
    if (old) {
      // Ignorer les erreurs : fermer la capture n'en depend pas.
      try { void old.release().catch(() => {}); } catch (_) {}
    }
  }

  async acquire() {
    if (!this.active || this.lock || this.pending) return;
    if (document.visibilityState !== 'visible') {
      this.show('background');
      return;
    }
    if (!window.isSecureContext || !navigator.wakeLock?.request) {
      this.show('unsupported');
      return;
    }
    const startedAt = this.revision;
    this.pending = true;
    this.show('pending');
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.active || startedAt !== this.revision || document.visibilityState !== 'visible') {
        try { await sentinel.release(); } catch (_) {}
        return;
      }
      this.lock = sentinel;
      this.show('active');
      sentinel.addEventListener('release', () => {
        if (this.lock !== sentinel) return;
        this.lock = null;
        if (this.active) {
          const returnPending = this.reacquireOnRelease && document.visibilityState === 'visible';
          this.reacquireOnRelease = false;
          if (returnPending) void this.acquire();
          else this.show(document.visibilityState === 'visible' ? 'lost' : 'background');
        }
      });
    } catch (_) {
      if (this.active && this.revision === startedAt)
        this.show('denied');
    } finally {
      this.pending = false;
      // start/stop puis nouvel appel pendant une demande en cours :
      // ne jamais conserver une sentinelle de la session precedente.
      if (this.active && startedAt !== this.revision && !this.lock && document.visibilityState === 'visible')
        void this.acquire();
    }
  }
}
