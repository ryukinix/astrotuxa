const BEST_SCORE_KEY = 'astrotuxa_best_score_v1';
const HARD_BEST_SCORE_KEY = 'astrotuxa_hard_best_score_v1';
const PLAYER_NAME_KEY = 'astrotuxa_player_name_v1';
const MUTED_KEY = 'astrotuxa_muted_v1';
const ONBOARDED_KEY = 'astrotuxa_onboarded_v1';
const PROFILE_STATS_KEY = 'astrotuxa_profile_stats_v1';
const PUZZLES_SOLVED_KEY = 'astrotuxa_puzzles_solved_v1';
const ADVENTURE_PROGRESS_KEY = 'astrotuxa_adventure_progress_v1';

export interface StageProgress {
  completed: boolean;
  stars: number; // 1..3
  bestScore: number;
}

export type AdventureProgressMap = Record<string, StageProgress>;

export interface ProfileStats {
  gamesPlayed: number;
  totalMoves: number;
  totalSupernovas: number;
  totalConstellations: number;
  maxCombo: number;
  maxSupernovasInRun: number;
  nebulaEarnedCount: number;
  crossCount: number;
}

const DEFAULT_STATS: ProfileStats = {
  gamesPlayed: 0,
  totalMoves: 0,
  totalSupernovas: 0,
  totalConstellations: 0,
  maxCombo: 0,
  maxSupernovasInRun: 0,
  nebulaEarnedCount: 0,
  crossCount: 0,
};

function loadIntKey(key: string): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveMaxIntKey(key: string, value: number): number {
  const current = loadIntKey(key);
  const next = Math.max(current, Math.floor(value));
  try {
    window.localStorage.setItem(key, String(next));
  } catch {
    // Ignore storage quota / private mode errors
  }
  return next;
}

export function loadBestScore(): number {
  return loadIntKey(BEST_SCORE_KEY);
}

export function saveBestScore(score: number): number {
  return saveMaxIntKey(BEST_SCORE_KEY, score);
}

export function loadHardBestScore(): number {
  return loadIntKey(HARD_BEST_SCORE_KEY);
}

export function saveHardBestScore(score: number): number {
  return saveMaxIntKey(HARD_BEST_SCORE_KEY, score);
}

export function loadPlayerName(): string {
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, name.trim().slice(0, 16));
  } catch {
    // Ignore storage errors
  }
}

export function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function loadOnboarded(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboarded(): void {
  try {
    window.localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function loadProfileStats(): ProfileStats {
  try {
    const raw = window.localStorage.getItem(PROFILE_STATS_KEY);
    if (!raw) return { ...DEFAULT_STATS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_STATS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_STATS };
  }
}

export function updateProfileStats(updater: (prev: ProfileStats) => ProfileStats): ProfileStats {
  const next = updater(loadProfileStats());
  try {
    window.localStorage.setItem(PROFILE_STATS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function loadSolvedPuzzleIds(): string[] {
  try {
    const raw = window.localStorage.getItem(PUZZLES_SOLVED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markPuzzleSolved(id: string): string[] {
  const current = loadSolvedPuzzleIds();
  if (current.includes(id)) return current;
  const next = [...current, id];
  try {
    window.localStorage.setItem(PUZZLES_SOLVED_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function loadAdventureProgress(): AdventureProgressMap {
  try {
    const raw = window.localStorage.getItem(ADVENTURE_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as AdventureProgressMap) : {};
  } catch {
    return {};
  }
}

export function saveAdventureStageResult(
  stageId: string,
  stars: number,
  score: number,
): AdventureProgressMap {
  const current = loadAdventureProgress();
  const prev = current[stageId];
  const next: AdventureProgressMap = {
    ...current,
    [stageId]: {
      completed: true,
      stars: Math.max(prev?.stars ?? 0, Math.min(3, Math.max(1, Math.floor(stars)))),
      bestScore: Math.max(prev?.bestScore ?? 0, Math.floor(score)),
    },
  };
  try {
    window.localStorage.setItem(ADVENTURE_PROGRESS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
