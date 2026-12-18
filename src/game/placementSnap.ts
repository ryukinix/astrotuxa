import {
  GRID_SIZE,
  canPlaceAt,
  resolvePlacementCells,
  type BlockedCoord,
  type Board,
  type CellCoord,
  type CursorPiece,
} from '../../shared/engine.mjs';

export interface SnapResult {
  anchor: { row: number; col: number };
  cells: CellCoord[];
  valid: boolean;
}

const OUTER_MARGIN_PX = 20;

/**
 * Convert a viewport pointer coordinate `(clientX, clientY)` over `.board-grid` into
 * the best matching placement anchor for `piece` (single or double, any orientation).
 *
 * - Uses continuous bounding-box math (eliminating dead zones on CSS grid gaps).
 * - Aligns double pieces by their visual center rather than top-left corner.
 * - Magnetically snaps to an adjacent valid empty slot if the exact cell is blocked
 *   within a short radius (~0.95 cell), so drops feel forgiving and consistent.
 * - Returns `null` only when the pointer is clearly outside the board.
 */
export function resolvePointerTarget(
  gridRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  clientX: number,
  clientY: number,
  piece: CursorPiece,
  board: Board,
  blockedCells: BlockedCoord[] = [],
): SnapResult | null {
  if (gridRect.width <= 0 || gridRect.height <= 0) return null;

  if (
    clientX < gridRect.left - OUTER_MARGIN_PX ||
    clientX > gridRect.left + gridRect.width + OUTER_MARGIN_PX ||
    clientY < gridRect.top - OUTER_MARGIN_PX ||
    clientY > gridRect.top + gridRect.height + OUTER_MARGIN_PX
  ) {
    return null;
  }

  const relX = Math.min(0.9999, Math.max(0, (clientX - gridRect.left) / gridRect.width));
  const relY = Math.min(0.9999, Math.max(0, (clientY - gridRect.top) / gridRect.height));
  const colFloat = relX * GRID_SIZE; // 0..6
  const rowFloat = relY * GRID_SIZE; // 0..6

  const exactAnchor = computeCenterAnchor(rowFloat, colFloat, piece);

  if (canPlaceAt(board, piece, exactAnchor.row, exactAnchor.col, undefined, blockedCells)) {
    const cells = resolvePlacementCells(piece, exactAnchor.row, exactAnchor.col)!;
    return { anchor: exactAnchor, cells, valid: true };
  }

  // Magnetic snap: check nearby 1-cell offsets and pick the closest valid placement
  // whose visual center is closest to (rowFloat, colFloat).
  const offsets: [number, number][] = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];

  let bestValid: { anchor: { row: number; col: number }; cells: CellCoord[]; dist: number } | null =
    null;

  for (const [dr, dc] of offsets) {
    const nr = exactAnchor.row + dr;
    const nc = exactAnchor.col + dc;
    if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
    if (!canPlaceAt(board, piece, nr, nc, undefined, blockedCells)) continue;

    const cells = resolvePlacementCells(piece, nr, nc)!;
    const centerRow = cells.reduce((s, c) => s + c.row + 0.5, 0) / cells.length;
    const centerCol = cells.reduce((s, c) => s + c.col + 0.5, 0) / cells.length;
    const dist = Math.hypot(centerRow - rowFloat, centerCol - colFloat);

    if (dist <= 1.15 && (!bestValid || dist < bestValid.dist)) {
      bestValid = { anchor: { row: nr, col: nc }, cells, dist };
    }
  }

  if (bestValid) {
    return { anchor: bestValid.anchor, cells: bestValid.cells, valid: true };
  }

  // No nearby valid placement: still return the exact cells as invalid for clear visual feedback.
  const exactCells = resolvePlacementCells(piece, exactAnchor.row, exactAnchor.col);
  if (!exactCells) return null;
  return { anchor: exactAnchor, cells: exactCells, valid: false };
}

function computeCenterAnchor(
  rowFloat: number,
  colFloat: number,
  piece: CursorPiece,
): { row: number; col: number } {
  if (piece.kind === 'single') {
    return {
      row: Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(rowFloat))),
      col: Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(colFloat))),
    };
  }

  const ori = ((piece.orientation % 4) + 4) % 4;
  const isHorizontal = ori === 0 || ori === 2;

  if (isHorizontal) {
    const row = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(rowFloat)));
    const leftCol = Math.min(GRID_SIZE - 2, Math.max(0, Math.round(colFloat - 1)));
    const anchorCol = ori === 2 ? leftCol + 1 : leftCol;
    return { row, col: anchorCol };
  }

  // Vertical (ori 1 = down, ori 3 = up)
  const col = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(colFloat)));
  const topRow = Math.min(GRID_SIZE - 2, Math.max(0, Math.round(rowFloat - 1)));
  const anchorRow = ori === 3 ? topRow + 1 : topRow;
  return { row: anchorRow, col };
}
