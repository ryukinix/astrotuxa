/**
 * Pure 6x6 AstroTuxa placement + align-3+ game engine with single and rotatable double pieces.
 *
 * Rules:
 * - 6x6 grid.
 * - Each turn, the cursor holds either a single tile or a double (domino) tile pair.
 * - Double pieces can be rotated 90 deg clockwise (orientations 0..3: right, down, left, up).
 * - The player selects a position on the 6x6 grid to fix the piece(s).
 * - Whenever 3 or more identical tiles (1..6) are aligned horizontally and/or vertically
 *   passing through the pivot (the placed cell), they merge into the pivot upgrading by +1 (6 -> Star 7).
 * - Merges chain-react on the same pivot if the upgraded tile forms a new 3+ alignment.
 * - Adjacent Stars (7 + 7) collide into the pivot and trigger a 3x3 Supernova destroying all
 *   surrounding tiles, awarding (sum of destroyed tiles) * 7 points.
 * - Game ends when the current cursor piece cannot be placed anywhere on the board (in any rotation).
 */

export const GRID_SIZE = 6;
export const MAX_NUMBER_TILE = 6;
export const STAR_VALUE = 7;
export const NEBULA_VALUE = 8;
export const SUPERNOVA_MULTIPLIER = 7;
export const MIN_ALIGN_COUNT = 3;
export const MAX_BLACK_HOLE_CHARGES = 2;
export const NEBULA_COMBO_THRESHOLD = 3;

/**
 * Return the Constellation score multiplier for an aligned group of `count` tiles.
 * - 3 tiles: x1
 * - 4 tiles (line, L, or T): x1.5
 * - 5+ tiles (extended T, cross, or long line): x2
 */
export function getConstellationMultiplier(count) {
  if (count >= 5) return 2;
  if (count === 4) return 1.5;
  return 1;
}

/**
 * Create a single Nebula Wildcard piece (✦), awarded when achieving Combo x3+.
 */
export function createNebulaPiece() {
  return {
    kind: 'single',
    values: [NEBULA_VALUE],
    orientation: 0,
  };
}

const ORIENTATION_OFFSETS = [
  [0, 1],  // 0: right  ([a][b])
  [1, 0],  // 1: down   ([a] / [b])
  [0, -1], // 2: left   ([b][a])
  [-1, 0], // 3: up     ([b] / [a])
];

/**
 * Create an empty 6x6 board filled with nulls.
 */
export function createEmptyBoard() {
  return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
}

/**
 * Deep-clone a 6x6 board.
 */
export function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

/**
 * List all empty [row, col] coordinates on the board.
 */
export function getEmptyCells(board) {
  const cells = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (!board[r][c]) cells.push([r, c]);
    }
  }
  return cells;
}

export const MAX_SPAWN_TILE = 6;

const BASE_SPAWN_WEIGHTS = [
  0,    // index 0 unused
  2.0,  // 1
  1.2,  // 2
  0.5,  // 3
  0.18, // 4
  0.06, // 5
  0.02, // 6
];

// Diminishing-return scale (applied to sqrt(count)) and soft bonus cap per tier
// so board-proportional spawning helps clear tiles without causing late-game snowballing.
const TIER_BOOST_SCALE = [0, 2.4, 2.2, 2.0, 1.8, 1.3, 0.9];
const TIER_MAX_BONUS = [0, 6.5, 6.0, 5.2, 4.4, 2.8, 1.8];

/**
 * Compute spawn weights for values 1..6 proportional to the current tiles on `board`,
 * using diminishing returns (`sqrt(count)`) and per-tier soft caps (anti-snowball).
 * On an empty board (or when `board` is omitted), falls back to `BASE_SPAWN_WEIGHTS`.
 * Returns an array indexed by tile value 1..6 (`weights[0]` is 0).
 */
export function getSpawnWeights(board = null) {
  const weights = BASE_SPAWN_WEIGHTS.slice();
  if (!board) return weights;

  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (let r = 0; r < GRID_SIZE; r++) {
    const row = board[r];
    if (!row) continue;
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = row[c];
      if (!cell) continue;
      if (cell.value >= 1 && cell.value <= MAX_SPAWN_TILE) {
        counts[cell.value] += 1;
      }
    }
  }

  for (let v = 1; v <= MAX_SPAWN_TILE; v++) {
    if (counts[v] > 0) {
      const bonus = Math.min(TIER_MAX_BONUS[v], TIER_BOOST_SCALE[v] * Math.sqrt(counts[v]));
      weights[v] += bonus;
    }
  }
  return weights;
}

/**
 * Pick a random tile value (1..5) weighted proportionally to the current board tiles.
 */
export function pickRandomValue(rng = Math.random, board = null) {
  const weights = getSpawnWeights(board);
  let total = 0;
  for (let v = 1; v <= MAX_SPAWN_TILE; v++) {
    total += weights[v];
  }
  let target = rng() * total;
  for (let v = 1; v <= MAX_SPAWN_TILE; v++) {
    target -= weights[v];
    if (target < 0) return v;
  }
  return MAX_SPAWN_TILE;
}

/**
 * Pick a random cursor piece: either single (45%) or double (55%).
 * In Hard Mode, double pieces spawn with a random fixed orientation (0..3) since rotation is locked.
 */
export function pickRandomPiece(rng = Math.random, board = null, hardMode = false) {
  const isDouble = rng() < 0.55;
  if (!isDouble) {
    return {
      kind: 'single',
      values: [pickRandomValue(rng, board)],
      orientation: 0,
    };
  }
  return {
    kind: 'double',
    values: [pickRandomValue(rng, board), pickRandomValue(rng, board)],
    orientation: hardMode ? Math.floor(rng() * 4) % 4 : 0,
  };
}

/**
 * Rotate a cursor piece 90 degrees (delta = 1 clockwise, -1 counter-clockwise; no-op for singles).
 */
export function rotatePiece(piece, delta = 1) {
  if (!piece || piece.kind !== 'double') return piece;
  return {
    ...piece,
    orientation: (((piece.orientation + delta) % 4) + 4) % 4,
  };
}

/**
 * Resolve the board cells occupied when placing `piece` anchored at `(row, col)`.
 * Applies smart edge clamping for double pieces so tapping/hovering an edge cell
 * automatically shifts 1 cell inward if needed.
 */
export function resolvePlacementCells(piece, row, col, orientationOverride) {
  if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;

  if (piece.kind === 'single') {
    return [{ row, col, value: piece.values[0] }];
  }

  const ori = (((orientationOverride ?? piece.orientation) % 4) + 4) % 4;
  const [dr, dc] = ORIENTATION_OFFSETS[ori];
  let r1 = row;
  let c1 = col;
  let r2 = r1 + dr;
  let c2 = c1 + dc;

  if (r2 < 0) {
    r1 -= r2;
    r2 = 0;
  } else if (r2 >= GRID_SIZE) {
    r1 -= r2 - (GRID_SIZE - 1);
    r2 = GRID_SIZE - 1;
  }
  if (c2 < 0) {
    c1 -= c2;
    c2 = 0;
  } else if (c2 >= GRID_SIZE) {
    c1 -= c2 - (GRID_SIZE - 1);
    c2 = GRID_SIZE - 1;
  }

  if (r1 < 0 || r1 >= GRID_SIZE || c1 < 0 || c1 >= GRID_SIZE) return null;

  return [
    { row: r1, col: c1, value: piece.values[0] },
    { row: r2, col: c2, value: piece.values[1] },
  ];
}

/**
 * Return true if `piece` can be placed at `(row, col)` (with optional orientation) on `board`.
 */
export function canPlaceAt(board, piece, row, col, orientationOverride) {
  const cells = resolvePlacementCells(piece, row, col, orientationOverride);
  if (!cells) return false;
  return cells.every((c) => board[c.row][c.col] === null);
}

/**
 * Count how many distinct adjacent empty pairs (horizontal + vertical) exist on `board`.
 * Used both for double-piece placement checks and the board Danger State indicator.
 */
export function countAdjacentEmptyPairs(board) {
  let pairs = 0;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null) continue;
      if (c + 1 < GRID_SIZE && board[r][c + 1] === null) pairs += 1;
      if (r + 1 < GRID_SIZE && board[r + 1][c] === null) pairs += 1;
    }
  }
  return pairs;
}

/**
 * Return true if `piece` has at least one valid placement anywhere on `board`.
 * When `hardMode` is true, double pieces cannot be rotated so only pairs matching
 * the piece's fixed axis (horizontal vs vertical) are valid.
 */
export function canPlacePieceAnywhere(board, piece, hardMode = false) {
  if (piece.kind === 'single') {
    return getEmptyCells(board).length > 0;
  }
  if (!hardMode) {
    return countAdjacentEmptyPairs(board) > 0;
  }
  const ori = ((piece.orientation % 4) + 4) % 4;
  const isVertical = ori === 1 || ori === 3;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null) continue;
      if (isVertical) {
        if (r + 1 < GRID_SIZE && board[r + 1][c] === null) return true;
      } else {
        if (c + 1 < GRID_SIZE && board[r][c + 1] === null) return true;
      }
    }
  }
  return false;
}

/**
 * Create a fresh initial game state with an empty 6x6 board and current/next cursor pieces.
 */
export function createInitialState(rng = Math.random, options = {}) {
  const hardMode = Boolean(options?.hardMode);
  const board = createEmptyBoard();
  return {
    board,
    currentPiece: pickRandomPiece(rng, board, hardMode),
    nextPiece: pickRandomPiece(rng, board, hardMode),
    heldPiece: null,
    holdUsedThisTurn: false,
    blackHoleCharges: 0,
    hardMode,
    score: 0,
    moves: 0,
    supernovas: 0,
    gameOver: false,
    nextTileId: 1,
  };
}

/**
 * Return true if the player has at least one legal move (placement, Orbit swap, or Black Hole).
 */
export function hasAnyLegalAction(state) {
  const hardMode = Boolean(state.hardMode);
  if (canPlacePieceAnywhere(state.board, state.currentPiece, hardMode)) return true;
  if ((state.blackHoleCharges ?? 0) > 0) {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (state.board[r][c] !== null) return true;
      }
    }
  }
  if (!state.holdUsedThisTurn) {
    const candidate = state.heldPiece ?? state.nextPiece;
    if (candidate && canPlacePieceAnywhere(state.board, candidate, hardMode)) return true;
  }
  return false;
}

/**
 * Return true when no valid placement exists for `piece` (or board is completely full).
 */
export function isGameOver(board, piece) {
  if (piece) {
    return !canPlacePieceAnywhere(board, piece);
  }
  return getEmptyCells(board).length === 0;
}

/**
 * Collect the continuous horizontal and vertical runs of `value` passing through `(jr, jc)`.
 */
function getCrossAt(board, jr, jc, value) {
  const matched = new Map();
  matched.set(`${jr},${jc}`, { row: jr, col: jc });

  for (let c = jc - 1; c >= 0 && board[jr][c]?.value === value; c--) {
    matched.set(`${jr},${c}`, { row: jr, col: c });
  }
  for (let c = jc + 1; c < GRID_SIZE && board[jr][c]?.value === value; c++) {
    matched.set(`${jr},${c}`, { row: jr, col: c });
  }
  for (let r = jr - 1; r >= 0 && board[r][jc]?.value === value; r--) {
    matched.set(`${r},${jc}`, { row: r, col: jc });
  }
  for (let r = jr + 1; r < GRID_SIZE && board[r][jc]?.value === value; r++) {
    matched.set(`${r},${jc}`, { row: r, col: jc });
  }

  return Array.from(matched.values());
}

/**
 * Find the largest continuous straight-line, L-shape, T-shape, or cross (+) grouping
 * of equal `value` tiles containing the pivot `(row, col)`.
 * Every tile in the returned grouping lies on an unbroken horizontal or vertical run
 * intersecting at a single junction cell (either the pivot itself or on the pivot's
 * horizontal/vertical run). Returns [] if fewer than MIN_ALIGN_COUNT (3) tiles match.
 */
export function findAlignedLineCells(board, row, col, value) {
  if (board[row]?.[col]?.value !== value) return [];

  // Start with the cross centered directly on the pivot (preferred on ties).
  const pivotCross = getCrossAt(board, row, col, value);
  let best = pivotCross;

  // Also check junctions along the pivot's continuous horizontal & vertical runs
  // so L-shapes and T-shapes work regardless of which tip/corner was placed last.
  for (const candidate of pivotCross) {
    if (candidate.row === row && candidate.col === col) continue;
    const cross = getCrossAt(board, candidate.row, candidate.col, value);
    if (cross.length > best.length) {
      best = cross;
    }
  }

  return best.length >= MIN_ALIGN_COUNT ? best : [];
}

/**
 * Find orthogonally adjacent Star tiles around (row, col).
 */
function findAdjacentStars(board, row, col) {
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const stars = [];
  for (const [dr, dc] of dirs) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
      if (board[nr][nc]?.value === STAR_VALUE) {
        stars.push({ row: nr, col: nc, tile: board[nr][nc] });
      }
    }
  }
  return stars;
}

/**
 * Resolve the best concrete tile value (1..7) for a Nebula Wildcard (✦) placed at `(row, col)`.
 * Prefers triggering a Star Supernova first, otherwise picks the highest-scoring 3+ alignment,
 * or falls back to MAX_NUMBER_TILE (6) if no immediate merge exists.
 */
function resolveNebulaValue(board, row, col) {
  const original = board[row][col];
  if (findAdjacentStars(board, row, col).length > 0) {
    return STAR_VALUE;
  }

  let bestValue = MAX_NUMBER_TILE;
  let bestScore = -1;

  for (let v = MAX_NUMBER_TILE; v >= 1; v--) {
    board[row][col] = { id: original.id, value: v };
    const aligned = findAlignedLineCells(board, row, col, v);
    if (aligned.length >= MIN_ALIGN_COUNT) {
      const score = Math.round(aligned.length * v * getConstellationMultiplier(aligned.length));
      if (score > bestScore) {
        bestScore = score;
        bestValue = v;
      }
    }
  }

  board[row][col] = original;
  return bestValue;
}

/**
 * Place the current cursor piece (single or double) at `(row, col)` with optional `orientation`,
 * resolving aligned 3+ merges (pivoting on the placed cell(s), including chain reactions),
 * Constellation bonuses (4+ tiles), Nebula Wildcards (✦), and Star + Star 3x3 Supernova blasts.
 */
export function placeTile(state, row, col, rng = Math.random, orientationOverride) {
  const hardMode = Boolean(state.hardMode);
  const effectiveOrientation = hardMode ? state.currentPiece.orientation : orientationOverride;
  const targetCells = resolvePlacementCells(
    state.currentPiece,
    row,
    col,
    effectiveOrientation,
  );

  if (
    state.gameOver ||
    !targetCells ||
    targetCells.some((c) => state.board[c.row][c.col] !== null)
  ) {
    return {
      state,
      placed: false,
      placedCells: [],
      pointsGained: 0,
      mergePoints: 0,
      explosionPoints: 0,
      mergedCells: [],
      mergingTiles: [],
      explosions: [],
      constellations: [],
      starsCreated: 0,
      chainCount: 0,
      nebulaEarned: false,
      nebulaResolvedValue: null,
      hardModeDoubleBonus: false,
    };
  }

  const nextBoard = cloneBoard(state.board);
  let nextTileId = state.nextTileId;
  const placedCells = [];
  let nebulaResolvedValue = null;

  for (const tc of targetCells) {
    const id = nextTileId++;
    nextBoard[tc.row][tc.col] = { id, value: tc.value };
    placedCells.push({ row: tc.row, col: tc.col, value: tc.value, id });
  }

  for (const pc of placedCells) {
    if (pc.value === NEBULA_VALUE) {
      const resolved = resolveNebulaValue(nextBoard, pc.row, pc.col);
      nextBoard[pc.row][pc.col] = { id: pc.id, value: resolved };
      pc.value = resolved;
      nebulaResolvedValue = resolved;
    }
  }

  let mergePoints = 0;
  let explosionPoints = 0;
  let starsCreated = 0;
  let wave = 0;
  const mergedPivotMap = new Map();
  const mergingTiles = [];
  const explosions = [];
  const constellations = [];

  // Resolve merges in synchronous waves across all placed pivots so that when a double piece
  // with different values triggers two independent merges, both are resolved and scored
  // independently before any subsequent chain reactions or supernovas run.
  while (true) {
    // 1. Collect all independent 3+ merges for this wave from the current board state.
    const waveMerges = [];
    const claimedKeys = new Set();

    for (const pivot of placedCells) {
      const pr = pivot.row;
      const pc = pivot.col;
      const pivotKey = `${pr},${pc}`;
      if (claimedKeys.has(pivotKey)) continue;

      const pivotTile = nextBoard[pr][pc];
      if (!pivotTile || pivotTile.value === STAR_VALUE) continue;

      const aligned = findAlignedLineCells(nextBoard, pr, pc, pivotTile.value);
      if (aligned.length < MIN_ALIGN_COUNT) continue;

      // Ensure disjoint claims if both halves of a same-value double piece touch the same group.
      if (aligned.some((p) => claimedKeys.has(`${p.row},${p.col}`))) continue;

      for (const p of aligned) {
        claimedKeys.add(`${p.row},${p.col}`);
      }
      waveMerges.push({ pivot, value: pivotTile.value, aligned });
    }

    if (waveMerges.length > 0) {
      for (const m of waveMerges) {
        const pr = m.pivot.row;
        const pc = m.pivot.col;
        const newValue = m.value === MAX_NUMBER_TILE ? STAR_VALUE : m.value + 1;
        if (newValue === STAR_VALUE) {
          starsCreated += 1;
        }

        const basePts = m.aligned.length * m.value;
        const mult = getConstellationMultiplier(m.aligned.length);
        const awardedPts = Math.round(basePts * mult);
        mergePoints += awardedPts;

        if (mult > 1) {
          constellations.push({
            pivot: { row: pr, col: pc },
            cells: m.aligned.map((pos) => ({ row: pos.row, col: pos.col })),
            multiplier: mult,
            value: m.value,
            bonusPoints: awardedPts - basePts,
          });
        }

        for (const pos of m.aligned) {
          const tile = nextBoard[pos.row][pos.col];
          if (!tile) continue;
          mergingTiles.push({
            id: tile.id,
            value: tile.value,
            fromRow: pos.row,
            fromCol: pos.col,
            toRow: pr,
            toCol: pc,
            resultValue: newValue,
            isSupernova: false,
            step: wave,
          });
          if (pos.row !== pr || pos.col !== pc) {
            nextBoard[pos.row][pos.col] = null;
          }
        }

        nextBoard[pr][pc] = { id: nextTileId++, value: newValue };
        mergedPivotMap.set(`${pr},${pc}`, {
          row: pr,
          col: pc,
          value: newValue,
          sourceValue: m.pivot.value,
        });
      }

      wave += 1;
      continue;
    }

    // 2. If no normal merges remain in this wave, check for Star + Star 3x3 Supernova blasts.
    let detonated = false;
    for (const pivot of placedCells) {
      const pr = pivot.row;
      const pc = pivot.col;
      const pivotTile = nextBoard[pr][pc];
      if (!pivotTile || pivotTile.value !== STAR_VALUE) continue;

      const adjStars = findAdjacentStars(nextBoard, pr, pc);
      if (adjStars.length === 0) continue;

      detonated = true;
      for (const s of adjStars) {
        mergingTiles.push({
          id: s.tile.id,
          value: STAR_VALUE,
          fromRow: s.row,
          fromCol: s.col,
          toRow: pr,
          toCol: pc,
          resultValue: STAR_VALUE,
          isSupernova: true,
          step: wave,
        });
      }
      mergingTiles.push({
        id: pivotTile.id,
        value: STAR_VALUE,
        fromRow: pr,
        fromCol: pc,
        toRow: pr,
        toCol: pc,
        resultValue: STAR_VALUE,
        isSupernova: true,
        step: wave,
      });

      const adjStarKeys = new Set(adjStars.map((s) => `${s.row},${s.col}`));
      const affected = [];
      const destroyedTiles = [];
      let localSum = 0;

      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = pr + dr;
          const nc = pc + dc;
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;

          const cell = nextBoard[nr][nc];
          if (cell) {
            localSum += cell.value;
            affected.push({ row: nr, col: nc, value: cell.value });
            const isCollidingStar = (nr === pr && nc === pc) || adjStarKeys.has(`${nr},${nc}`);
            if (!isCollidingStar) {
              destroyedTiles.push({
                id: cell.id,
                value: cell.value,
                row: nr,
                col: nc,
                dx: dc,
                dy: dr,
              });
            }
          } else {
            affected.push({ row: nr, col: nc, value: 0 });
          }
          nextBoard[nr][nc] = null;
        }
      }

      const pts = localSum * SUPERNOVA_MULTIPLIER;
      explosionPoints += pts;
      explosions.push({
        row: pr,
        col: pc,
        sum: localSum,
        points: pts,
        cells: affected,
        destroyedTiles,
      });
    }

    if (!detonated) break;
    wave += 1;
  }

  const survivingMergedCells = Array.from(mergedPivotMap.values()).filter(
    (m) => nextBoard[m.row][m.col] !== null,
  );
  const totalChains = wave;

  const nextCurrentPiece = state.nextPiece;
  const nebulaEarned =
    totalChains >= NEBULA_COMBO_THRESHOLD &&
    nextCurrentPiece.values[0] !== NEBULA_VALUE;
  const nextUpcomingPiece = nebulaEarned
    ? createNebulaPiece()
    : pickRandomPiece(rng, nextBoard, hardMode);

  // Hard Mode: double-piece placements cannot be rotated, so ALL points they score are doubled (x2).
  const isHardDouble = hardMode && state.currentPiece.kind === 'double';
  if (isHardDouble) {
    mergePoints *= 2;
    explosionPoints *= 2;
    for (const exp of explosions) {
      exp.points *= 2;
    }
  }
  const pointsGained = mergePoints + explosionPoints;
  const hardModeDoubleBonus = isHardDouble && pointsGained > 0;

  const nextBlackHoleCharges = Math.min(
    MAX_BLACK_HOLE_CHARGES,
    (state.blackHoleCharges ?? 0) + explosions.length,
  );
  const heldPiece = state.heldPiece ?? null;

  const draftState = {
    board: nextBoard,
    currentPiece: nextCurrentPiece,
    nextPiece: nextUpcomingPiece,
    heldPiece,
    holdUsedThisTurn: false,
    blackHoleCharges: nextBlackHoleCharges,
    hardMode,
    score: state.score + pointsGained,
    moves: state.moves + 1,
    supernovas: state.supernovas + explosions.length,
    gameOver: false,
    nextTileId,
  };
  draftState.gameOver = !hasAnyLegalAction(draftState);

  return {
    state: draftState,
    placed: true,
    placedCells,
    pointsGained,
    mergePoints,
    explosionPoints,
    mergedCells: survivingMergedCells,
    mergingTiles,
    explosions,
    constellations,
    starsCreated,
    chainCount: totalChains,
    nebulaEarned,
    nebulaResolvedValue,
    hardModeDoubleBonus,
  };
}

/**
 * Orbit (Hold): store currentPiece and swap in heldPiece (or nextPiece if Orbit is empty).
 * Usable once per turn without consuming the turn.
 */
export function swapHoldPiece(state, rng = Math.random) {
  if (state.gameOver || state.holdUsedThisTurn) {
    return { swapped: false, state };
  }

  const hardMode = Boolean(state.hardMode);
  const storedPiece = hardMode
    ? { ...state.currentPiece }
    : { ...state.currentPiece, orientation: 0 };
  let nextCurrentPiece;
  let nextUpcomingPiece;

  if (state.heldPiece) {
    nextCurrentPiece = hardMode
      ? { ...state.heldPiece }
      : { ...state.heldPiece, orientation: 0 };
    nextUpcomingPiece = state.nextPiece;
  } else {
    nextCurrentPiece = state.nextPiece;
    nextUpcomingPiece = pickRandomPiece(rng, state.board, hardMode);
  }

  const nextState = {
    ...state,
    currentPiece: nextCurrentPiece,
    nextPiece: nextUpcomingPiece,
    heldPiece: storedPiece,
    holdUsedThisTurn: true,
    blackHoleCharges: state.blackHoleCharges ?? 0,
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return { swapped: true, state: nextState };
}

/**
 * Black Hole: consume 1 charge (earned from Supernovas, max 2) to vaporize any single tile on the board.
 */
export function applyBlackHole(state, row, col) {
  const charges = state.blackHoleCharges ?? 0;
  if (
    state.gameOver ||
    charges <= 0 ||
    row < 0 ||
    row >= GRID_SIZE ||
    col < 0 ||
    col >= GRID_SIZE
  ) {
    return { used: false, destroyedTile: null, state };
  }
  const target = state.board[row][col];
  if (!target) {
    return { used: false, destroyedTile: null, state };
  }

  const nextBoard = cloneBoard(state.board);
  nextBoard[row][col] = null;

  const nextState = {
    ...state,
    board: nextBoard,
    blackHoleCharges: charges - 1,
    heldPiece: state.heldPiece ?? null,
    holdUsedThisTurn: Boolean(state.holdUsedThisTurn),
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return {
    used: true,
    destroyedTile: { id: target.id, value: target.value, row, col },
    state: nextState,
  };
}

/**
 * Deterministic 32-bit Mulberry32 PRNG for shared Competitive seeds and Daily Challenges.
 */
export function createSeededRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Competitive Supernova disruption: drop a single level-1 cosmic debris tile into a random empty cell.
 */
export function injectDebrisTile(state, rng = Math.random) {
  if (state.gameOver) return { injected: false, cell: null, state };
  const empty = getEmptyCells(state.board);
  if (empty.length === 0) return { injected: false, cell: null, state };

  const [row, col] = empty[Math.floor(rng() * empty.length)];
  const nextBoard = cloneBoard(state.board);
  const id = state.nextTileId;
  nextBoard[row][col] = { id, value: 1 };

  const nextState = {
    ...state,
    board: nextBoard,
    nextTileId: id + 1,
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return {
    injected: true,
    cell: { id, row, col, value: 1 },
    state: nextState,
  };
}

/**
 * Dry-run placement preview: simulates placing `piece` at `(row, col)` on `board`
 * to identify all tiles that will merge (including chains), whether a Star (★) will
 * be forged, and the exact 3x3 cells affected if a Supernova will detonate.
 */
export function previewPlacement(board, piece, row, col) {
  const dummyState = {
    board,
    currentPiece: piece,
    nextPiece: piece,
    score: 0,
    moves: 0,
    supernovas: 0,
    gameOver: false,
    nextTileId: 1_000_000,
  };
  const res = placeTile(dummyState, row, col, () => 0.5);
  if (!res.placed) {
    return {
      valid: false,
      mergingCoords: [],
      pivotCoords: [],
      willFormStar: false,
      willExplode: false,
      explosionCells: [],
      pointsGained: 0,
      nebulaResolvedValue: null,
    };
  }

  const mergeMap = new Map();
  for (const mt of res.mergingTiles) {
    mergeMap.set(`${mt.fromRow},${mt.fromCol}`, { row: mt.fromRow, col: mt.fromCol });
  }
  const expMap = new Map();
  for (const exp of res.explosions) {
    for (const c of exp.cells) {
      expMap.set(`${c.row},${c.col}`, { row: c.row, col: c.col });
    }
  }

  return {
    valid: true,
    mergingCoords: Array.from(mergeMap.values()),
    pivotCoords: res.mergedCells,
    willFormStar: res.starsCreated > 0,
    willExplode: res.explosions.length > 0,
    explosionCells: Array.from(expMap.values()),
    pointsGained: res.pointsGained,
    nebulaResolvedValue: res.nebulaResolvedValue,
  };
}
