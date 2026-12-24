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
export const SUPERNOVA_MULTIPLIER = 7;
export const HYPERNOVA_MULTIPLIER = 10;
export const ANOMALY_TTL = 5;
export const MIN_ALIGN_COUNT = 3;
export const DUAL_CORE_MIN_COUNT = 6;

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
 * Return the Momentum score multiplier for consecutive turns with merges/explosions.
 * - 1..2 turns: x1
 * - 3..4 turns: x1.25 (Momentum)
 * - 5+ turns: x1.5 (Overdrive)
 */
export function getStreakMultiplier(streak) {
  if (streak >= 5) return 1.5;
  if (streak >= 3) return 1.25;
  return 1;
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
 * Return true if `(row, col)` is listed in `blockedCells` (impassable crater/obstacle).
 */
export function isBlockedCell(row, col, blockedCells = []) {
  return (
    Array.isArray(blockedCells) &&
    blockedCells.some((c) => c.row === row && c.col === col)
  );
}

/**
 * Return true if `(row, col)` currently has an active competitive lock (`turns > 0`).
 */
export function isLockedCell(row, col, lockedCells = []) {
  return (
    Array.isArray(lockedCells) &&
    lockedCells.some((c) => c.row === row && c.col === col && c.turns > 0)
  );
}

/**
 * Combine permanent blocked craters with active temporary locked cells for placement checks.
 */
function combineBlockedAndLocked(blockedCells = [], lockedCells = []) {
  if (!Array.isArray(lockedCells) || lockedCells.length === 0) return blockedCells;
  const activeLocked = lockedCells.filter((c) => c.turns > 0);
  if (activeLocked.length === 0) return blockedCells;
  return [...blockedCells, ...activeLocked];
}

/**
 * Default competitive attack configuration (all attacks enabled by default).
 */
export const DEFAULT_COMP_ATTACKS = {
  supernovaDebris: true,
  constellationLock: true,
  hypernovaGravity: true,
  overdriveOrbitLock: true,
};

/**
 * Normalize an incoming competitive attack configuration object.
 */
export function sanitizeCompAttacks(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_COMP_ATTACKS };
  }
  return {
    supernovaDebris:
      raw.supernovaDebris === undefined ? true : Boolean(raw.supernovaDebris),
    constellationLock:
      raw.constellationLock === undefined ? true : Boolean(raw.constellationLock),
    hypernovaGravity:
      raw.hypernovaGravity === undefined ? true : Boolean(raw.hypernovaGravity),
    overdriveOrbitLock:
      raw.overdriveOrbitLock === undefined ? true : Boolean(raw.overdriveOrbitLock),
  };
}

/**
 * Compute how many turns a Constellation Lock freezes target cells based on constellation size.
 * 4 tiles -> 2 turns, 5 tiles -> 3 turns, 6+ tiles -> 4 turns.
 */
export function getConstellationLockTurns(cellCount) {
  if (cellCount >= 6) return 4;
  if (cellCount >= 5) return 3;
  return 2;
}

/**
 * List all empty, non-blocked [row, col] coordinates on the board.
 */
export function getEmptyCells(board, blockedCells = []) {
  const cells = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (!board[r][c] && !isBlockedCell(r, c, blockedCells)) cells.push([r, c]);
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
export function canPlaceAt(board, piece, row, col, orientationOverride, blockedCells = []) {
  const cells = resolvePlacementCells(piece, row, col, orientationOverride);
  if (!cells) return false;
  return cells.every(
    (c) => board[c.row][c.col] === null && !isBlockedCell(c.row, c.col, blockedCells),
  );
}

/**
 * Count how many distinct adjacent empty pairs (horizontal + vertical) exist on `board`.
 * Used both for double-piece placement checks and the board Danger State indicator.
 */
export function countAdjacentEmptyPairs(board, blockedCells = []) {
  let pairs = 0;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null || isBlockedCell(r, c, blockedCells)) continue;
      if (
        c + 1 < GRID_SIZE &&
        board[r][c + 1] === null &&
        !isBlockedCell(r, c + 1, blockedCells)
      ) {
        pairs += 1;
      }
      if (
        r + 1 < GRID_SIZE &&
        board[r + 1][c] === null &&
        !isBlockedCell(r + 1, c, blockedCells)
      ) {
        pairs += 1;
      }
    }
  }
  return pairs;
}

/**
 * Return true if `piece` has at least one valid placement anywhere on `board`.
 * When `hardMode` is true, double pieces cannot be rotated so only pairs matching
 * the piece's fixed axis (horizontal vs vertical) are valid.
 */
export function canPlacePieceAnywhere(board, piece, hardMode = false, blockedCells = []) {
  if (piece.kind === 'single') {
    return getEmptyCells(board, blockedCells).length > 0;
  }
  if (!hardMode) {
    return countAdjacentEmptyPairs(board, blockedCells) > 0;
  }
  const ori = ((piece.orientation % 4) + 4) % 4;
  const isVertical = ori === 1 || ori === 3;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null || isBlockedCell(r, c, blockedCells)) continue;
      if (isVertical) {
        if (
          r + 1 < GRID_SIZE &&
          board[r + 1][c] === null &&
          !isBlockedCell(r + 1, c, blockedCells)
        ) {
          return true;
        }
      } else {
        if (
          c + 1 < GRID_SIZE &&
          board[r][c + 1] === null &&
          !isBlockedCell(r, c + 1, blockedCells)
        ) {
          return true;
        }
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
  const disableHold = Boolean(options?.disableHold);
  const blockedCells = Array.isArray(options?.blockedCells)
    ? options.blockedCells.map((c) => ({ row: c.row, col: c.col }))
    : [];
  const board = createEmptyBoard();
  return {
    board,
    currentPiece: pickRandomPiece(rng, board, hardMode),
    nextPiece: pickRandomPiece(rng, board, hardMode),
    heldPiece: null,
    holdUsedThisTurn: false,
    hardMode,
    disableHold,
    holdLockedTurns: 0,
    blockedCells,
    lockedCells: [],
    score: 0,
    moves: 0,
    supernovas: 0,
    mergeStreak: 0,
    anomalyCell: null,
    gameOver: false,
    nextTileId: 1,
  };
}

/**
 * Return true if the player has at least one legal move (placement or Orbit swap).
 */
export function hasAnyLegalAction(state) {
  const hardMode = Boolean(state.hardMode);
  const blocked = combineBlockedAndLocked(state.blockedCells ?? [], state.lockedCells ?? []);
  if (canPlacePieceAnywhere(state.board, state.currentPiece, hardMode, blocked)) return true;
  const holdBlocked = Boolean(state.disableHold) || (state.holdLockedTurns ?? 0) > 0;
  if (!holdBlocked) {
    const candidate = state.heldPiece ?? state.nextPiece;
    if (candidate && canPlacePieceAnywhere(state.board, candidate, hardMode, blocked)) return true;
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
 * Find all orthogonally connected tiles (up, down, left, right) of equal `value`
 * reachable from the pivot `(row, col)` via BFS (flood fill).
 * Covers straight lines, L, T, cross (+), 2x2 squares, S/Z zig-zags, U-shapes, and
 * compound blocks in one unified rule. Locked cells cannot participate in merges.
 * Returns [] if fewer than MIN_ALIGN_COUNT (3) tiles are connected.
 */
export function findAlignedLineCells(board, row, col, value, lockedCells = []) {
  if (board[row]?.[col]?.value !== value) return [];
  const lockedSet =
    Array.isArray(lockedCells) && lockedCells.length > 0
      ? new Set(lockedCells.filter((c) => c.turns > 0).map((c) => `${c.row},${c.col}`))
      : null;
  if (lockedSet && lockedSet.has(`${row},${col}`)) return [];

  const visited = new Set([`${row},${col}`]);
  const matched = [{ row, col }];
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (let i = 0; i < matched.length; i++) {
    const cur = matched[i];
    for (const [dr, dc] of dirs) {
      const nr = cur.row + dr;
      const nc = cur.col + dc;
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
      const key = `${nr},${nc}`;
      if (visited.has(key)) continue;
      if (lockedSet && lockedSet.has(key)) continue;
      if (board[nr][nc]?.value !== value) continue;
      visited.add(key);
      matched.push({ row: nr, col: nc });
    }
  }

  return matched.length >= MIN_ALIGN_COUNT ? matched : [];
}

/**
 * Find orthogonally adjacent Star tiles around (row, col), skipping locked Stars.
 */
function findAdjacentStars(board, row, col, lockedCells = []) {
  const lockedSet =
    Array.isArray(lockedCells) && lockedCells.length > 0
      ? new Set(lockedCells.filter((c) => c.turns > 0).map((c) => `${c.row},${c.col}`))
      : null;
  if (lockedSet && lockedSet.has(`${row},${col}`)) return [];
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
      if (board[nr][nc]?.value === STAR_VALUE && (!lockedSet || !lockedSet.has(`${nr},${nc}`))) {
        stars.push({ row: nr, col: nc, tile: board[nr][nc] });
      }
    }
  }
  return stars;
}

/**
 * Pick the deterministic secondary nucleus cell for a Dual Core (6+ tiles) merge.
 * Priority:
 * 1. Another active pivot (e.g. second half of a placed double piece) orthogonally adjacent to `pivot`.
 * 2. Orthogonal neighbor inside `aligned` with highest degree in `aligned`, then closest to board center,
 *    then reading order (row, col).
 */
function pickSecondaryNucleus(pivot, aligned, activePivots) {
  const alignedSet = new Set(aligned.map((c) => `${c.row},${c.col}`));
  const adj = aligned.filter(
    (c) => Math.abs(c.row - pivot.row) + Math.abs(c.col - pivot.col) === 1,
  );
  if (adj.length === 0) return null;

  for (const ap of activePivots) {
    if (ap.row === pivot.row && ap.col === pivot.col) continue;
    const match = adj.find((c) => c.row === ap.row && c.col === ap.col);
    if (match) return match;
  }

  const center = (GRID_SIZE - 1) / 2;
  const degree = (cell) => {
    let deg = 0;
    if (alignedSet.has(`${cell.row - 1},${cell.col}`)) deg += 1;
    if (alignedSet.has(`${cell.row + 1},${cell.col}`)) deg += 1;
    if (alignedSet.has(`${cell.row},${cell.col - 1}`)) deg += 1;
    if (alignedSet.has(`${cell.row},${cell.col + 1}`)) deg += 1;
    return deg;
  };
  const centerDistSq = (cell) => (cell.row - center) ** 2 + (cell.col - center) ** 2;

  adj.sort(
    (a, b) =>
      degree(b) - degree(a) ||
      centerDistSq(a) - centerDistSq(b) ||
      a.row - b.row ||
      a.col - b.col,
  );
  return adj[0];
}

/**
 * Resolve synchronous merge waves (3+ line/L/T/+ alignments, Constellations, Dual Core 6+, chains)
 * and Star + Star Supernova / Hypernova blasts across `pivots` on `nextBoard` (mutating `nextBoard`).
 */
function resolveBoardWaves(nextBoard, pivots, { blockedCells, activeLockedCells, nextTileId }) {
  let mergePoints = 0;
  let explosionPoints = 0;
  let starsCreated = 0;
  let dualCoreCount = 0;
  let wave = 0;
  let tileIdCursor = nextTileId;
  const activePivots = pivots.map((p) => ({ ...p }));
  const mergedPivotMap = new Map();
  const mergingTiles = [];
  const explosions = [];
  const constellations = [];

  while (true) {
    // 1. Collect all independent 3+ merges for this wave from the current board state.
    const waveMerges = [];
    const claimedKeys = new Set();

    for (const pivot of activePivots) {
      const pr = pivot.row;
      const pc = pivot.col;
      const pivotKey = `${pr},${pc}`;
      if (claimedKeys.has(pivotKey)) continue;

      const pivotTile = nextBoard[pr][pc];
      if (!pivotTile || pivotTile.value === STAR_VALUE) continue;

      const aligned = findAlignedLineCells(
        nextBoard,
        pr,
        pc,
        pivotTile.value,
        activeLockedCells,
      );
      if (aligned.length < MIN_ALIGN_COUNT) continue;

      // Ensure disjoint claims if multiple pivots touch the same group.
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
        const secondary =
          m.aligned.length >= DUAL_CORE_MIN_COUNT
            ? pickSecondaryNucleus(m.pivot, m.aligned, activePivots)
            : null;
        const isDualCore = Boolean(secondary);

        if (isDualCore) {
          dualCoreCount += 1;
        }
        if (newValue === STAR_VALUE) {
          starsCreated += isDualCore ? 2 : 1;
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
            ...(isDualCore && secondary
              ? { isDualCore: true, secondaryPivot: { row: secondary.row, col: secondary.col } }
              : {}),
          });
        }

        for (const pos of m.aligned) {
          const tile = nextBoard[pos.row][pos.col];
          if (!tile) continue;
          let targetRow = pr;
          let targetCol = pc;
          if (secondary) {
            const dPrimary = Math.abs(pos.row - pr) + Math.abs(pos.col - pc);
            const dSecondary = Math.abs(pos.row - secondary.row) + Math.abs(pos.col - secondary.col);
            if (dSecondary < dPrimary) {
              targetRow = secondary.row;
              targetCol = secondary.col;
            }
          }
          mergingTiles.push({
            id: tile.id,
            value: tile.value,
            fromRow: pos.row,
            fromCol: pos.col,
            toRow: targetRow,
            toCol: targetCol,
            resultValue: newValue,
            isSupernova: false,
            step: wave,
          });
          const isPrimaryCell = pos.row === pr && pos.col === pc;
          const isSecondaryCell =
            Boolean(secondary) && pos.row === secondary.row && pos.col === secondary.col;
          if (!isPrimaryCell && !isSecondaryCell) {
            nextBoard[pos.row][pos.col] = null;
          }
        }

        nextBoard[pr][pc] = { id: tileIdCursor++, value: newValue };
        mergedPivotMap.set(`${pr},${pc}`, {
          row: pr,
          col: pc,
          value: newValue,
          sourceValue: m.pivot.value,
        });

        if (secondary) {
          const sr = secondary.row;
          const sc = secondary.col;
          nextBoard[sr][sc] = { id: tileIdCursor++, value: newValue };
          mergedPivotMap.set(`${sr},${sc}`, {
            row: sr,
            col: sc,
            value: newValue,
            sourceValue: m.value,
          });
          if (!activePivots.some((p) => p.row === sr && p.col === sc)) {
            activePivots.push({ row: sr, col: sc, value: newValue });
          }
        }
      }

      wave += 1;
      continue;
    }

    // 2. If no normal merges remain in this wave, check for Star + Star Supernova / Hypernova blasts.
    let detonated = false;
    for (const pivot of activePivots) {
      const pr = pivot.row;
      const pc = pivot.col;
      const pivotTile = nextBoard[pr][pc];
      if (!pivotTile || pivotTile.value !== STAR_VALUE) continue;

      const adjStars = findAdjacentStars(nextBoard, pr, pc, activeLockedCells);
      if (adjStars.length === 0) continue;

      detonated = true;
      const isHypernova = adjStars.length >= 2;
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

      // Hypernova (3+ Stars) blasts the entire row + column cross; Supernova (2 Stars) blasts 3x3.
      const blastCoords = [];
      if (isHypernova) {
        for (let c = 0; c < GRID_SIZE; c++) {
          blastCoords.push([pr, c, c - pc, 0]);
        }
        for (let r = 0; r < GRID_SIZE; r++) {
          if (r !== pr) blastCoords.push([r, pc, 0, r - pr]);
        }
      } else {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = pr + dr;
            const nc = pc + dc;
            if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
              blastCoords.push([nr, nc, dc, dr]);
            }
          }
        }
      }

      for (const [nr, nc, dc, dr] of blastCoords) {
        if (isBlockedCell(nr, nc, blockedCells)) continue;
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
              dx: Math.sign(dc),
              dy: Math.sign(dr),
            });
          }
        } else {
          affected.push({ row: nr, col: nc, value: 0 });
        }
        nextBoard[nr][nc] = null;
      }

      const mult = isHypernova ? HYPERNOVA_MULTIPLIER : SUPERNOVA_MULTIPLIER;
      const pts = localSum * mult;
      explosionPoints += pts;
      explosions.push({
        row: pr,
        col: pc,
        sum: localSum,
        points: pts,
        cells: affected,
        destroyedTiles,
        isHypernova,
      });
    }

    if (!detonated) break;
    wave += 1;
  }

  const survivingMergedCells = Array.from(mergedPivotMap.values()).filter(
    (m) => nextBoard[m.row][m.col] !== null,
  );

  return {
    mergePoints,
    explosionPoints,
    starsCreated,
    dualCoreCount,
    totalChains: wave,
    mergedPivotMap,
    survivingMergedCells,
    mergingTiles,
    explosions,
    constellations,
    nextTileId: tileIdCursor,
  };
}

/**
 * Place the current cursor piece (single or double) at `(row, col)` with optional `orientation`,
 * resolving aligned 3+ merges (pivoting on the placed cell(s), including chain reactions),
 * Constellation bonuses (4+ tiles), and Star + Star 3x3 Supernova blasts.
 */
export function placeTile(state, row, col, rng = Math.random, orientationOverride) {
  const hardMode = Boolean(state.hardMode);
  const blockedCells = state.blockedCells ?? [];
  const activeLockedCells = (state.lockedCells ?? []).filter((c) => c.turns > 0);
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
    targetCells.some(
      (c) =>
        state.board[c.row][c.col] !== null ||
        isBlockedCell(c.row, c.col, blockedCells) ||
        isLockedCell(c.row, c.col, activeLockedCells),
    )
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
      dualCoreCount: 0,
      chainCount: 0,
      hardModeDoubleBonus: false,
      mergeStreak: state.mergeStreak ?? 0,
      streakMultiplier: 1,
      anomalyTriggered: false,
      hypernovasCount: 0,
    };
  }

  const nextBoard = cloneBoard(state.board);
  let nextTileId = state.nextTileId;
  const placedCells = [];

  for (const tc of targetCells) {
    const id = nextTileId++;
    nextBoard[tc.row][tc.col] = { id, value: tc.value };
    placedCells.push({ row: tc.row, col: tc.col, value: tc.value, id });
  }

  // Resolve merges in synchronous waves across all placed pivots so that when a double piece
  // with different values triggers two independent merges, both are resolved and scored
  // independently before any subsequent chain reactions or supernovas run.
  const waveRes = resolveBoardWaves(nextBoard, placedCells, {
    blockedCells,
    activeLockedCells,
    nextTileId,
  });
  let { mergePoints, explosionPoints } = waveRes;
  const {
    starsCreated,
    dualCoreCount,
    totalChains,
    mergedPivotMap,
    survivingMergedCells,
    mergingTiles,
    explosions,
    constellations,
  } = waveRes;
  nextTileId = waveRes.nextTileId;

  const nextCurrentPiece = state.nextPiece;
  const nextUpcomingPiece = pickRandomPiece(rng, nextBoard, hardMode);

  // Hard Mode: double-piece placements cannot be rotated, so ALL points they score are doubled (x2).
  const isHardDouble = hardMode && state.currentPiece.kind === 'double';
  if (isHardDouble) {
    mergePoints *= 2;
    explosionPoints *= 2;
    for (const exp of explosions) {
      exp.points *= 2;
    }
  }

  // Fusion Momentum Streak: consecutive turns with at least one merge/explosion build multiplier.
  const hadMergeOrBlast = totalChains > 0;
  const nextMergeStreak = hadMergeOrBlast ? (state.mergeStreak ?? 0) + 1 : 0;
  const streakMultiplier = hadMergeOrBlast ? getStreakMultiplier(nextMergeStreak) : 1;
  if (streakMultiplier > 1) {
    mergePoints = Math.round(mergePoints * streakMultiplier);
    explosionPoints = Math.round(explosionPoints * streakMultiplier);
    for (const exp of explosions) {
      exp.points = Math.round(exp.points * streakMultiplier);
    }
  }

  // Gravity Anomaly Cell (x2): triggers if any merge pivot or explosion center lands on it.
  const prevAnomaly = state.anomalyCell ?? null;
  let anomalyTriggered = false;
  let nextAnomalyCell = null;
  if (prevAnomaly) {
    const aKey = `${prevAnomaly.row},${prevAnomaly.col}`;
    const hitByMerge = mergedPivotMap.has(aKey);
    const hitByExplosion = explosions.some(
      (e) => e.row === prevAnomaly.row && e.col === prevAnomaly.col,
    );
    if (hitByMerge || hitByExplosion) {
      anomalyTriggered = true;
      mergePoints *= 2;
      explosionPoints *= 2;
      for (const exp of explosions) {
        exp.points *= 2;
      }
      nextAnomalyCell = null;
    } else if (prevAnomaly.ttl > 1) {
      nextAnomalyCell = { ...prevAnomaly, ttl: prevAnomaly.ttl - 1 };
    }
  }

  // Any lock hit by a Supernova/Hypernova blast is shattered immediately; remaining locks tick down by 1 turn.
  const blastedLockKeys = new Set();
  for (const exp of explosions) {
    for (const c of exp.cells) {
      blastedLockKeys.add(`${c.row},${c.col}`);
    }
  }
  const nextLockedCells = [];
  for (const lc of activeLockedCells) {
    if (blastedLockKeys.has(`${lc.row},${lc.col}`)) continue;
    if (lc.turns > 1) {
      nextLockedCells.push({ row: lc.row, col: lc.col, turns: lc.turns - 1 });
    }
  }
  const nextHoldLockedTurns = Math.max(0, (state.holdLockedTurns ?? 0) - 1);

  // Spawn a fresh Gravity Anomaly cell after a Supernova/Hypernova if none is active.
  if (explosions.length > 0 && !nextAnomalyCell) {
    const emptyCells = getEmptyCells(
      nextBoard,
      combineBlockedAndLocked(blockedCells, nextLockedCells),
    );
    if (emptyCells.length > 0) {
      const [ar, ac] = emptyCells[Math.floor(rng() * emptyCells.length)];
      nextAnomalyCell = { row: ar, col: ac, ttl: ANOMALY_TTL };
    }
  }

  const pointsGained = mergePoints + explosionPoints;
  const hardModeDoubleBonus = isHardDouble && pointsGained > 0;
  const hypernovasCount = explosions.filter((e) => e.isHypernova).length;
  const heldPiece = state.heldPiece ?? null;

  const draftState = {
    board: nextBoard,
    currentPiece: nextCurrentPiece,
    nextPiece: nextUpcomingPiece,
    heldPiece,
    holdUsedThisTurn: false,
    hardMode,
    disableHold: Boolean(state.disableHold),
    holdLockedTurns: nextHoldLockedTurns,
    blockedCells,
    lockedCells: nextLockedCells,
    score: state.score + pointsGained,
    moves: state.moves + 1,
    supernovas: state.supernovas + explosions.length,
    mergeStreak: nextMergeStreak,
    anomalyCell: nextAnomalyCell,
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
    dualCoreCount,
    chainCount: totalChains,
    hardModeDoubleBonus,
    mergeStreak: nextMergeStreak,
    streakMultiplier,
    anomalyTriggered,
    hypernovasCount,
  };
}

/**
 * Orbit (Hold): store currentPiece and swap in heldPiece (or nextPiece if Orbit is empty).
 * Usable at any time during a turn without consuming the turn.
 */
export function swapHoldPiece(state, rng = Math.random) {
  if (state.gameOver || state.disableHold || (state.holdLockedTurns ?? 0) > 0) {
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
    holdUsedThisTurn: false,
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return { swapped: true, state: nextState };
}

/**
 * Restore a Mulberry32 PRNG directly from a previously captured 32-bit internal state.
 * Preserves exact deterministic sequences across session persistence / app restarts.
 */
export function createSeededRngFromState(state) {
  let a = Number(state) >>> 0;
  const nextRandom = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  nextRandom.getState = () => a;
  return nextRandom;
}

/**
 * Deterministic 32-bit Mulberry32 PRNG for shared Competitive seeds and Daily Challenges.
 */
export function createSeededRng(seed) {
  const initialState = (Number(seed) >>> 0) || 1;
  return createSeededRngFromState(initialState);
}

/**
 * Competitive Supernova disruption: drop a single level-1 cosmic debris tile into a random empty cell.
 * Marks the tile with `isDebris: true` so the UI can subtly highlight attack-originated debris.
 */
export function injectDebrisTile(state, rng = Math.random) {
  if (state.gameOver) return { injected: false, cell: null, state };
  const blocked = combineBlockedAndLocked(state.blockedCells ?? [], state.lockedCells ?? []);
  const empty = getEmptyCells(state.board, blocked);
  if (empty.length === 0) return { injected: false, cell: null, state };

  const [row, col] = empty[Math.floor(rng() * empty.length)];
  const nextBoard = cloneBoard(state.board);
  const id = state.nextTileId;
  nextBoard[row][col] = { id, value: 1, isDebris: true };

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
 * Competitive Constellation Lock attack: freeze the specified cells for `turns` moves,
 * preventing tiles on those cells from merging/agglutinating (and blocking placement on empty cells).
 * Safeguard: skips locking an empty cell if doing so would leave the player with zero legal moves.
 */
export function applyCellLocks(state, cells, turns) {
  if (state.gameOver || !Array.isArray(cells) || cells.length === 0 || turns <= 0) {
    return { lockedCount: 0, state };
  }
  const blocked = state.blockedCells ?? [];
  const lockMap = new Map();
  for (const lc of state.lockedCells ?? []) {
    if (lc.turns > 0) {
      lockMap.set(`${lc.row},${lc.col}`, { row: lc.row, col: lc.col, turns: lc.turns });
    }
  }

  let lockedCount = 0;
  for (const raw of cells) {
    const r = Number(raw?.row);
    const c = Number(raw?.col);
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) continue;
    if (isBlockedCell(r, c, blocked)) continue;

    const key = `${r},${c}`;
    const prev = lockMap.get(key);
    const nextTurns = prev ? Math.max(prev.turns, turns) : turns;
    const isCellEmpty = state.board[r][c] === null;

    // Never cause an instant unavoidable lock-out game-over by locking an empty cell.
    if (isCellEmpty && !prev) {
      const candidateLocked = [...lockMap.values(), { row: r, col: c, turns: nextTurns }];
      if (!hasAnyLegalAction({ ...state, lockedCells: candidateLocked })) {
        continue;
      }
    }

    lockMap.set(key, { row: r, col: c, turns: nextTurns });
    lockedCount += 1;
  }

  if (lockedCount === 0) {
    return { lockedCount: 0, state };
  }

  const nextState = {
    ...state,
    lockedCells: Array.from(lockMap.values()),
  };
  return { lockedCount, state: nextState };
}

/**
 * Competitive Overdrive attack: lock the opponent's Orbit (Hold) slot for `turns` moves.
 */
export function applyOrbitLock(state, turns = 2) {
  if (state.gameOver || turns <= 0) {
    return { locked: false, state };
  }
  const nextTurns = Math.max(state.holdLockedTurns ?? 0, Math.floor(turns));
  const nextState = {
    ...state,
    holdLockedTurns: nextTurns,
  };
  return { locked: true, state: nextState };
}

/**
 * Directional gravity wave (Daily Challenge, Adventure modifier & Competitive Hypernova attack):
 * pull all free tiles along `direction` ('down' | 'up' | 'left' | 'right') until they hit the
 * board edge, another tile, a blocked crater, or a locked cell, then resolve any resulting 3+
 * merges, Constellations, chains, and Star + Star Supernova/Hypernova blasts as if those shifted
 * tiles had been placed.
 */
export function applyGravity(state, direction = 'down', rng = Math.random) {
  const dir =
    direction === 'up' || direction === 'left' || direction === 'right' ? direction : 'down';
  const blocked = state.blockedCells ?? [];
  const activeLockedCells = (state.lockedCells ?? []).filter((c) => c.turns > 0);
  const nextBoard = cloneBoard(state.board);
  let movedCount = 0;
  const movedPivots = [];

  const isImmovable = (r, c) =>
    isBlockedCell(r, c, blocked) || isLockedCell(r, c, activeLockedCells);

  if (dir === 'down' || dir === 'up') {
    const step = dir === 'down' ? 1 : -1;
    const startRow = dir === 'down' ? GRID_SIZE - 2 : 1;
    const endRow = dir === 'down' ? -1 : GRID_SIZE;
    for (let col = 0; col < GRID_SIZE; col++) {
      for (let row = startRow; row !== endRow; row -= step) {
        const tile = nextBoard[row][col];
        if (!tile || isImmovable(row, col)) continue;
        let targetRow = row;
        while (
          targetRow + step >= 0 &&
          targetRow + step < GRID_SIZE &&
          nextBoard[targetRow + step][col] === null &&
          !isImmovable(targetRow + step, col)
        ) {
          targetRow += step;
        }
        if (targetRow !== row) {
          nextBoard[targetRow][col] = tile;
          nextBoard[row][col] = null;
          movedCount++;
          movedPivots.push({ row: targetRow, col, value: tile.value, id: tile.id });
        }
      }
    }
  } else {
    const step = dir === 'right' ? 1 : -1;
    const startCol = dir === 'right' ? GRID_SIZE - 2 : 1;
    const endCol = dir === 'right' ? -1 : GRID_SIZE;
    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = startCol; col !== endCol; col -= step) {
        const tile = nextBoard[row][col];
        if (!tile || isImmovable(row, col)) continue;
        let targetCol = col;
        while (
          targetCol + step >= 0 &&
          targetCol + step < GRID_SIZE &&
          nextBoard[row][targetCol + step] === null &&
          !isImmovable(row, targetCol + step)
        ) {
          targetCol += step;
        }
        if (targetCol !== col) {
          nextBoard[row][targetCol] = tile;
          nextBoard[row][col] = null;
          movedCount++;
          movedPivots.push({ row, col: targetCol, value: tile.value, id: tile.id });
        }
      }
    }
  }

  let mergePoints = 0;
  let explosionPoints = 0;
  let starsCreated = 0;
  let totalChains = 0;
  let survivingMergedCells = [];
  let mergingTiles = [];
  let explosions = [];
  let constellations = [];
  let nextTileId = state.nextTileId;
  let anomalyTriggered = false;
  let nextAnomalyCell = state.anomalyCell ?? null;
  let nextLockedCells = activeLockedCells;

  if (movedPivots.length > 0) {
    const waveRes = resolveBoardWaves(nextBoard, movedPivots, {
      blockedCells: blocked,
      activeLockedCells,
      nextTileId,
    });
    mergePoints = waveRes.mergePoints;
    explosionPoints = waveRes.explosionPoints;
    starsCreated = waveRes.starsCreated;
    totalChains = waveRes.totalChains;
    survivingMergedCells = waveRes.survivingMergedCells;
    mergingTiles = waveRes.mergingTiles;
    explosions = waveRes.explosions;
    constellations = waveRes.constellations;
    nextTileId = waveRes.nextTileId;

    if (nextAnomalyCell) {
      const aKey = `${nextAnomalyCell.row},${nextAnomalyCell.col}`;
      const hitByMerge = waveRes.mergedPivotMap.has(aKey);
      const hitByExplosion = explosions.some(
        (e) => e.row === nextAnomalyCell.row && e.col === nextAnomalyCell.col,
      );
      if (hitByMerge || hitByExplosion) {
        anomalyTriggered = true;
        mergePoints *= 2;
        explosionPoints *= 2;
        for (const exp of explosions) {
          exp.points *= 2;
        }
        nextAnomalyCell = null;
      }
    }

    if (explosions.length > 0) {
      const blastedLockKeys = new Set();
      for (const exp of explosions) {
        for (const c of exp.cells) {
          blastedLockKeys.add(`${c.row},${c.col}`);
        }
      }
      nextLockedCells = activeLockedCells.filter(
        (lc) => !blastedLockKeys.has(`${lc.row},${lc.col}`),
      );
      if (!nextAnomalyCell) {
        const emptyCells = getEmptyCells(
          nextBoard,
          combineBlockedAndLocked(blocked, nextLockedCells),
        );
        if (emptyCells.length > 0) {
          const [ar, ac] = emptyCells[Math.floor(rng() * emptyCells.length)];
          nextAnomalyCell = { row: ar, col: ac, ttl: ANOMALY_TTL };
        }
      }
    }
  }

  const pointsGained = mergePoints + explosionPoints;
  const hypernovasCount = explosions.filter((e) => e.isHypernova).length;

  const nextState = {
    ...state,
    board: nextBoard,
    lockedCells: nextLockedCells,
    anomalyCell: nextAnomalyCell,
    score: state.score + pointsGained,
    supernovas: state.supernovas + explosions.length,
    nextTileId,
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return {
    direction: dir,
    movedCount,
    pointsGained,
    mergePoints,
    explosionPoints,
    mergedCells: survivingMergedCells,
    mergingTiles,
    explosions,
    constellations,
    starsCreated,
    chainCount: totalChains,
    anomalyTriggered,
    hypernovasCount,
    state: nextState,
  };
}

/**
 * Downward gravity pulse wrapper for Adventure & Competitive Hypernova attacks.
 */
export function applyGravityDown(state, rng = Math.random) {
  return applyGravity(state, 'down', rng);
}

/**
 * Spawn a x2 Gravity Anomaly cell on a random empty, non-blocked, non-locked cell
 * if no anomaly is currently active.
 */
export function spawnGravityAnomaly(state, rng = Math.random, ttl = ANOMALY_TTL) {
  if (state.gameOver || state.anomalyCell) {
    return { spawned: false, anomalyCell: state.anomalyCell ?? null, state };
  }
  const blocked = combineBlockedAndLocked(state.blockedCells ?? [], state.lockedCells ?? []);
  const emptyCells = getEmptyCells(state.board, blocked);
  if (emptyCells.length === 0) {
    return { spawned: false, anomalyCell: null, state };
  }
  const [row, col] = emptyCells[Math.floor(rng() * emptyCells.length)];
  const anomalyCell = { row, col, ttl };
  return {
    spawned: true,
    anomalyCell,
    state: {
      ...state,
      anomalyCell,
    },
  };
}

/**
 * Competitive Constellation x2 counter-attack: vaporize one level-1 debris tile from the board,
 * prioritizing attack-injected debris (`tile.isDebris`) over regular level-1 tiles.
 */
export function clearOneDebrisTile(state, rng = Math.random) {
  if (state.gameOver) return { cleared: false, cell: null, state };
  const blocked = state.blockedCells ?? [];
  const attackDebris = [];
  const regularLevel1 = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (isBlockedCell(r, c, blocked)) continue;
      const tile = state.board[r][c];
      if (tile && tile.value === 1) {
        if (tile.isDebris) {
          attackDebris.push({ row: r, col: c, tile });
        } else {
          regularLevel1.push({ row: r, col: c, tile });
        }
      }
    }
  }
  const pool = attackDebris.length > 0 ? attackDebris : regularLevel1;
  if (pool.length === 0) return { cleared: false, cell: null, state };

  const picked = pool[Math.floor(rng() * pool.length)];
  const nextBoard = cloneBoard(state.board);
  nextBoard[picked.row][picked.col] = null;

  const nextState = {
    ...state,
    board: nextBoard,
    gameOver: false,
  };
  nextState.gameOver = !hasAnyLegalAction(nextState);

  return {
    cleared: true,
    cell: { id: picked.tile.id, row: picked.row, col: picked.col, value: 1 },
    state: nextState,
  };
}

/**
 * Dry-run placement preview: simulates placing `piece` at `(row, col)` on `board`
 * to identify all tiles that will merge (including chains), whether a Star (★) will
 * be forged, Constellation multipliers, Anomaly triggers, and Supernova/Hypernova blast cells.
 */
export function previewPlacement(
  board,
  piece,
  row,
  col,
  blockedCells = [],
  anomalyCell = null,
  lockedCells = [],
) {
  const dummyState = {
    board,
    currentPiece: piece,
    nextPiece: piece,
    blockedCells,
    lockedCells,
    anomalyCell,
    score: 0,
    moves: 0,
    supernovas: 0,
    mergeStreak: 0,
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
      willHypernova: false,
      willDualCore: false,
      bestConstellationMult: 1,
      willTriggerAnomaly: false,
      explosionCells: [],
      pointsGained: 0,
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
  const bestConstellationMult =
    res.constellations.length > 0
      ? Math.max(...res.constellations.map((c) => c.multiplier))
      : 1;

  return {
    valid: true,
    mergingCoords: Array.from(mergeMap.values()),
    pivotCoords: res.mergedCells,
    willFormStar: res.starsCreated > 0,
    willExplode: res.explosions.length > 0,
    willHypernova: res.hypernovasCount > 0,
    willDualCore: res.dualCoreCount > 0,
    bestConstellationMult,
    willTriggerAnomaly: res.anomalyTriggered,
    explosionCells: Array.from(expMap.values()),
    pointsGained: res.pointsGained,
  };
}
