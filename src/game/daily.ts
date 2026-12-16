/**
 * Deterministic Daily Challenge seed generator, local daily best persistence,
 * and Wordle-style shareable result summary.
 */

export const OFFICIAL_URL = 'https://astrotuxa.manoel.dev';
const DAILY_EPOCH_UTC_MS = Date.UTC(2026, 11, 1); // 2026-12-01 = Day #1
const DAILY_BEST_PREFIX = 'astrotuxa_daily_best_';

export interface DailyChallengeInfo {
  dateKey: string;
  dayNumber: number;
  seed: number;
}

/**
 * Compute deterministic daily challenge info from a Date (local calendar day).
 */
export function getDailyChallengeInfo(now: Date = new Date()): DailyChallengeInfo {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const dayUtcMs = Date.UTC(year, month - 1, day);
  const diffDays = Math.floor((dayUtcMs - DAILY_EPOCH_UTC_MS) / 86_400_000);
  const dayNumber = Math.max(1, diffDays + 1);

  // FNV-1a 32-bit hash of the date key for a clean, deterministic seed.
  let hash = 2166136261;
  const input = `astrotuxa-daily-${dateKey}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const seed = (hash >>> 0) || 1;

  return { dateKey, dayNumber, seed };
}

export function loadDailyBest(dateKey: string): number {
  try {
    const raw = window.localStorage.getItem(`${DAILY_BEST_PREFIX}${dateKey}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveDailyBest(dateKey: string, score: number): number {
  const current = loadDailyBest(dateKey);
  const best = Math.max(current, Math.floor(score));
  try {
    window.localStorage.setItem(`${DAILY_BEST_PREFIX}${dateKey}`, String(best));
  } catch {
    // Ignore storage errors in private browsing
  }
  return best;
}

export interface ShareSummaryParams {
  isDaily: boolean;
  dayNumber?: number;
  score: number;
  supernovas: number;
  moves: number;
}

/**
 * Build a compact Wordle-style shareable text summary pointing to the official URL.
 */
export function buildShareSummary({
  isDaily,
  dayNumber,
  score,
  supernovas,
  moves,
}: ShareSummaryParams): string {
  const header = isDaily && dayNumber ? `AstroTuxa Diário #${dayNumber}` : 'AstroTuxa';
  const formattedScore = score.toLocaleString('pt-BR');
  return `${header}\n✨ ${formattedScore} pts | 💥×${supernovas} | ${moves} jogadas\n${OFFICIAL_URL}`;
}
