/**
 * Automatic in-progress game session persistence across Android background/LMK kills
 * and browser/PWA reloads.
 *
 * Stores a compact JSON snapshot in localStorage after every action and on lifecycle pause
 * events (`visibilitychange`, `pagehide`, Capacitor `pause` / `appStateChange`), including
 * 32-bit PRNG state so Daily Challenge, Adventure, and Vs-CPU resume deterministically.
 */

import {
  GRID_SIZE,
  sanitizeCompAttacks,
  type CompAttackOptions,
  type CursorPiece,
  type GameState,
  type SeededRng,
} from '../../shared/engine.mjs';
import { ADVENTURE_STAGES, type AdventureMetrics } from './adventure';
import type { CpuDifficulty } from './cpu';
import type { CompFormat } from './multiplayer';
import { CURATED_PUZZLES } from './puzzles';

export const ACTIVE_SESSION_KEY = 'astrotuxa_active_session_v1';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type PersistableMode =
  | 'solo'
  | 'daily'
  | 'adventure'
  | 'puzzle'
  | 'coop-local'
  | 'vs-cpu';

export interface SavedVsCpuState {
  opponentState: GameState;
  difficulty: CpuDifficulty;
  compFormat: CompFormat;
  compAttacks: CompAttackOptions;
  secondsLeft: number | null;
  cpuRngState: number | null;
}

export interface SavedGameSession {
  version: 1;
  savedAt: number;
  mode: PersistableMode;
  gameState: GameState;
  bestMove: { points: number; move: number } | null;
  rngState: number | null;
  dailyDateKey?: string;
  dailyEventRngState?: number | null;
  adventureStageId?: string;
  adventureMetrics?: AdventureMetrics;
  puzzleId?: string;
  localTurn?: 0 | 1;
  vsCpu?: SavedVsCpuState;
}

const PERSISTABLE_MODES = new Set<string>([
  'solo',
  'daily',
  'adventure',
  'puzzle',
  'coop-local',
  'vs-cpu',
]);

const CPU_DIFFICULTIES = new Set<string>(['easy', 'medium', 'hard']);

export function isPersistableMode(mode: string): mode is PersistableMode {
  return PERSISTABLE_MODES.has(mode);
}

/**
 * Extract the 32-bit internal Mulberry32 state from a seeded RNG, or null for Math.random.
 */
export function extractRngState(rng: (() => number) | SeededRng | null | undefined): number | null {
  if (!rng) return null;
  const candidate = rng as Partial<SeededRng>;
  if (typeof candidate.getState === 'function') {
    const state = candidate.getState();
    return Number.isFinite(state) ? (state >>> 0) : null;
  }
  return null;
}

function isValidPiece(piece: unknown): piece is CursorPiece {
  if (!piece || typeof piece !== 'object') return false;
  const p = piece as Partial<CursorPiece>;
  if (p.kind !== 'single' && p.kind !== 'double') return false;
  if (!Array.isArray(p.values)) return false;
  const expectedLen = p.kind === 'single' ? 1 : 2;
  if (p.values.length !== expectedLen) return false;
  if (!p.values.every((v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7)) {
    return false;
  }
  return typeof p.orientation === 'number' && Number.isInteger(p.orientation);
}

function isValidGameState(raw: unknown): raw is GameState {
  if (!raw || typeof raw !== 'object') return false;
  const st = raw as Partial<GameState>;
  if (!Array.isArray(st.board) || st.board.length !== GRID_SIZE) return false;
  for (const row of st.board) {
    if (!Array.isArray(row) || row.length !== GRID_SIZE) return false;
    for (const cell of row) {
      if (cell !== null) {
        if (
          typeof cell !== 'object' ||
          typeof cell.id !== 'number' ||
          !Number.isFinite(cell.id) ||
          typeof cell.value !== 'number' ||
          !Number.isInteger(cell.value) ||
          cell.value < 1 ||
          cell.value > 7
        ) {
          return false;
        }
      }
    }
  }
  if (!isValidPiece(st.currentPiece) || !isValidPiece(st.nextPiece)) return false;
  if (st.heldPiece !== null && st.heldPiece !== undefined && !isValidPiece(st.heldPiece)) {
    return false;
  }
  if (
    typeof st.score !== 'number' ||
    !Number.isFinite(st.score) ||
    typeof st.moves !== 'number' ||
    !Number.isFinite(st.moves) ||
    typeof st.supernovas !== 'number' ||
    !Number.isFinite(st.supernovas) ||
    typeof st.nextTileId !== 'number' ||
    !Number.isFinite(st.nextTileId) ||
    typeof st.gameOver !== 'boolean'
  ) {
    return false;
  }
  return true;
}

function sanitizeGameState(st: GameState): GameState {
  const holdLocked =
    typeof st.holdLockedTurns === 'number' && Number.isFinite(st.holdLockedTurns)
      ? Math.max(0, st.holdLockedTurns)
      : 0;
  const streak =
    typeof st.mergeStreak === 'number' && Number.isFinite(st.mergeStreak)
      ? Math.max(0, st.mergeStreak)
      : 0;
  return {
    ...st,
    heldPiece: st.heldPiece ?? null,
    holdUsedThisTurn: Boolean(st.holdUsedThisTurn),
    holdLockedTurns: holdLocked,
    mergeStreak: streak,
    anomalyCell: st.anomalyCell ?? null,
    hardMode: Boolean(st.hardMode),
    disableHold: Boolean(st.disableHold),
    blockedCells: Array.isArray(st.blockedCells) ? st.blockedCells : [],
    lockedCells: Array.isArray(st.lockedCells) ? st.lockedCells : [],
  };
}

/**
 * Determine whether the current state has meaningful in-progress play worth restoring.
 */
export function hasRestorableProgress(params: {
  mode: string;
  gameState: GameState;
  adventureStatus?: string;
  puzzleStatus?: string;
  cpuOpponentState?: GameState | null;
}): boolean {
  if (!isPersistableMode(params.mode)) return false;
  if (params.gameState.gameOver) return false;
  if (params.mode === 'adventure' && params.adventureStatus !== 'playing') return false;
  if (params.mode === 'puzzle' && params.puzzleStatus !== 'playing') return false;
  if (params.mode === 'vs-cpu' && params.cpuOpponentState?.gameOver) return false;

  return (
    params.gameState.moves > 0 ||
    params.gameState.heldPiece !== null ||
    (params.mode === 'vs-cpu' && (params.cpuOpponentState?.moves ?? 0) > 0)
  );
}

/**
 * Persist an active game session snapshot into localStorage.
 */
export function saveActiveSession(session: SavedGameSession): void {
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

/**
 * Remove any persisted active game session snapshot.
 */
export function clearActiveSession(): void {
  try {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Load and validate a persisted active game session, returning null if absent,
 * stale, finished, or from a previous Daily Challenge calendar day.
 */
export function loadActiveSession(
  todayDateKey: string,
  nowMs: number = Date.now(),
): SavedGameSession | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedGameSession>;
    if (!parsed || parsed.version !== 1) {
      clearActiveSession();
      return null;
    }
    if (
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      nowMs - parsed.savedAt > SESSION_MAX_AGE_MS ||
      parsed.savedAt > nowMs + 86_400_000
    ) {
      clearActiveSession();
      return null;
    }
    if (!parsed.mode || !isPersistableMode(parsed.mode)) {
      clearActiveSession();
      return null;
    }
    if (!isValidGameState(parsed.gameState) || parsed.gameState.gameOver) {
      clearActiveSession();
      return null;
    }

    const gameState = sanitizeGameState(parsed.gameState);
    const bestMove =
      parsed.bestMove &&
      typeof parsed.bestMove.points === 'number' &&
      typeof parsed.bestMove.move === 'number'
        ? { points: parsed.bestMove.points, move: parsed.bestMove.move }
        : null;
    const rngState =
      typeof parsed.rngState === 'number' && Number.isFinite(parsed.rngState)
        ? (parsed.rngState >>> 0)
        : null;

    if (parsed.mode === 'daily') {
      if (parsed.dailyDateKey !== todayDateKey) {
        clearActiveSession();
        return null;
      }
      const dailyEventRngState =
        typeof parsed.dailyEventRngState === 'number' &&
        Number.isFinite(parsed.dailyEventRngState)
          ? (parsed.dailyEventRngState >>> 0)
          : null;
      return {
        version: 1,
        savedAt: parsed.savedAt,
        mode: 'daily',
        gameState,
        bestMove,
        rngState,
        dailyDateKey: parsed.dailyDateKey,
        dailyEventRngState,
      };
    }

    if (parsed.mode === 'adventure') {
      const stageExists = ADVENTURE_STAGES.some((s) => s.id === parsed.adventureStageId);
      const metrics = parsed.adventureMetrics;
      if (
        !stageExists ||
        !metrics ||
        typeof metrics.constellationsFormed !== 'number' ||
        typeof metrics.starsCreated !== 'number' ||
        typeof metrics.tilesCreatedByValue !== 'object' ||
        metrics.tilesCreatedByValue === null
      ) {
        clearActiveSession();
        return null;
      }
      return {
        version: 1,
        savedAt: parsed.savedAt,
        mode: 'adventure',
        gameState,
        bestMove,
        rngState,
        adventureStageId: parsed.adventureStageId,
        adventureMetrics: {
          constellationsFormed: Math.max(0, Math.floor(metrics.constellationsFormed)),
          starsCreated: Math.max(0, Math.floor(metrics.starsCreated)),
          tilesCreatedByValue: { ...metrics.tilesCreatedByValue },
        },
      };
    }

    if (parsed.mode === 'puzzle') {
      const puzzleExists = CURATED_PUZZLES.some((p) => p.id === parsed.puzzleId);
      if (!puzzleExists) {
        clearActiveSession();
        return null;
      }
      return {
        version: 1,
        savedAt: parsed.savedAt,
        mode: 'puzzle',
        gameState,
        bestMove,
        rngState: null,
        puzzleId: parsed.puzzleId,
      };
    }

    if (parsed.mode === 'coop-local') {
      return {
        version: 1,
        savedAt: parsed.savedAt,
        mode: 'coop-local',
        gameState,
        bestMove,
        rngState: null,
        localTurn: parsed.localTurn === 1 ? 1 : 0,
      };
    }

    if (parsed.mode === 'vs-cpu') {
      const vs = parsed.vsCpu;
      if (
        !vs ||
        !isValidGameState(vs.opponentState) ||
        vs.opponentState.gameOver ||
        !CPU_DIFFICULTIES.has(vs.difficulty)
      ) {
        clearActiveSession();
        return null;
      }
      const compFormat: CompFormat = vs.compFormat === 'blitz' ? 'blitz' : 'survival';
      const secondsLeft =
        compFormat === 'blitz' &&
        typeof vs.secondsLeft === 'number' &&
        Number.isFinite(vs.secondsLeft) &&
        vs.secondsLeft > 0
          ? Math.max(1, Math.floor(vs.secondsLeft))
          : compFormat === 'blitz'
            ? null
            : null;
      if (compFormat === 'blitz' && secondsLeft === null) {
        clearActiveSession();
        return null;
      }
      const cpuRngState =
        typeof vs.cpuRngState === 'number' && Number.isFinite(vs.cpuRngState)
          ? (vs.cpuRngState >>> 0)
          : null;
      return {
        version: 1,
        savedAt: parsed.savedAt,
        mode: 'vs-cpu',
        gameState,
        bestMove,
        rngState,
        vsCpu: {
          opponentState: sanitizeGameState(vs.opponentState),
          difficulty: vs.difficulty,
          compFormat,
          compAttacks: sanitizeCompAttacks(vs.compAttacks),
          secondsLeft,
          cpuRngState,
        },
      };
    }

    return {
      version: 1,
      savedAt: parsed.savedAt,
      mode: 'solo',
      gameState,
      bestMove,
      rngState: null,
    };
  } catch {
    clearActiveSession();
    return null;
  }
}
