// HFtools V0.6f-exp — réparation d'affichage de la ligne qui contient une rupture validée.
//
// Une rupture (échantillons ajoutés ou perdus en amont du navigateur) tombe au milieu
// d'une ligne : cette ligne-là ne correspond ni à la précédente ni à la suivante,
// même après compensation. Pour chaque rupture VALIDÉE (P2), on examine les lignes
// r-1 et r telles qu'elles sont affichées (décalages appliqués). Une ligne n'est
// remplacée par la moyenne de ses deux voisines que si elle s'écarte nettement de
// cette moyenne alors que les voisines concordent entre elles.
// Affichage uniquement : les lignes décodées (rows) ne sont jamais modifiées.

const RATIO = 2.5;      // écart de la ligne / écart entre voisines
const MIN_DIFF = 6;     // écart minimal (niveaux de gris 0-255) pour agir

function shifted(row, shift) {
  const w = row.length, m = ((Math.round(shift) % w) + w) % w;
  const out = new Uint8Array(w);
  for (let x = 0; x < w; x++) out[x] = row[(x + w - m) % w];
  return out;
}

/**
 * @param rows      lignes décodées (Uint8Array)
 * @param ruptures  ruptures validées [{row}]
 * @param shiftOf   y → décalage horizontal affiché (px)
 * @returns Map y → {row: Uint8Array affichée de remplacement, self, ref}
 */
export function repairRuptureRows(rows, ruptures, shiftOf) {
  const out = new Map();
  const h = rows.length;
  for (const r of ruptures) {
    for (const y of [r.row - 1, r.row]) {
      if (y < 1 || y + 1 >= h || out.has(y) || out.has(y - 1)) continue;
      const a = shifted(rows[y - 1], shiftOf(y - 1));
      const b = shifted(rows[y + 1], shiftOf(y + 1));
      const c = shifted(rows[y], shiftOf(y));
      let self = 0, ref = 0;
      for (let x = 0; x < c.length; x++) {
        const mid = (a[x] + b[x]) / 2;
        self += Math.abs(c[x] - mid);
        ref += Math.abs(a[x] - b[x]);
      }
      self /= c.length; ref /= c.length;
      if (self >= MIN_DIFF && self >= RATIO * Math.max(ref / 2, 1.5)) {
        const fix = new Uint8Array(c.length);
        for (let x = 0; x < c.length; x++) fix[x] = (a[x] + b[x] + 1) >> 1;
        out.set(y, {row: fix, self: +self.toFixed(1), ref: +ref.toFixed(1)});
      }
    }
  }
  return out;
}
