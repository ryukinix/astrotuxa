import { describe, expect, it } from 'vitest';
import {
  applyGravityDown,
  canPlaceAt,
  createEmptyBoard,
  createInitialState,
  getEmptyCells,
  injectDebrisTile,
  placeTile,
  swapHoldPiece,
} from '../../shared/engine.mjs';
import {
  ADVENTURE_STAGES,
  computeStageStars,
  createAdventureInitialState,
  createInitialAdventureMetrics,
  evaluateStageObjective,
  isStageUnlocked,
  updateAdventureMetrics,
} from './adventure';

describe('Engine adventure modifiers (blockedCells, disableHold, gravity)', () => {
  it('prevents placing pieces and injecting debris on blocked coordinates', () => {
    const blocked = [
      { row: 2, col: 2 },
      { row: 3, col: 3 },
    ];
    const state = createInitialState(() => 0.1, { blockedCells: blocked });
    const single = { kind: 'single' as const, values: [1], orientation: 0 };

    expect(canPlaceAt(state.board, single, 2, 2, undefined, blocked)).toBe(false);
    expect(canPlaceAt(state.board, single, 0, 0, undefined, blocked)).toBe(true);

    const res = placeTile({ ...state, currentPiece: single }, 2, 2, () => 0.1);
    expect(res.placed).toBe(false);

    const empty = getEmptyCells(state.board, blocked);
    expect(empty.length).toBe(34);
    expect(empty.some(([r, c]) => r === 2 && c === 2)).toBe(false);

    const debris = injectDebrisTile(state, () => 0.1);
    expect(debris.cell).not.toEqual(expect.objectContaining({ row: 2, col: 2 }));
  });

  it('blocks Orbit swap when disableHold is true', () => {
    const state = createInitialState(() => 0.1, { disableHold: true });
    const res = swapHoldPiece(state, () => 0.1);
    expect(res.swapped).toBe(false);
  });

  it('drops tiles downward while stopping above blocked cells and other tiles', () => {
    const board = createEmptyBoard();
    board[0][1] = { id: 10, value: 2 };
    board[1][1] = { id: 11, value: 4 };
    board[0][3] = { id: 12, value: 3 };

    const state = {
      ...createInitialState(() => 0.1, { blockedCells: [{ row: 3, col: 3 }] }),
      board,
    };

    const res = applyGravityDown(state);
    expect(res.movedCount).toBe(3);
    expect(res.state.board[5][1]?.id).toBe(11);
    expect(res.state.board[4][1]?.id).toBe(10);
    expect(res.state.board[2][3]?.id).toBe(12);
    expect(res.state.board[3][3]).toBeNull();
  });

  it('triggers 3+ merges and Constellations when gravity aligns tiles', () => {
    const board = createEmptyBoard();
    // Bottom row already has two 2s at (5,0) and (5,2), plus a 2 at (4,1);
    // dropping a 2 from (0,1) creates a 4-tile T/L Constellation of 2s!
    board[5][0] = { id: 1, value: 2 };
    board[5][2] = { id: 2, value: 2 };
    board[5][3] = { id: 3, value: 2 };
    board[0][1] = { id: 4, value: 2 };

    const state = {
      ...createInitialState(() => 0.1),
      board,
      nextTileId: 10,
    };

    const res = applyGravityDown(state, () => 0.5);
    expect(res.movedCount).toBe(1);
    expect(res.constellations).toHaveLength(1);
    expect(res.constellations[0].multiplier).toBe(1.5);
    // 4 tiles of value 2 = 8 * 1.5 = 12 pts
    expect(res.pointsGained).toBe(12);
    expect(res.state.score).toBe(12);
    expect(res.state.board[5][1]?.value).toBe(3);
    expect(res.state.board[5][0]).toBeNull();
    expect(res.state.board[5][2]).toBeNull();
    expect(res.state.board[5][3]).toBeNull();
  });

  it('triggers Supernova blast when gravity drops two Stars adjacent to each other', () => {
    const board = createEmptyBoard();
    board[5][1] = { id: 1, value: 7 }; // Star already at bottom
    board[0][2] = { id: 2, value: 7 }; // Star falls to (5,2) -> adjacent to (5,1)!
    board[4][2] = { id: 3, value: 3 }; // Tile falls to (5,2)? Wait: put neighbor at (5,0)
    board[4][2] = null;
    board[5][0] = { id: 3, value: 3 };

    const state = {
      ...createInitialState(() => 0.1),
      board,
      nextTileId: 10,
    };

    const res = applyGravityDown(state, () => 0.5);
    expect(res.movedCount).toBe(1);
    expect(res.explosions).toHaveLength(1);
    expect(res.explosions[0].isHypernova).toBe(false);
    expect(res.state.supernovas).toBe(1);
    expect(res.pointsGained).toBeGreaterThan(0);
    expect(res.state.board[5][1]).toBeNull();
    expect(res.state.board[5][2]).toBeNull();
  });
});

describe('Adventure Mode catalog and objective evaluator', () => {
  it('starts on Earth and contains 15 ordered stellar entities ending in Antares', () => {
    expect(ADVENTURE_STAGES.length).toBe(15);
    expect(ADVENTURE_STAGES[0].id).toBe('earth');
    expect(ADVENTURE_STAGES[0].name).toBe('Terra');
    expect(ADVENTURE_STAGES[9].id).toBe('sagittarius-a');
    expect(ADVENTURE_STAGES[14].id).toBe('antares');
    expect(ADVENTURE_STAGES[14].name).toBe('Antares');
  });

  it('evaluates score objective and completes when reached', () => {
    const earth = ADVENTURE_STAGES[0];
    const st = createAdventureInitialState(earth, 42);
    const metrics = createInitialAdventureMetrics();

    expect(evaluateStageObjective(earth.objective, st, metrics).completed).toBe(false);
    const won = evaluateStageObjective(earth.objective, { ...st, score: 250 }, metrics);
    expect(won.completed).toBe(true);
    expect(won.progressRatio).toBe(1);
  });

  it('tracks constellations and tile creations across moves via metrics', () => {
    const mars = ADVENTURE_STAGES[2];
    const st = createAdventureInitialState(mars, 99);
    const metrics = updateAdventureMetrics(createInitialAdventureMetrics(), {
      constellations: [
        { pivot: { row: 1, col: 1 }, cells: [], multiplier: 1.5, value: 2, bonusPoints: 10 },
      ],
      starsCreated: 0,
      mergedCells: [{ row: 1, col: 1, value: 5 }],
    });

    const marsProgress = evaluateStageObjective(mars.objective, st, metrics);
    expect(marsProgress.current).toBe(1);
    expect(marsProgress.completed).toBe(false);

    const moonProgress = evaluateStageObjective(ADVENTURE_STAGES[1].objective, st, metrics);
    expect(moonProgress.current).toBe(1);
    expect(moonProgress.completed).toBe(false);
  });

  it('awards 1 to 3 stars based on remaining moves', () => {
    const moon = ADVENTURE_STAGES[1]; // maxMoves: 30
    expect(computeStageStars(moon, { moves: 14, score: 500 })).toBe(3);
    expect(computeStageStars(moon, { moves: 22, score: 400 })).toBe(2);
    expect(computeStageStars(moon, { moves: 30, score: 300 })).toBe(1);
  });

  it('unlocks stages sequentially starting from Earth', () => {
    expect(isStageUnlocked(0, {})).toBe(true);
    expect(isStageUnlocked(1, {})).toBe(false);
    expect(isStageUnlocked(1, { earth: { completed: true, stars: 2, bestScore: 300 } })).toBe(true);
  });
});
