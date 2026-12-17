import {
  GRID_SIZE,
  STAR_VALUE,
  applyBlackHole,
  canPlaceAt,
  countAdjacentEmptyPairs,
  placeTile,
  swapHoldPiece,
  type Board,
  type GameState,
} from '../../shared/engine.mjs';

export type CpuDifficulty = 'easy' | 'medium' | 'hard';

export type CpuAction =
  | { type: 'place'; row: number; col: number; orientation: number; score: number }
  | { type: 'hold' }
  | { type: 'black_hole'; row: number; col: number }
  | { type: 'none' };

export const CPU_THINK_MS: Record<CpuDifficulty, number> = {
  easy: 2300,
  medium: 1450,
  hard: 920,
};

export const CPU_DIFFICULTY_LABEL: Record<CpuDifficulty, string> = {
  easy: 'CPU Fácil',
  medium: 'CPU Médio',
  hard: 'CPU Difícil',
};

function evaluateBoardStructure(board: Board): number {
  let emptyCount = 0;
  let sameAdj = 0;
  let starAdj = 0;

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = board[r][c];
      if (!cell) {
        emptyCount += 1;
        continue;
      }
      if (c + 1 < GRID_SIZE && board[r][c + 1]) {
        const right = board[r][c + 1]!;
        if (right.value === cell.value) {
          sameAdj += cell.value === STAR_VALUE ? 10 : cell.value * 1.6;
        }
        if (cell.value === STAR_VALUE || right.value === STAR_VALUE) {
          starAdj += 1;
        }
      }
      if (r + 1 < GRID_SIZE && board[r + 1][c]) {
        const down = board[r + 1][c]!;
        if (down.value === cell.value) {
          sameAdj += cell.value === STAR_VALUE ? 10 : cell.value * 1.6;
        }
        if (cell.value === STAR_VALUE || down.value === STAR_VALUE) {
          starAdj += 1;
        }
      }
    }
  }

  const adjPairs = countAdjacentEmptyPairs(board);
  return emptyCount * 9 + adjPairs * 15 + sameAdj * 3.2 - starAdj * 0.5;
}

function listCandidatePlacements(state: GameState): Array<{
  row: number;
  col: number;
  orientation: number;
  score: number;
  gameOver: boolean;
}> {
  const candidates: Array<{
    row: number;
    col: number;
    orientation: number;
    score: number;
    gameOver: boolean;
  }> = [];

  const isDouble = state.currentPiece.kind === 'double';
  const orientations =
    !isDouble || state.hardMode ? [state.currentPiece.orientation] : [0, 1, 2, 3];
  const seenPlacements = new Set<string>();

  for (const ori of orientations) {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!canPlaceAt(state.board, state.currentPiece, r, c, ori)) continue;
        const res = placeTile(state, r, c, () => 0.5, ori);
        if (!res.placed) continue;

        const key = res.placedCells
          .map((p) => `${p.row},${p.col},${p.value}`)
          .sort()
          .join('|');
        if (seenPlacements.has(key)) continue;
        seenPlacements.add(key);

        let heuristic = evaluateBoardStructure(res.state.board);
        heuristic += res.pointsGained * 5;
        heuristic += res.explosions.length * 1400;
        heuristic += res.starsCreated * 520;
        heuristic += res.constellations.length * 180;
        heuristic += Math.max(0, res.chainCount - 1) * 140;
        if (res.nebulaEarned) heuristic += 260;
        if (res.state.gameOver) heuristic -= 12000;

        candidates.push({
          row: r,
          col: c,
          orientation: ori,
          score: heuristic,
          gameOver: res.state.gameOver,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Pick the next CPU action for `state` using a fast 1-ply lookahead heuristic.
 */
export function chooseCpuAction(
  state: GameState,
  difficulty: CpuDifficulty = 'medium',
  rng: () => number = Math.random,
): CpuAction {
  if (state.gameOver) return { type: 'none' };

  const candidates = listCandidatePlacements(state);
  const currentPairs = countAdjacentEmptyPairs(state.board);
  const charges = state.blackHoleCharges ?? 0;

  // Use Black Hole when trapped (no valid placement) or in danger on Medium/Hard
  const shouldConsiderBlackHole =
    charges > 0 &&
    (candidates.length === 0 ||
      (difficulty !== 'easy' && currentPairs <= 2 && (candidates[0]?.score ?? -Infinity) < 120));

  if (shouldConsiderBlackHole) {
    let bestTarget: { row: number; col: number; gain: number } | null = null;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!state.board[r][c]) continue;
        if (state.board[r][c]!.value === STAR_VALUE && candidates.length > 0) continue;
        const bh = applyBlackHole(state, r, c);
        if (!bh.used) continue;
        const gain =
          countAdjacentEmptyPairs(bh.state.board) * 20 -
          (bh.state.gameOver ? 10000 : 0) -
          (state.board[r][c]!.value * 2);
        if (!bestTarget || gain > bestTarget.gain) {
          bestTarget = { row: r, col: c, gain };
        }
      }
    }
    if (bestTarget) {
      return { type: 'black_hole', row: bestTarget.row, col: bestTarget.col };
    }
  }

  // Use Orbit (Hold) if no valid placement exists, or on Hard if Orbit clearly improves the move
  if (!state.holdUsedThisTurn && (candidates.length === 0 || difficulty === 'hard')) {
    const held = swapHoldPiece(state, () => 0.5);
    if (held.swapped) {
      const heldCandidates = listCandidatePlacements(held.state);
      const bestNow = candidates[0]?.score ?? -Infinity;
      const bestHeld = heldCandidates[0]?.score ?? -Infinity;
      if (candidates.length === 0 && heldCandidates.length > 0) {
        return { type: 'hold' };
      }
      if (difficulty === 'hard' && bestHeld > bestNow + 180) {
        return { type: 'hold' };
      }
    }
  }

  if (candidates.length === 0) return { type: 'none' };

  if (difficulty === 'hard') {
    const top = candidates[0];
    return { type: 'place', row: top.row, col: top.col, orientation: top.orientation, score: top.score };
  }

  if (difficulty === 'medium') {
    const poolSize = Math.min(2, candidates.length);
    const pick = rng() < 0.78 ? candidates[0] : candidates[Math.floor(rng() * poolSize)];
    return { type: 'place', row: pick.row, col: pick.col, orientation: pick.orientation, score: pick.score };
  }

  // Easy: pick among top 5 moves so the player has a relaxed, winnable match
  const poolSize = Math.min(5, candidates.length);
  const pick = candidates[Math.floor(rng() * poolSize)];
  return { type: 'place', row: pick.row, col: pick.col, orientation: pick.orientation, score: pick.score };
}
