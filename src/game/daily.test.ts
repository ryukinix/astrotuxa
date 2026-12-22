import { describe, it, expect } from 'vitest';
import {
  GRID_SIZE,
  STAR_VALUE,
  applyGravity,
  countAdjacentEmptyPairs,
  createEmptyBoard,
  createInitialState,
  createSeededRng,
  findAlignedLineCells,
  hasAnyLegalAction,
  isBlockedCell,
  spawnGravityAnomaly,
} from '../../shared/engine.mjs';
import {
  DAILY_PHENOMENA,
  OFFICIAL_URL,
  applyDailyTurnDynamics,
  buildShareSummary,
  computeDailyStreak,
  createDailyEventRng,
  createDailyInitialState,
  getDailyChallengeInfo,
  getDailyGravityDirection,
  getDailyModifierTags,
  getNextDailyGravityInfo,
} from './daily';
import { CURATED_PUZZLES, createPuzzleInitialState } from './puzzles';

describe('AstroTuxa Daily Challenge', () => {
  it('computes a deterministic dayNumber, seed, and phenomenon for a given date', () => {
    const d1 = getDailyChallengeInfo(new Date(2026, 11, 15, 10, 0, 0));
    const d2 = getDailyChallengeInfo(new Date(2026, 11, 15, 22, 30, 0));
    const nextDay = getDailyChallengeInfo(new Date(2026, 11, 16, 8, 0, 0));

    expect(d1.dateKey).toBe('2026-12-15');
    expect(d1.dayNumber).toBe(15);
    expect(d1.seed).toBe(d2.seed);
    expect(d1.phenomenon).toEqual(d2.phenomenon);
    expect(nextDay.dayNumber).toBe(16);
    expect(nextDay.seed).not.toBe(d1.seed);
    expect(nextDay.phenomenon.id).not.toBe(d1.phenomenon.id);
  });

  it('builds a clean Wordle-style share summary with optional phenomenon label', () => {
    const text = buildShareSummary({
      isDaily: true,
      dayNumber: 15,
      score: 4280,
      supernovas: 2,
      moves: 48,
    });
    expect(text).toContain('AstroTuxa Diário #15');
    expect(text).toContain('💥×2');
    expect(text).toContain('48 jogadas');
    expect(text).toContain(OFFICIAL_URL);

    const withPhenomenon = buildShareSummary({
      isDaily: true,
      dayNumber: 22,
      phenomenonLabel: '🌀 Vórtice Gravitacional',
      score: 1850,
      supernovas: 1,
      moves: 31,
    });
    expect(withPhenomenon).toContain('AstroTuxa Diário #22 • 🌀 Vórtice Gravitacional');
  });

  it('computes consecutive daily streaks and initializes all curated puzzles cleanly', () => {
    const history = [
      { dateKey: '2026-12-16', dayNumber: 16, bestScore: 300, supernovas: 1, moves: 20, updatedAt: 3 },
      { dateKey: '2026-12-15', dayNumber: 15, bestScore: 250, supernovas: 0, moves: 18, updatedAt: 2 },
      { dateKey: '2026-12-14', dayNumber: 14, bestScore: 180, supernovas: 0, moves: 15, updatedAt: 1 },
      { dateKey: '2026-12-12', dayNumber: 12, bestScore: 400, supernovas: 1, moves: 25, updatedAt: 0 },
    ];
    expect(computeDailyStreak(history, '2026-12-16')).toBe(3);
    expect(computeDailyStreak(history.slice(1), '2026-12-16')).toBe(2); // still alive from yesterday

    expect(CURATED_PUZZLES.length).toBeGreaterThanOrEqual(8);
    for (const p of CURATED_PUZZLES) {
      const st = createPuzzleInitialState(p);
      expect(st.gameOver).toBe(false);
      expect(st.currentPiece).toBeTruthy();
    }
  });

  it('generates valid, playable, conflict-free daily boards across 60 consecutive days', () => {
    expect(DAILY_PHENOMENA.length).toBe(10);
    let prevPhenomenonId = '';

    for (let offset = 0; offset < 60; offset++) {
      const date = new Date(2026, 11, 1 + offset, 12, 0, 0);
      const info = getDailyChallengeInfo(date);
      expect(info.phenomenon.id).not.toBe(prevPhenomenonId);
      prevPhenomenonId = info.phenomenon.id;

      const s1 = createDailyInitialState(
        info,
        createSeededRng(info.seed),
        createDailyEventRng(info.seed),
      );
      const s2 = createDailyInitialState(
        info,
        createSeededRng(info.seed),
        createDailyEventRng(info.seed),
      );
      expect(s1).toEqual(s2);
      expect(s1.gameOver).toBe(false);
      expect(hasAnyLegalAction(s1)).toBe(true);
      expect(countAdjacentEmptyPairs(s1.board, s1.blockedCells)).toBeGreaterThanOrEqual(12);

      // No initial tile overlaps a blocked crater or anomaly, and no pre-formed 3+ match or Star+Star exists.
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const tile = s1.board[r][c];
          if (!tile) continue;
          expect(isBlockedCell(r, c, s1.blockedCells)).toBe(false);
          if (s1.anomalyCell) {
            expect(s1.anomalyCell.row === r && s1.anomalyCell.col === c).toBe(false);
          }
          if (tile.value < STAR_VALUE) {
            expect(findAlignedLineCells(s1.board, r, c, tile.value)).toHaveLength(0);
          } else {
            // Ensure no two Stars start orthogonally adjacent.
            const dirs = [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ];
            for (const [dr, dc] of dirs) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
                expect(s1.board[nr][nc]?.value).not.toBe(STAR_VALUE);
              }
            }
          }
        }
      }
    }
  });

  it('cycles rotating gravitational waves (down -> right -> up -> left) and telegraphs countdowns', () => {
    const modifiers = { gravityInterval: 5, gravityMode: 'rotating' as const };
    expect(getDailyGravityDirection(modifiers, 5)).toBe('down');
    expect(getDailyGravityDirection(modifiers, 10)).toBe('right');
    expect(getDailyGravityDirection(modifiers, 15)).toBe('up');
    expect(getDailyGravityDirection(modifiers, 20)).toBe('left');
    expect(getDailyGravityDirection(modifiers, 25)).toBe('down');

    expect(getNextDailyGravityInfo(modifiers, 0)).toEqual({
      direction: 'down',
      arrow: '⬇️',
      movesUntil: 5,
    });
    expect(getNextDailyGravityInfo(modifiers, 7)).toEqual({
      direction: 'right',
      arrow: '➡️',
      movesUntil: 3,
    });
    expect(getNextDailyGravityInfo(modifiers, 15)).toEqual({
      direction: 'left',
      arrow: '⬅️',
      movesUntil: 5,
    });
  });

  it('applies directional gravity (up, left, right) respecting craters and resolving merges', () => {
    const board = createEmptyBoard();
    board[0][0] = { id: 1, value: 3 };
    board[0][5] = { id: 2, value: 3 };
    board[1][5] = { id: 3, value: 3 };
    // Crater at (0, 3) stops tile (0, 0) from reaching right wall when pulling right,
    // while pulling left gathers tiles toward column 0.
    const stateRight = {
      ...createInitialState(() => 0.1, { blockedCells: [{ row: 0, col: 3 }] }),
      board,
      nextTileId: 10,
    };
    const resRight = applyGravity(stateRight, 'right', () => 0.5);
    expect(resRight.direction).toBe('right');
    expect(resRight.movedCount).toBe(1);
    expect(resRight.state.board[0][2]?.id).toBe(1);

    // Pull left on a board where three 2s collide on col 0 to form a merge.
    const b2 = createEmptyBoard();
    b2[0][5] = { id: 1, value: 2 };
    b2[1][4] = { id: 2, value: 2 };
    b2[2][0] = { id: 3, value: 2 };
    const stateLeft = {
      ...createInitialState(() => 0.1),
      board: b2,
      nextTileId: 10,
    };
    const resLeft = applyGravity(stateLeft, 'left', () => 0.5);
    expect(resLeft.movedCount).toBe(2);
    expect(resLeft.pointsGained).toBe(6);
    expect(resLeft.state.board[0][0]?.value === 3 || resLeft.state.board[1][0]?.value === 3).toBe(
      true,
    );

    // Pull up moves bottom tile to row 0.
    const b3 = createEmptyBoard();
    b3[5][2] = { id: 1, value: 4 };
    const stateUp = { ...createInitialState(() => 0.1), board: b3, nextTileId: 10 };
    const resUp = applyGravity(stateUp, 'up', () => 0.5);
    expect(resUp.movedCount).toBe(1);
    expect(resUp.state.board[0][2]?.id).toBe(1);
  });

  it('triggers daily periodic dynamics (gravity, debris, cryo freeze, and x2 anomaly)', () => {
    // Day #7 = cryo-storm (freezeInterval: 5, anomalyInterval: 7, initialAnomaly: true)
    const cryoInfo = getDailyChallengeInfo(new Date(2026, 11, 7, 12, 0, 0));
    expect(cryoInfo.phenomenon.id).toBe('cryo-storm');
    const eventRng = createDailyEventRng(cryoInfo.seed);
    let state = createDailyInitialState(cryoInfo, createSeededRng(cryoInfo.seed), eventRng);
    expect(state.anomalyCell).not.toBeNull();

    // Move 5 triggers cryo freeze on an occupied tile.
    const move5 = applyDailyTurnDynamics({ ...state, moves: 5 }, cryoInfo, eventRng);
    expect(move5.frozenCell).not.toBeNull();
    expect(move5.state.lockedCells?.length).toBe(1);
    expect(move5.banner).toContain('❄️');

    // Move 7 with no active anomaly spawns a fresh x2 anomaly.
    const move7 = applyDailyTurnDynamics(
      { ...move5.state, anomalyCell: null, moves: 7 },
      cryoInfo,
      eventRng,
    );
    expect(move7.anomalySpawned).not.toBeNull();
    expect(move7.state.anomalyCell).not.toBeNull();
    expect(move7.banner).toContain('Anomalia ×2');

    // spawnGravityAnomaly does not overwrite an active anomaly.
    const dup = spawnGravityAnomaly(move7.state, () => 0.5);
    expect(dup.spawned).toBe(false);

    // Day #10 = event-horizon (craters + rotating gravity /6 + debris /6 + initial Star)
    const horizonInfo = getDailyChallengeInfo(new Date(2026, 11, 10, 12, 0, 0));
    expect(horizonInfo.phenomenon.id).toBe('event-horizon');
    const tags = getDailyModifierTags(horizonInfo, 4);
    expect(tags.some((t) => t.includes('🌊 ⬇️ em 2'))).toBe(true);
    expect(tags.some((t) => t.includes('☄️ Detrito em 2'))).toBe(true);
    expect(tags.some((t) => t.includes('🪨 2 Crateras'))).toBe(true);
    expect(tags.some((t) => t.includes('★ Inicial'))).toBe(true);
  });
});
