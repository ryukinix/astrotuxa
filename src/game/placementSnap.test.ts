import { describe, it, expect } from 'vitest';
import { createEmptyBoard, type CursorPiece } from '../../shared/engine.mjs';
import { resolvePointerTarget } from './placementSnap';

const rect = { left: 0, top: 0, width: 360, height: 360 }; // 60px per cell
const single = (v: number): CursorPiece => ({ kind: 'single', values: [v], orientation: 0 });
const dbl = (a: number, b: number, orientation = 0): CursorPiece => ({
  kind: 'double',
  values: [a, b],
  orientation,
});

describe('resolvePointerTarget magnetic snap & center projection', () => {
  it('never misses on gaps between cells', () => {
    const board = createEmptyBoard();
    // Exact boundary between col 1 and col 2 (x = 120)
    const res = resolvePointerTarget(rect, 120, 120, single(1), board);
    expect(res?.valid).toBe(true);
    expect(res?.anchor).toEqual({ row: 2, col: 2 });
  });

  it('aligns horizontal double pieces by their visual center for both orientations 0 and 2', () => {
    const board = createEmptyBoard();
    // Visual center of cols 2 & 3 is x = 180 (colFloat = 3.0)
    const res0 = resolvePointerTarget(rect, 180, 150, dbl(1, 2, 0), board);
    expect(res0?.valid).toBe(true);
    expect(res0?.cells).toEqual([
      { row: 2, col: 2, value: 1 },
      { row: 2, col: 3, value: 2 },
    ]);

    const res2 = resolvePointerTarget(rect, 180, 150, dbl(1, 2, 2), board);
    expect(res2?.valid).toBe(true);
    expect(res2?.cells).toEqual([
      { row: 2, col: 3, value: 1 },
      { row: 2, col: 2, value: 2 },
    ]);
  });

  it('magnetically snaps a double piece to an adjacent valid empty slot when grazing an occupied cell', () => {
    const board = createEmptyBoard();
    // Occupy (2, 2)
    board[2][2] = { id: 1, value: 3 };
    // User holds horizontal double [1,2] slightly right of (2,2)-(2,3) boundary (x = 195, colFloat = 3.25)
    // Exact center would try (2,2)-(2,3) which is blocked, so it must snap right to (2,3)-(2,4)!
    const res = resolvePointerTarget(rect, 195, 150, dbl(1, 2, 0), board);
    expect(res?.valid).toBe(true);
    expect(res?.cells).toEqual([
      { row: 2, col: 3, value: 1 },
      { row: 2, col: 4, value: 2 },
    ]);
  });

  it('returns valid:false when completely surrounded by occupied tiles', () => {
    const board = createEmptyBoard();
    let id = 1;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        board[r][c] = { id: id++, value: 1 };
      }
    }
    const res = resolvePointerTarget(rect, 180, 180, dbl(1, 2, 0), board);
    expect(res).not.toBeNull();
    expect(res?.valid).toBe(false);
  });

  it('never wraps or jumps to the opposite side when targeting grid corners', () => {
    const board = createEmptyBoard();
    // Top-left corner (0,0) with single and double pieces
    const tlSingle = resolvePointerTarget(rect, 2, 2, single(1), board);
    expect(tlSingle?.valid).toBe(true);
    expect(tlSingle?.anchor).toEqual({ row: 0, col: 0 });

    // Top-right corner (0,5) with horizontal double (ori 0 & 2)
    const tr0 = resolvePointerTarget(rect, 358, 2, dbl(1, 2, 0), board);
    expect(tr0?.valid).toBe(true);
    expect(tr0?.cells).toEqual([
      { row: 0, col: 4, value: 1 },
      { row: 0, col: 5, value: 2 },
    ]);

    const tr2 = resolvePointerTarget(rect, 358, 2, dbl(1, 2, 2), board);
    expect(tr2?.valid).toBe(true);
    expect(tr2?.cells).toEqual([
      { row: 0, col: 5, value: 1 },
      { row: 0, col: 4, value: 2 },
    ]);

    // Bottom-right corner (5,5) slightly outside the edge within OUTER_MARGIN_PX
    const br = resolvePointerTarget(rect, 370, 370, single(3), board);
    expect(br?.valid).toBe(true);
    expect(br?.anchor).toEqual({ row: 5, col: 5 });

    // Far outside top-left corner returns null instead of wrapping
    expect(resolvePointerTarget(rect, -40, -40, single(1), board)).toBeNull();
  });
});
