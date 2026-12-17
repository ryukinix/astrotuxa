/**
 * Deterministic Daily Challenge seed generator, local daily best & history persistence,
 * server Top 10 leaderboard client, and Wordle-style shareable result summary.
 */

import { Capacitor } from '@capacitor/core';
import { getPublicOrigin } from './multiplayer';

export const OFFICIAL_URL = 'https://astrotuxa.manoel.dev';
const DAILY_EPOCH_UTC_MS = Date.UTC(2026, 11, 1); // 2026-12-01 = Day #1
const DAILY_BEST_PREFIX = 'astrotuxa_daily_best_';
const DAILY_HISTORY_KEY = 'astrotuxa_daily_history_v1';

export interface DailyChallengeInfo {
  dateKey: string;
  dayNumber: number;
  seed: number;
}

export interface DailyHistoryEntry {
  dateKey: string;
  dayNumber: number;
  bestScore: number;
  supernovas: number;
  moves: number;
  updatedAt: number;
}

export interface DailyLeaderboardEntry {
  name: string;
  score: number;
  supernovas: number;
  moves: number;
  updatedAt: number;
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

export function loadDailyHistory(): DailyHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(DAILY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.dateKey === 'string' && typeof e.bestScore === 'number')
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  } catch {
    return [];
  }
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

/**
 * Compute consecutive Daily Challenge days played ending today (or yesterday if today not played yet).
 */
export function computeDailyStreak(history: DailyHistoryEntry[], todayDateKey: string): number {
  const played = new Set(history.filter((e) => e.bestScore > 0).map((e) => e.dateKey));
  let cursor = played.has(todayDateKey) ? todayDateKey : addDaysToDateKey(todayDateKey, -1);
  let streak = 0;
  while (played.has(cursor)) {
    streak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return streak;
}

export function recordDailyHistoryEntry(entry: {
  dateKey: string;
  dayNumber: number;
  score: number;
  supernovas: number;
  moves: number;
}): DailyHistoryEntry[] {
  const list = loadDailyHistory();
  const score = Math.max(0, Math.floor(entry.score));
  if (score <= 0) return list;

  const idx = list.findIndex((item) => item.dateKey === entry.dateKey);
  if (idx >= 0) {
    if (score >= list[idx].bestScore) {
      list[idx] = {
        dateKey: entry.dateKey,
        dayNumber: entry.dayNumber,
        bestScore: score,
        supernovas: Math.max(list[idx].supernovas, entry.supernovas),
        moves: entry.moves,
        updatedAt: Date.now(),
      };
    }
  } else {
    list.push({
      dateKey: entry.dateKey,
      dayNumber: entry.dayNumber,
      bestScore: score,
      supernovas: entry.supernovas,
      moves: entry.moves,
      updatedAt: Date.now(),
    });
  }

  list.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const trimmed = list.slice(0, 60);
  try {
    window.localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
  return trimmed;
}

function getDailyApiUrl(dateKey: string): string {
  const base = Capacitor.isNativePlatform() ? getPublicOrigin() : '';
  return `${base}/api/daily/${encodeURIComponent(dateKey)}`;
}

export async function fetchDailyLeaderboard(dateKey: string): Promise<DailyLeaderboardEntry[]> {
  try {
    const res = await fetch(getDailyApiUrl(dateKey), { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { entries?: DailyLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

export async function submitDailyScore(
  dateKey: string,
  payload: { name: string; score: number; supernovas: number; moves: number },
): Promise<DailyLeaderboardEntry[] | null> {
  try {
    const res = await fetch(getDailyApiUrl(dateKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { entries?: DailyLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return null;
  }
}

export interface ShareSummaryParams {
  isDaily: boolean;
  hardMode?: boolean;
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
  hardMode,
  dayNumber,
  score,
  supernovas,
  moves,
}: ShareSummaryParams): string {
  const header =
    isDaily && dayNumber
      ? `AstroTuxa Diário #${dayNumber}`
      : hardMode
        ? 'AstroTuxa 🔥 Hard Mode'
        : 'AstroTuxa';
  const formattedScore = score.toLocaleString('pt-BR');
  return `${header}\n✨ ${formattedScore} pts | 💥×${supernovas} | ${moves} jogadas\n${OFFICIAL_URL}`;
}
