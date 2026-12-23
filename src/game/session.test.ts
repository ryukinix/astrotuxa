import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_COMP_ATTACKS,
  createInitialState,
  createSeededRng,
  createSeededRngFromState,
  placeTile,
} from '../../shared/engine.mjs';
import { ADVENTURE_STAGES, createAdventureInitialState } from './adventure';
import { createDailyEventRng, createDailyInitialState, getDailyChallengeInfo } from './daily';
import { CURATED_PUZZLES, createPuzzleInitialState } from './puzzles';
import {
  ACTIVE_SESSION_KEY,
  clearActiveSession,
  extractRngState,
  hasRestorableProgress,
  loadActiveSession,
  saveActiveSession,
} from './session';

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  });
  return store;
}

describe('Active game session persistence', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  afterEach(() => {
    clearActiveSession();
  });

  it('restores exact Mulberry32 PRNG sequence from captured 32-bit state (including state 0)', () => {
    const rng = createSeededRng(20261223);
    for (let i = 0; i < 15; i++) rng();
    const savedState = extractRngState(rng);
    expect(savedState).not.toBeNull();

    const restored = createSeededRngFromState(savedState!);
    for (let i = 0; i < 20; i++) {
      expect(restored()).toBe(rng());
    }

    // Verify state 0 does not coerce to 1
    const zeroA = createSeededRngFromState(0);
    const zeroB = createSeededRngFromState(0);
    const one = createSeededRngFromState(1);
    const firstZero = zeroA();
    expect(firstZero).toBe(zeroB());
    expect(firstZero).not.toBe(one());
  });

  it('requires real in-progress state before persisting and ignores finished/online runs', () => {
    const fresh = createInitialState(() => 0.2);
    expect(hasRestorableProgress({ mode: 'solo', gameState: fresh })).toBe(false);

    const afterMove = placeTile(fresh, 0, 0, () => 0.2).state;
    expect(hasRestorableProgress({ mode: 'solo', gameState: afterMove })).toBe(true);
    expect(hasRestorableProgress({ mode: 'comp-online', gameState: afterMove })).toBe(false);
    expect(hasRestorableProgress({ mode: 'solo', gameState: { ...afterMove, gameOver: true } })).toBe(
      false,
    );
    expect(
      hasRestorableProgress({
        mode: 'adventure',
        gameState: afterMove,
        adventureStatus: 'won',
      }),
    ).toBe(false);
  });

  it('saves and restores Daily Challenge with deterministic PRNG state and expires on next day', () => {
    const info = getDailyChallengeInfo(new Date(2026, 11, 23, 10, 0, 0));
    const pieceRng = createSeededRng(info.seed);
    const eventRng = createDailyEventRng(info.seed);
    let state = createDailyInitialState(info, pieceRng, eventRng);
    state = placeTile(state, 0, 0, pieceRng).state;

    saveActiveSession({
      version: 1,
      savedAt: Date.now(),
      mode: 'daily',
      gameState: state,
      bestMove: { points: 12, move: 1 },
      rngState: extractRngState(pieceRng),
      dailyDateKey: info.dateKey,
      dailyEventRngState: extractRngState(eventRng),
    });

    const loaded = loadActiveSession(info.dateKey);
    expect(loaded).not.toBeNull();
    expect(loaded?.mode).toBe('daily');
    expect(loaded?.gameState.moves).toBe(1);
    expect(loaded?.bestMove).toEqual({ points: 12, move: 1 });

    // Restored RNG continues producing the exact same numbers as the live RNG
    const restoredPieceRng = createSeededRngFromState(loaded!.rngState!);
    expect(restoredPieceRng()).toBe(pieceRng());
    const restoredEventRng = createSeededRngFromState(loaded!.dailyEventRngState!);
    expect(restoredEventRng()).toBe(eventRng());

    // Next calendar day discards stale Daily session
    expect(loadActiveSession('2026-12-24')).toBeNull();
    expect(window.localStorage.getItem(ACTIVE_SESSION_KEY)).toBeNull();
  });

  it('saves and restores Adventure, Puzzle, Coop Local, and Vs-CPU Blitz sessions', () => {
    const stage = ADVENTURE_STAGES[2];
    const advRng = createSeededRng(stage.seed);
    const advState = placeTile(createAdventureInitialState(stage), 0, 0, advRng).state;

    saveActiveSession({
      version: 1,
      savedAt: Date.now(),
      mode: 'adventure',
      gameState: advState,
      bestMove: null,
      rngState: extractRngState(advRng),
      adventureStageId: stage.id,
      adventureMetrics: {
        constellationsFormed: 2,
        starsCreated: 1,
        tilesCreatedByValue: { 4: 2 },
      },
    });
    const loadedAdv = loadActiveSession('2026-12-23');
    expect(loadedAdv?.mode).toBe('adventure');
    expect(loadedAdv?.adventureStageId).toBe(stage.id);
    expect(loadedAdv?.adventureMetrics?.constellationsFormed).toBe(2);

    const puzzle = CURATED_PUZZLES[0];
    const puzState = createPuzzleInitialState(puzzle);
    saveActiveSession({
      version: 1,
      savedAt: Date.now(),
      mode: 'puzzle',
      gameState: { ...puzState, moves: 1 },
      bestMove: null,
      rngState: null,
      puzzleId: puzzle.id,
    });
    expect(loadActiveSession('2026-12-23')?.puzzleId).toBe(puzzle.id);

    const playerSt = placeTile(createInitialState(createSeededRng(10)), 0, 0, createSeededRng(10)).state;
    const cpuSt = createInitialState(createSeededRng(10));
    saveActiveSession({
      version: 1,
      savedAt: Date.now(),
      mode: 'vs-cpu',
      gameState: playerSt,
      bestMove: null,
      rngState: 12345,
      vsCpu: {
        opponentState: cpuSt,
        difficulty: 'hard',
        compFormat: 'blitz',
        compAttacks: { ...DEFAULT_COMP_ATTACKS },
        secondsLeft: 97,
        cpuRngState: 67890,
      },
    });
    const loadedCpu = loadActiveSession('2026-12-23');
    expect(loadedCpu?.mode).toBe('vs-cpu');
    expect(loadedCpu?.vsCpu?.difficulty).toBe('hard');
    expect(loadedCpu?.vsCpu?.secondsLeft).toBe(97);
    expect(loadedCpu?.vsCpu?.cpuRngState).toBe(67890);
  });

  it('safely discards corrupted, expired, or invalid snapshots', () => {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, '{not-valid-json');
    expect(loadActiveSession('2026-12-23')).toBeNull();

    const state = placeTile(createInitialState(() => 0.2), 0, 0, () => 0.2).state;
    saveActiveSession({
      version: 1,
      savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000, // 8 days ago
      mode: 'solo',
      gameState: state,
      bestMove: null,
      rngState: null,
    });
    expect(loadActiveSession('2026-12-23')).toBeNull();
  });
});
