import { describe, it, expect } from 'vitest';
import {
  GRID_SIZE,
  STAR_VALUE,
  createEmptyBoard,
  createInitialState,
  placeTile,
  rotatePiece,
  resolvePlacementCells,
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

  it('merges continuous L-shape and T-shape through the pivot, without pulling zig-zag/non-aligned tiles', () => {
    // 3-tile L-shape centered on pivot (2,2): (2,3)=1 and (3,2)=1, plus non-aligned diagonal (3,3)=1
    const gridL = Array.from({ length: 6 }, () => Array<number | null>(6).fill(null));
    gridL[2][3] = 1;
    gridL[3][2] = 1;
    gridL[3][3] = 1; // NOT continuously aligned with pivot (2,2) -> must remain untouched!
    const resL = placeTile(makeState(gridL, single(1), single(1)), 2, 2, () => 0.9);
    expect(resL.placed).toBe(true);
    expect(resL.state.board[2][3]).toBeNull();
    expect(resL.state.board[3][2]).toBeNull();
    expect(resL.state.board[2][2]?.value).toBe(2);
    expect(resL.state.board[3][3]?.value).toBe(1); // diagonal corner was NOT merged
    expect(resL.mergePoints).toBe(3);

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
    expect(resT.mergePoints).toBe(8); // 4 * 2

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
    expect(resTStem.mergePoints).toBe(8);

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
    expect(resTBar.mergePoints).toBe(8);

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
});
