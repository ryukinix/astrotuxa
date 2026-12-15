const BEST_SCORE_KEY = 'astrotuxa_best_score_v1';
const PLAYER_NAME_KEY = 'astrotuxa_player_name_v1';
const MUTED_KEY = 'astrotuxa_muted_v1';

export function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): number {
  const current = loadBestScore();
  const next = Math.max(current, Math.floor(score));
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(next));
  } catch {
    // Ignore storage quota / private mode errors
  }
  return next;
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
