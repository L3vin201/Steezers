// ==========================================================================
// xp.js – Level und XP
// Nur mit Account. XP gibt es für jeden Run (aus den Style-Punkten), dazu
// einen Bonus fürs Ankommen im Ziel und für einen neuen Bestwert.
// Vergeben werden die XP vom Server (supabase/schema.sql: award_run_xp) –
// die Formel hier ist dieselbe und dient nur der Anzeige.
// 50 Level: Level 2 nach ein paar Runs, Level 50 nach sehr vielen Stunden.
// (Runs bringen oft 50'000–150'000 Punkte – darauf ist die Formel abgestimmt.)
// ==========================================================================

export const MAX_LEVEL = 50;

// XP-Formel (muss zu award_run_xp in supabase/schema.sql passen)
export const XP_RULES = {
  perPoints: 200,     // 1 XP je 200 Style-Punkte
  pointsCap: 1000,    // höchstens so viel XP aus den Punkten eines Runs
  aborted: 0.5,       // abgebrochener Run (nicht im Ziel): halbe Punkte-XP
  finish: 50,         // im Ziel angekommen
  newBest: 75,        // neuer persönlicher Bestwert auf dieser Line
};

/** XP, die man von Level L zu L+1 braucht (gerundet auf 50) */
export function xpToNext(level) {
  const raw = 600 + 60 * Math.pow(Math.max(0, level - 1), 1.5);
  return Math.round(raw / 50) * 50;
}

// Gesamt-XP am Anfang jedes Levels (Index = Level)
const START = [0, 0];
for (let l = 1; l < MAX_LEVEL; l++) START[l + 1] = START[l] + xpToNext(l);

/** Gesamt-XP, ab der man Level L hat */
export const xpAtLevel = (level) => START[Math.max(1, Math.min(MAX_LEVEL, level))];

/**
 * Level-Infos zu einer XP-Summe.
 * into = XP im aktuellen Level, need = XP für das ganze Level,
 * progress = 0..1 (auf dem Max-Level immer 1)
 */
export function levelInfo(xp = 0) {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < MAX_LEVEL && total >= START[level + 1]) level++;
  const max = level >= MAX_LEVEL;
  const into = max ? 0 : total - START[level];
  const need = max ? 0 : xpToNext(level);
  return { level, xp: total, into, need, progress: max ? 1 : into / need, max };
}

/** XP eines Runs, aufgeschlüsselt (gleiche Formel wie auf dem Server) */
export function runXp({ score = 0, finished = false, newBest = false } = {}) {
  const R = XP_RULES;
  let points = Math.min(R.pointsCap, Math.floor(Math.max(0, score) / R.perPoints));
  if (!finished) points = Math.floor(points * R.aborted);
  const parts = [['Style points', points]];
  if (finished) parts.push(['Finish', R.finish]);
  if (finished && newBest) parts.push(['New best', R.newBest]);
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}

export const fmtXp = (v) => Math.round(v).toLocaleString('en-US');
