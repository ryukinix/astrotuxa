import { describe, it, expect } from 'vitest';
import {
  ANOMALY_TTL,
  GRID_SIZE,
  HYPERNOVA_MULTIPLIER,
  STAR_VALUE,
  applyCellLocks,
  applyOrbitLock,
  clearOneDebrisTile,
  countAdjacentEmptyPairs,
  createEmptyBoard,
  createInitialState,
  createSeededRng,
  getConstellationLockTurns,
  getSpawnWeights,
  getStreakMultiplier,
  injectDebrisTile,
  pickRandomValue,
  placeTile,
  previewPlacement,
  rotatePiece,
  resolvePlacementCells,
  swapHoldPiece,
  isGameOver,
  type CursorPiece,
  type GameState,
} from '../../shared/engine.mjs';

const single = (v: number): CursorPiece => ({ kind: 'single', values: [v], orientation: 0 });
const dbl = (a: number, b: number, orientation = 0): CursorPiece => ({
  kind: 'double',
  values: [a, b],
  orientation,
});

function makeState(
  grid: (number | null)[][],
  currentPiece: CursorPiece = single(1),
  nextPiece: CursorPiece = single(1),
): GameState {
  let id = 1;
  const board = grid.map((row) =>
    row.map((val) => (val === null ? null : { id: id++, value: val })),
  );
  return {
    board,
    currentPiece,
    nextPiece,
    score: 0,
    moves: 0,
    supernovas: 0,
    gameOver: false,
    nextTileId: id,
  };
}

describe('AstroTuxa 6x6 single & double cursor placement engine', () => {
  it('initializes an empty 6x6 board with currentPiece and nextPiece', () => {
    const state = createInitialState(() => 0.1);
    expect(state.board).toHaveLength(GRID_SIZE);
    expect(state.board[0]).toHaveLength(GRID_SIZE);
    expect(state.board.flat().filter(Boolean)).toHaveLength(0);
    expect(state.currentPiece.kind).toBe('double');
    expect(state.gameOver).toBe(false);
  });

  it('rotates double pieces clockwise through orientations 0..3 with edge clamping', () => {
    let p = dbl(1, 2, 0);
    expect(resolvePlacementCells(p, 2, 5)).toEqual([
      { row: 2, col: 4, value: 1 },
      { row: 2, col: 5, value: 2 },
    ]);

    p = rotatePiece(p);
    expect(p.orientation).toBe(1);
    expect(resolvePlacementCells(p, 2, 2)).toEqual([
      { row: 2, col: 2, value: 1 },
      { row: 3, col: 2, value: 2 },
    ]);

    p = rotatePiece(p);
    expect(p.orientation).toBe(2);
    expect(resolvePlacementCells(p, 2, 2)).toEqual([
      { row: 2, col: 2, value: 1 },
      { row: 2, col: 1, value: 2 },
    ]);

    p = rotatePiece(p);
    expect(p.orientation).toBe(3);
    expect(resolvePlacementCells(p, 2, 2)).toEqual([
      { row: 2, col: 2, value: 1 },
      { row: 1, col: 2, value: 2 },
    ]);
  });

  it('merges 3+ aligned tiles into the pivot (last placed cell)', () => {
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    grid[2][1] = 1;
    grid[2][2] = 1;
    const state = makeState(grid, single(1), single(2));
    const res = placeTile(state, 2, 3, () => 0.9);

    expect(res.placed).toBe(true);
    expect(res.state.board[2][1]).toBeNull();
    expect(res.state.board[2][2]).toBeNull();
    expect(res.state.board[2][3]?.value).toBe(2);
    expect(res.mergePoints).toBe(3);
  });

  it('places a double piece and merges aligned lines on its pivots', () => {
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    grid[2][0] = 1;
    grid[2][1] = 1;
    const state = makeState(grid, dbl(1, 3, 0), single(1));
    const res = placeTile(state, 2, 2, () => 0.9);

    expect(res.placed).toBe(true);
    expect(res.placedCells).toHaveLength(2);
    expect(res.state.board[2][0]).toBeNull();
    expect(res.state.board[2][1]).toBeNull();
    expect(res.state.board[2][2]?.value).toBe(2);
    expect(res.state.board[2][3]?.value).toBe(3);
    expect(res.mergePoints).toBe(3);
  });

  it('resolves two independent merges from a double piece with different values independently', () => {
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    // Left half of [1, 2] at (2,2) completes three 1s: (2,0)=1, (2,1)=1, (2,2)=1 -> becomes 2 (+3)
    // Right half of [1, 2] at (2,3) completes three 2s: (0,3)=2, (1,3)=2, (2,3)=2 -> becomes 3 (+6)
    // Both must resolve independently (total +9, board[2][2]=2 and board[2][3]=3),
    // WITHOUT the newly created '2' at (2,2) stealing the vertical 2s at col 3!
    grid[2][0] = 1;
    grid[2][1] = 1;
    grid[0][3] = 2;
    grid[1][3] = 2;

    const state = makeState(grid, dbl(1, 2, 0), single(1));
    const res = placeTile(state, 2, 2, () => 0.9);

    expect(res.placed).toBe(true);
    expect(res.state.board[2][0]).toBeNull();
    expect(res.state.board[2][1]).toBeNull();
    expect(res.state.board[0][3]).toBeNull();
    expect(res.state.board[1][3]).toBeNull();
    expect(res.state.board[2][2]?.value).toBe(2);
    expect(res.state.board[2][3]?.value).toBe(3);
    expect(res.mergePoints).toBe(9); // 3*1 + 3*2 independently
    expect(res.mergedCells).toHaveLength(2);
    expect(res.mergingTiles.every((t) => t.step === 0)).toBe(true);
  });

  it('supports chain reactions on the same pivot (1->2->3)', () => {
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    grid[2][0] = 1;
    grid[2][1] = 1;
    grid[0][2] = 2;
    grid[1][2] = 2;

    const state = makeState(grid, single(1), single(1));
    const res = placeTile(state, 2, 2, () => 0.9);

    expect(res.placed).toBe(true);
    expect(res.chainCount).toBe(2);
    expect(res.state.board[2][2]?.value).toBe(3);
    expect(res.mergePoints).toBe(9);
  });

  it('merges three 6s into a Star and detonates 3x3 Supernova if adjacent to another Star', () => {
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    grid[2][0] = 6;
    grid[2][1] = 6;
    grid[2][3] = STAR_VALUE;
    grid[1][2] = 4;
    grid[3][1] = 5;
    grid[5][5] = 3;

    const state = makeState(grid, single(6), single(1));
    const res = placeTile(state, 2, 2, () => 0.9);

    expect(res.placed).toBe(true);
    expect(res.starsCreated).toBe(1);
    expect(res.explosions).toHaveLength(1);
    expect(res.explosions[0].sum).toBe(23);
    expect(res.explosions[0].destroyedTiles).toHaveLength(2);
    expect(res.explosionPoints).toBe(161);
    expect(res.state.score).toBe(179);
    expect(res.state.board[5][5]?.value).toBe(3);
  });

  it('merges any 3+ orthogonally connected group (2x2 square, L, T, S/Z, U), without merging diagonals', () => {
    // 2x2 square centered on pivot (2,2): (2,3)=1, (3,2)=1, (3,3)=1 -> all 4 merge into (2,2)!
    const gridSquare = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridSquare[2][3] = 1;
    gridSquare[3][2] = 1;
    gridSquare[3][3] = 1;
    const resSquare = placeTile(makeState(gridSquare, single(1), single(1)), 2, 2, () => 0.9);
    expect(resSquare.placed).toBe(true);
    expect(resSquare.state.board[2][3]).toBeNull();
    expect(resSquare.state.board[3][2]).toBeNull();
    expect(resSquare.state.board[3][3]).toBeNull();
    expect(resSquare.state.board[2][2]?.value).toBe(2);
    expect(resSquare.constellations.length).toBe(1);
    expect(resSquare.constellations[0].multiplier).toBe(1.5);
    expect(resSquare.mergePoints).toBe(6); // 4 * 1 * 1.5

    // S/Z zig-zag (4 tiles): (1,0)=2, (1,1)=2, (2,2)=2, placing 2 at (2,1) -> all 4 merge!
    const gridZig = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridZig[1][0] = 2;
    gridZig[1][1] = 2;
    gridZig[2][2] = 2;
    const resZig = placeTile(makeState(gridZig, single(2), single(1)), 2, 1, () => 0.9);
    expect(resZig.placed).toBe(true);
    expect(resZig.state.board[1][0]).toBeNull();
    expect(resZig.state.board[1][1]).toBeNull();
    expect(resZig.state.board[2][2]).toBeNull();
    expect(resZig.state.board[2][1]?.value).toBe(3);
    expect(resZig.constellations.length).toBe(1);
    expect(resZig.mergePoints).toBe(12); // 4 * 2 * 1.5

    // Pure diagonal: (0,0)=2, (2,2)=2, placing 2 at (1,1) -> NO merge!
    const gridDiag = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridDiag[0][0] = 2;
    gridDiag[2][2] = 2;
    const resDiag = placeTile(makeState(gridDiag, single(2), single(1)), 1, 1, () => 0.9);
    expect(resDiag.placed).toBe(true);
    expect(resDiag.mergedCells).toHaveLength(0);
    expect(resDiag.state.board[0][0]?.value).toBe(2);
    expect(resDiag.state.board[1][1]?.value).toBe(2);
    expect(resDiag.state.board[2][2]?.value).toBe(2);

    // 4-tile T-shape centered on pivot (2,2): (2,1)=2, (2,3)=2, (3,2)=2
    const gridT = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridT[2][1] = 2;
    gridT[2][3] = 2;
    gridT[3][2] = 2;
    const resT = placeTile(makeState(gridT, single(2), single(1)), 2, 2, () => 0.9);
    expect(resT.placed).toBe(true);
    expect(resT.state.board[2][1]).toBeNull();
    expect(resT.state.board[2][3]).toBeNull();
    expect(resT.state.board[3][2]).toBeNull();
    expect(resT.state.board[2][2]?.value).toBe(3);
    expect(resT.mergePoints).toBe(12); // 4 * 2 * 1.5 Constellation bonus
    expect(resT.constellations.length).toBe(1);
    expect(resT.constellations[0].multiplier).toBe(1.5);

    // 4-tile T-shape when placing at the STEM TIP (3,2) while bar (2,1)-(2,2)-(2,3) already exists
    const gridTStem = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridTStem[2][1] = 2;
    gridTStem[2][2] = 2;
    gridTStem[2][3] = 2;
    const resTStem = placeTile(makeState(gridTStem, single(2), single(1)), 3, 2, () => 0.9);
    expect(resTStem.placed).toBe(true);
    expect(resTStem.state.board[2][1]).toBeNull();
    expect(resTStem.state.board[2][2]).toBeNull();
    expect(resTStem.state.board[2][3]).toBeNull();
    expect(resTStem.state.board[3][2]?.value).toBe(3); // pivot is the last placed piece (3,2)
    expect(resTStem.mergePoints).toBe(12);

    // 4-tile T-shape when placing at the BAR TIP (2,3) while (2,1)-(2,2)-(3,2) already exist
    const gridTBar = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridTBar[2][1] = 2;
    gridTBar[2][2] = 2;
    gridTBar[3][2] = 2;
    const resTBar = placeTile(makeState(gridTBar, single(2), single(1)), 2, 3, () => 0.9);
    expect(resTBar.placed).toBe(true);
    expect(resTBar.state.board[2][1]).toBeNull();
    expect(resTBar.state.board[2][2]).toBeNull();
    expect(resTBar.state.board[3][2]).toBeNull();
    expect(resTBar.state.board[2][3]?.value).toBe(3);
    expect(resTBar.mergePoints).toBe(12);

    // 3-tile L-shape when placing at the END TIP (3,1) while (2,1)-(2,2) already exist
    const gridLTip = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridLTip[2][1] = 1;
    gridLTip[2][2] = 1;
    const resLTip = placeTile(makeState(gridLTip, single(1), single(1)), 3, 1, () => 0.9);
    expect(resLTip.placed).toBe(true);
    expect(resLTip.state.board[2][1]).toBeNull();
    expect(resLTip.state.board[2][2]).toBeNull();
    expect(resLTip.state.board[3][1]?.value).toBe(2);
    expect(resLTip.mergePoints).toBe(3);

    // Discontinuous gap: (2,0)=1, (2,1)=2, (2,2)=1, placing 1 at (2,3) -> only 2 continuous 1s -> NO merge
    const gridGap = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridGap[2][0] = 1;
    gridGap[2][1] = 2;
    gridGap[2][2] = 1;
    const resGap = placeTile(makeState(gridGap, single(1), single(1)), 2, 3, () => 0.9);
    expect(resGap.placed).toBe(true);
    expect(resGap.mergePoints).toBe(0);
    expect(resGap.state.board[2][3]?.value).toBe(1);
  });

  it('detects game over when a double piece has no adjacent empty pair', () => {
    const board = createEmptyBoard();
    let id = 1;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if ((r === 0 && c === 0) || (r === 1 && c === 1)) continue;
        board[r][c] = { id: id++, value: 1 };
      }
    }
    expect(isGameOver(board, single(1))).toBe(false);
    expect(isGameOver(board, dbl(1, 2))).toBe(true);
  });

  it('scales spawn probabilities proportionally to tiles currently on the board', () => {
    const empty = createEmptyBoard();
    const emptyWeights = getSpawnWeights(empty);
    const emptyTotal = emptyWeights.reduce((a, b) => a + b, 0);
    const emptyP34 = (emptyWeights[3] + emptyWeights[4]) / emptyTotal;
    const emptyP12 = (emptyWeights[1] + emptyWeights[2]) / emptyTotal;

    // Board loaded with 1s and 2s -> 1 & 2 probability rises even further
    const board12 = createEmptyBoard();
    let id = 1;
    for (let c = 0; c < 6; c++) {
      board12[0][c] = { id: id++, value: 1 };
      board12[1][c] = { id: id++, value: 2 };
    }
    const w12 = getSpawnWeights(board12);
    const t12 = w12.reduce((a, b) => a + b, 0);
    expect((w12[1] + w12[2]) / t12).toBeGreaterThan(emptyP12);
    expect((w12[1] + w12[2]) / t12).toBeGreaterThan(0.9);

    // Board loaded with 3s and 4s -> 3 & 4 probability rises dramatically
    const board34 = createEmptyBoard();
    for (let c = 0; c < 6; c++) {
      board34[0][c] = { id: id++, value: 3 };
      board34[1][c] = { id: id++, value: 4 };
    }
    // Stars on the board should not corrupt weights
    board34[2][1] = { id: id++, value: STAR_VALUE };

    const w34 = getSpawnWeights(board34);
    const t34 = w34.reduce((a, b) => a + b, 0);
    expect((w34[3] + w34[4]) / t34).toBeGreaterThan(emptyP34);
    expect((w34[3] + w34[4]) / t34).toBeGreaterThan(0.7);

    // Tile 6 scales with diminishing returns and a soft anti-snowball cap
    const board6 = createEmptyBoard();
    for (let c = 0; c < 6; c++) {
      board6[0][c] = { id: id++, value: 6 };
    }
    const w6 = getSpawnWeights(board6);
    const t6 = w6.reduce((a, b) => a + b, 0);
    expect(w6[6] / t6).toBeGreaterThan(0.25);
    expect(w6[6] / t6).toBeLessThan(0.5);

    // Adding even more 6s hits the soft cap instead of snowballing linearly
    const board12Sixes = createEmptyBoard();
    for (let c = 0; c < 6; c++) {
      board12Sixes[0][c] = { id: id++, value: 6 };
      board12Sixes[1][c] = { id: id++, value: 6 };
    }
    expect(getSpawnWeights(board12Sixes)[6]).toBeCloseTo(w6[6], 5);

    // Deterministic sampling across [0, 1) reflects the shifted distribution
    let count34 = 0;
    const samples = 200;
    for (let i = 0; i < samples; i++) {
      const val = pickRandomValue(() => (i + 0.5) / samples, board34);
      if (val === 3 || val === 4) count34 += 1;
    }
    expect(count34 / samples).toBeGreaterThan(0.7);
  });

  it('previews merges, Star creation, and 3x3 Supernova blast zone without mutating board', () => {
    const board = createEmptyBoard();
    board[2][1] = { id: 1, value: 6 };
    board[2][2] = { id: 2, value: 6 };
    board[1][3] = { id: 3, value: STAR_VALUE }; // adjacent to (2,3) -> triggers Supernova!
    board[3][3] = { id: 4, value: 4 };

    const prev = previewPlacement(board, single(6), 2, 3);
    expect(prev.valid).toBe(true);
    expect(prev.willFormStar).toBe(true);
    expect(prev.willExplode).toBe(true);
    expect(prev.mergingCoords.length).toBeGreaterThanOrEqual(2);
    expect(prev.explosionCells.length).toBe(9);
    // Original board remains untouched
    expect(board[2][3]).toBeNull();
    expect(board[2][1]?.value).toBe(6);
  });

  it('counts distinct adjacent empty pairs accurately for Danger State', () => {
    const empty = createEmptyBoard();
    // 6x6 empty grid has 6*5 horizontal + 5*6 vertical = 60 adjacent empty pairs
    expect(countAdjacentEmptyPairs(empty)).toBe(60);

    const almostFull = createEmptyBoard();
    let id = 1;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        almostFull[r][c] = { id: id++, value: 1 };
      }
    }
    // Open a 2x2 empty square at (0,0)-(1,1) -> 4 adjacent pairs (2 horiz + 2 vert)
    almostFull[0][0] = null;
    almostFull[0][1] = null;
    almostFull[1][0] = null;
    almostFull[1][1] = null;
    expect(countAdjacentEmptyPairs(almostFull)).toBe(4);

    // Block (1,1) -> only (0,0)-(0,1) and (0,0)-(1,0) remain -> 2 pairs (danger zone!)
    almostFull[1][1] = { id: id++, value: 2 };
    expect(countAdjacentEmptyPairs(almostFull)).toBe(2);
  });

  it('supports Orbit (Hold) at any time during a turn without consuming the turn or rerolling', () => {
    const gridEmpty = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    const st0 = makeState(gridEmpty, single(1), dbl(2, 3));
    const hold1 = swapHoldPiece(st0, () => 0.1);
    expect(hold1.swapped).toBe(true);
    expect(hold1.state.heldPiece?.values).toEqual([1]);
    expect(hold1.state.currentPiece.values).toEqual([2, 3]);
    const upcomingAfterFirst = hold1.state.nextPiece;

    // Swapping again in the same turn swaps current <-> held without rerolling nextPiece
    const holdAgain = swapHoldPiece(hold1.state, () => 0.9);
    expect(holdAgain.swapped).toBe(true);
    expect(holdAgain.state.currentPiece.values).toEqual([1]);
    expect(holdAgain.state.heldPiece?.values).toEqual([2, 3]);
    expect(holdAgain.state.nextPiece).toEqual(upcomingAfterFirst);

    // Explicitly disabled Orbit (e.g. Jupiter stage / puzzles) remains blocked
    const blocked = swapHoldPiece({ ...holdAgain.state, disableHold: true }, () => 0.1);
    expect(blocked.swapped).toBe(false);
  });

  it('produces identical piece streams with createSeededRng and injects debris on disruption', () => {
    const s1 = createInitialState(createSeededRng(424242));
    const s2 = createInitialState(createSeededRng(424242));
    expect(s1.currentPiece).toEqual(s2.currentPiece);
    expect(s1.nextPiece).toEqual(s2.nextPiece);

    const disrupted = injectDebrisTile(s1, createSeededRng(99));
    expect(disrupted.injected).toBe(true);
    expect(disrupted.cell?.value).toBe(1);
    const { row, col } = disrupted.cell!;
    expect(disrupted.state.board[row][col]?.value).toBe(1);
  });

  it('awards 2x Constellation bonus for 5-tile Cross', () => {
    // 5-tile Cross of 3s around (2,2) -> base 5*3 = 15, x2 Constellation = 30
    const gridCross = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridCross[1][2] = 3;
    gridCross[3][2] = 3;
    gridCross[2][1] = 3;
    gridCross[2][3] = 3;
    const crossRes = placeTile(makeState(gridCross, single(3), single(1)), 2, 2, () => 0.5);
    expect(crossRes.mergePoints).toBe(30);
    expect(crossRes.constellations.length).toBe(1);
    expect(crossRes.constellations[0].multiplier).toBe(2);
  });

  it('enforces Hard Mode: locks rotation, checks axis-only placement, and doubles all double-piece points', () => {
    // 1. Double-piece merge in Hard Mode ignores orientationOverride and scores 2x points
    const grid = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    grid[2][0] = 2;
    grid[2][1] = 2;
    const hardState: GameState = {
      ...makeState(grid, dbl(2, 4, 0), single(1)),
      hardMode: true,
    };
    // Pass orientationOverride=1 (vertical) — must be ignored, placed horizontally at (2,2) & (2,3)
    const res = placeTile(hardState, 2, 2, () => 0.9, 1);
    expect(res.placed).toBe(true);
    expect(res.state.board[2][2]?.value).toBe(3); // merged 2+2+2 -> 3
    expect(res.state.board[2][3]?.value).toBe(4); // second half stayed horizontal, not vertical
    expect(res.mergePoints).toBe(12); // base 3*2 = 6, doubled to 12 in Hard Mode
    expect(res.pointsGained).toBe(12);
    expect(res.hardModeDoubleBonus).toBe(true);

    // 2. Single-piece placement in Hard Mode scores normal 1x points
    const gridSingle = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridSingle[2][0] = 2;
    gridSingle[2][1] = 2;
    const hardSingle: GameState = {
      ...makeState(gridSingle, single(2), single(1)),
      hardMode: true,
    };
    const resSingle = placeTile(hardSingle, 2, 2, () => 0.9);
    expect(resSingle.pointsGained).toBe(6); // normal 3*2 = 6
    expect(resSingle.hardModeDoubleBonus).toBe(false);

    // 3. Double-piece Supernova in Hard Mode doubles explosion points as well
    const gridSup = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridSup[2][0] = 6;
    gridSup[2][1] = 6;
    gridSup[1][2] = STAR_VALUE;
    const hardSup: GameState = {
      ...makeState(gridSup, dbl(6, 1, 0), single(1)),
      hardMode: true,
    };
    const resSup = placeTile(hardSup, 2, 2, () => 0.9);
    expect(resSup.explosions.length).toBe(1);
    // Normal merge = 3*6 = 18 -> Hard Mode 36; Explosion sum = 7+7+1 = 15, *7 = 105 -> Hard Mode 210
    expect(resSup.mergePoints).toBe(36);
    expect(resSup.explosionPoints).toBe(210);
    expect(resSup.pointsGained).toBe(246);

    // 4. Axis-only placement check: only a vertical empty pair exists, so horizontal double cannot fit
    const full = createEmptyBoard();
    let id = 1;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        full[r][c] = { id: id++, value: 1 };
      }
    }
    full[0][0] = null;
    full[1][0] = null; // vertical pair only
    const stateStuck: GameState = {
      board: full,
      currentPiece: dbl(2, 3, 0), // horizontal
      nextPiece: dbl(2, 3, 0),
      heldPiece: null,
      holdUsedThisTurn: true,
      hardMode: true,
      score: 0,
      moves: 0,
      supernovas: 0,
      gameOver: false,
      nextTileId: id,
    };
    expect(isGameOver(full, stateStuck.currentPiece)).toBe(false); // normal mode can rotate
    expect(placeTile(stateStuck, 0, 0).placed).toBe(false);
    // Swap to vertical piece -> fits!
    const stateFits: GameState = { ...stateStuck, currentPiece: dbl(2, 3, 1) };
    expect(placeTile(stateFits, 0, 0).placed).toBe(true);
  });

  it('triggers Hypernova cross-blast (row + col, x10) when 3+ Stars collide', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    // Two Stars adjacent to (2, 2), plus two 6s so placing 6 at (2, 2) forges a 3rd Star
    grid[1][2] = STAR_VALUE;
    grid[3][2] = STAR_VALUE;
    grid[2][0] = 6;
    grid[2][1] = 6;
    // Far tiles along row 2 and col 2 that would NOT be hit by a 3x3 Supernova
    grid[2][5] = 4;
    grid[5][2] = 3;
    // Diagonal tile outside cross (must survive Hypernova)
    grid[0][0] = 2;

    const state = makeState(grid, single(6), single(1));
    const prev = previewPlacement(state.board, state.currentPiece, 2, 2);
    expect(prev.willExplode).toBe(true);
    expect(prev.willHypernova).toBe(true);

    const res = placeTile(state, 2, 2, () => 0.5);
    expect(res.hypernovasCount).toBe(1);
    expect(res.explosions).toHaveLength(1);
    expect(res.explosions[0].isHypernova).toBe(true);
    // Row 2 and Col 2 cleared; (0, 0) survives
    expect(res.state.board[2][5]).toBeNull();
    expect(res.state.board[5][2]).toBeNull();
    expect(res.state.board[0][0]?.value).toBe(2);
    // Sum = 7 + 7 + 7 + 4 + 3 = 28 -> * 10 = 280 explosion points
    expect(res.explosionPoints).toBe(28 * HYPERNOVA_MULTIPLIER);
    // A Gravity Anomaly cell spawns after the blast
    expect(res.state.anomalyCell).not.toBeNull();
    expect(res.state.anomalyCell?.ttl).toBe(ANOMALY_TTL);
  });

  it('builds Fusion Momentum streak multiplier on consecutive merges and resets on quiet turn', () => {
    expect(getStreakMultiplier(1)).toBe(1);
    expect(getStreakMultiplier(2)).toBe(1);
    expect(getStreakMultiplier(3)).toBe(1.25);
    expect(getStreakMultiplier(5)).toBe(1.5);

    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[0][0] = 2;
    grid[0][1] = 2;
    const state: GameState = {
      ...makeState(grid, single(2), single(1)),
      mergeStreak: 2, // 3rd consecutive merge -> x1.25
    };
    const res = placeTile(state, 0, 2, () => 0.5);
    expect(res.mergeStreak).toBe(3);
    expect(res.streakMultiplier).toBe(1.25);
    // Base merge = 3 * 2 = 6 -> * 1.25 = 8 (rounded)
    expect(res.pointsGained).toBe(Math.round(6 * 1.25));

    // Non-merge move resets streak to 0
    const resQuiet = placeTile(res.state, 5, 5, () => 0.5);
    expect(resQuiet.mergeStreak).toBe(0);
    expect(resQuiet.streakMultiplier).toBe(1);
  });

  it('doubles points when a merge pivots on an active Gravity Anomaly cell and consumes it', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[2][0] = 3;
    grid[2][1] = 3;
    const state: GameState = {
      ...makeState(grid, single(3), single(1)),
      anomalyCell: { row: 2, col: 2, ttl: 3 },
    };
    const prev = previewPlacement(state.board, state.currentPiece, 2, 2, [], state.anomalyCell);
    expect(prev.willTriggerAnomaly).toBe(true);

    const res = placeTile(state, 2, 2, () => 0.5);
    expect(res.anomalyTriggered).toBe(true);
    // Base merge = 3 * 3 = 9 -> doubled by Anomaly = 18
    expect(res.pointsGained).toBe(18);
    expect(res.state.anomalyCell).toBeNull();
  });

  it('clearOneDebrisTile removes a level-1 debris tile for competitive counter-attack', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[4][4] = 1;
    grid[0][0] = 3;
    const state = makeState(grid);
    const res = clearOneDebrisTile(state, () => 0.1);
    expect(res.cleared).toBe(true);
    expect(res.cell?.row).toBe(4);
    expect(res.cell?.col).toBe(4);
    expect(res.state.board[4][4]).toBeNull();
    expect(res.state.board[0][0]?.value).toBe(3);
    // Second call with no level-1 tiles left is a no-op
    expect(clearOneDebrisTile(res.state).cleared).toBe(false);
  });

  it('marks attack-injected debris with isDebris and prioritizes clearing it first', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[0][0] = 1; // regular level-1 tile
    const base = makeState(grid);
    const injected = injectDebrisTile(base, () => 0.5);
    expect(injected.injected).toBe(true);
    const cell = injected.cell!;
    expect(injected.state.board[cell.row][cell.col]?.isDebris).toBe(true);

    // clearOneDebrisTile must remove the attack debris tile before the regular level-1 tile at (0,0)
    const cleared = clearOneDebrisTile(injected.state, () => 0);
    expect(cleared.cleared).toBe(true);
    expect(cleared.cell?.row).toBe(cell.row);
    expect(cleared.cell?.col).toBe(cell.col);
    expect(cleared.state.board[0][0]?.value).toBe(1);
  });

  it('Constellation Lock prevents locked tiles from merging and expires after N turns', () => {
    expect(getConstellationLockTurns(4)).toBe(2);
    expect(getConstellationLockTurns(5)).toBe(3);
    expect(getConstellationLockTurns(6)).toBe(4);

    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[2][0] = 2;
    grid[2][1] = 2;
    const base = makeState(grid, single(2), single(1));

    // Lock (2,1) for 2 turns
    const locked = applyCellLocks(base, [{ row: 2, col: 1 }], 2);
    expect(locked.lockedCount).toBe(1);

    // Placing 2 at (2,2) must NOT merge because (2,1) is locked
    const preview = previewPlacement(
      locked.state.board,
      locked.state.currentPiece,
      2,
      2,
      [],
      null,
      locked.state.lockedCells,
    );
    expect(preview.valid).toBe(true);
    expect(preview.mergingCoords).toHaveLength(0);

    const move1 = placeTile(locked.state, 2, 2, () => 0.5);
    expect(move1.placed).toBe(true);
    expect(move1.mergedCells).toHaveLength(0);
    // Lock ticks down from 2 -> 1
    expect(move1.state.lockedCells).toEqual([{ row: 2, col: 1, turns: 1 }]);

    // Second move ticks lock from 1 -> 0 (unlocked)
    const move2 = placeTile({ ...move1.state, currentPiece: single(4) }, 5, 5, () => 0.5);
    expect(move2.state.lockedCells).toEqual([]);
  });

  it('Orbit Lock blocks swapHoldPiece for N turns and ticks down each move', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    const base = makeState(grid, single(1), single(2));
    const locked = applyOrbitLock(base, 2);
    expect(locked.locked).toBe(true);
    expect(locked.state.holdLockedTurns).toBe(2);

    // Swap is rejected while locked
    expect(swapHoldPiece(locked.state).swapped).toBe(false);

    // Move 1 -> 1 turn left
    const m1 = placeTile(locked.state, 0, 0, () => 0.5);
    expect(m1.state.holdLockedTurns).toBe(1);
    expect(swapHoldPiece(m1.state).swapped).toBe(false);

    // Move 2 -> unlocked
    const m2 = placeTile(m1.state, 0, 1, () => 0.5);
    expect(m2.state.holdLockedTurns).toBe(0);
    expect(swapHoldPiece(m2.state).swapped).toBe(true);
  });

  it('Dual Core (6+ tiles with double piece): spawns 2 upgraded tiles on the double piece halves', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    // Two disconnected pairs of [1] bridged by double [1,1] at (1,1)-(1,2)
    grid[0][0] = 1;
    grid[0][1] = 1;
    grid[2][2] = 1;
    grid[2][3] = 1;

    const state = makeState(grid, dbl(1, 1, 0), single(3));
    const preview = previewPlacement(state.board, state.currentPiece, 1, 1);
    expect(preview.valid).toBe(true);
    expect(preview.willDualCore).toBe(true);
    expect(preview.pivotCoords).toHaveLength(2);

    const res = placeTile(state, 1, 1, () => 0.5);
    expect(res.placed).toBe(true);
    expect(res.dualCoreCount).toBe(1);
    expect(res.constellations[0].isDualCore).toBe(true);
    // Both halves of the placed double become [2]; the other 4 cells are cleared
    expect(res.state.board[1][1]?.value).toBe(2);
    expect(res.state.board[1][2]?.value).toBe(2);
    expect(res.state.board[0][0]).toBeNull();
    expect(res.state.board[0][1]).toBeNull();
    expect(res.state.board[2][2]).toBeNull();
    expect(res.state.board[2][3]).toBeNull();
  });

  it('Dual Core (6+ tiles with single piece): spawns 2 upgraded tiles on pivot + best orthogonal neighbor', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    // 5 existing [1] tiles around (1,1): pair top (0,0)-(0,1), pair right (1,2)-(1,3), single bottom (2,1)
    grid[0][0] = 1;
    grid[0][1] = 1;
    grid[1][2] = 1;
    grid[1][3] = 1;
    grid[2][1] = 1;

    const state = makeState(grid, single(1), single(4));
    const res = placeTile(state, 1, 1, () => 0.5);
    expect(res.dualCoreCount).toBe(1);
    // Pivot (1,1) + highest-degree/central orthogonal neighbor (1,2) both become [2]
    expect(res.state.board[1][1]?.value).toBe(2);
    expect(res.state.board[1][2]?.value).toBe(2);
    expect(res.state.board[0][0]).toBeNull();
    expect(res.state.board[0][1]).toBeNull();
    expect(res.state.board[1][3]).toBeNull();
    expect(res.state.board[2][1]).toBeNull();
  });

  it('Dual Core chains with a single waiting [2] to evolve naturally into [3]', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[0][0] = 1;
    grid[0][1] = 1;
    grid[2][2] = 1;
    grid[2][3] = 1;
    // Just ONE waiting [2] next to the second nucleus (1,2)
    grid[1][3] = 2;

    const state = makeState(grid, dbl(1, 1, 0), single(4));
    const res = placeTile(state, 1, 1, () => 0.5);
    expect(res.dualCoreCount).toBe(1);
    expect(res.chainCount).toBeGreaterThanOrEqual(2);
    // The 2 new [2]s + waiting [2] at (1,3) merged into a [3]!
    const threes = res.state.board.flat().filter((t) => t?.value === 3);
    const twos = res.state.board.flat().filter((t) => t?.value === 2);
    expect(threes).toHaveLength(1);
    expect(twos).toHaveLength(0);
  });

  it('Dual Core on 6x [6] creates two adjacent Stars and triggers a natural Supernova', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[0][1] = 6;
    grid[0][2] = 6;
    grid[2][1] = 6;
    grid[2][2] = 6;
    grid[1][0] = 4; // bystander in 3x3 blast radius

    const state = makeState(grid, dbl(6, 6, 0), single(1));
    const preview = previewPlacement(state.board, state.currentPiece, 1, 1);
    expect(preview.willDualCore).toBe(true);
    expect(preview.willExplode).toBe(true);

    const res = placeTile(state, 1, 1, () => 0.5);
    expect(res.dualCoreCount).toBe(1);
    expect(res.starsCreated).toBe(2);
    expect(res.explosions).toHaveLength(1);
    expect(res.state.supernovas).toBe(1);
    // Bystander [4] at (1,0) was blasted by the resulting 3x3 Supernova
    expect(res.state.board[1][0]).toBeNull();
  });

  it('5-tile constellation remains a single nucleus (dualCoreCount === 0)', () => {
    const grid = Array.from({ length: 6 }, () => Array(6).fill(null));
    grid[0][0] = 1;
    grid[0][1] = 1;
    grid[1][2] = 1;
    grid[2][1] = 1;

    const state = makeState(grid, single(1), single(4));
    const res = placeTile(state, 1, 1, () => 0.5);
    expect(res.dualCoreCount).toBe(0);
    const twos = res.state.board.flat().filter((t) => t?.value === 2);
    expect(twos).toHaveLength(1);
    expect(res.state.board[1][1]?.value).toBe(2);
  });
});
