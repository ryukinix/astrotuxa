export const GRID_SIZE: number;
export const MAX_NUMBER_TILE: number;
export const STAR_VALUE: number;
export const SUPERNOVA_MULTIPLIER: number;
export const HYPERNOVA_MULTIPLIER: number;
export const ANOMALY_TTL: number;
export const MIN_ALIGN_COUNT: number;
export const DUAL_CORE_MIN_COUNT: number;

export function getConstellationMultiplier(count: number): number;
export function getStreakMultiplier(streak: number): number;

export interface ConstellationEvent {
  pivot: { row: number; col: number };
  cells: { row: number; col: number }[];
  multiplier: number;
  value: number;
  bonusPoints: number;
  isDualCore?: boolean;
  secondaryPivot?: { row: number; col: number };
}

export interface Tile {
  id: number;
  value: number;
  isDebris?: boolean;
}

export type Board = (Tile | null)[][];

export type PieceKind = 'single' | 'double';

export interface CursorPiece {
  kind: PieceKind;
  values: number[];
  orientation: number; // 0: right, 1: down, 2: left, 3: up
}

export interface BlockedCoord {
  row: number;
  col: number;
}

export interface LockedCell {
  row: number;
  col: number;
  turns: number;
}

export interface CompAttackOptions {
  supernovaDebris: boolean;
  constellationLock: boolean;
  hypernovaGravity: boolean;
  overdriveOrbitLock: boolean;
}

export const DEFAULT_COMP_ATTACKS: CompAttackOptions;
export function sanitizeCompAttacks(raw?: Partial<CompAttackOptions> | null): CompAttackOptions;
export function getConstellationLockTurns(cellCount: number): number;

export interface AnomalyCell {
  row: number;
  col: number;
  ttl: number;
}

export interface GameState {
  board: Board;
  currentPiece: CursorPiece;
  nextPiece: CursorPiece;
  heldPiece?: CursorPiece | null;
  holdUsedThisTurn?: boolean;
  hardMode?: boolean;
  disableHold?: boolean;
  holdLockedTurns?: number;
  blockedCells?: BlockedCoord[];
  lockedCells?: LockedCell[];
  score: number;
  moves: number;
  supernovas: number;
  mergeStreak?: number;
  anomalyCell?: AnomalyCell | null;
  gameOver: boolean;
  nextTileId: number;
}

export interface CellCoord {
  row: number;
  col: number;
  value: number;
  sourceValue?: number;
}

export interface PlacedCell extends CellCoord {
  id: number;
}

export interface MergingTile {
  id: number;
  value: number;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  resultValue: number;
  isSupernova: boolean;
  step: number;
}

export interface DestroyedTile {
  id: number;
  value: number;
  row: number;
  col: number;
  dx: number;
  dy: number;
}

export interface SupernovaEvent {
  row: number;
  col: number;
  sum: number;
  points: number;
  cells: CellCoord[];
  destroyedTiles?: DestroyedTile[];
  isHypernova?: boolean;
}

export interface PlaceResult {
  state: GameState;
  placed: boolean;
  placedCells: PlacedCell[];
  pointsGained: number;
  mergePoints: number;
  explosionPoints: number;
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  explosions: SupernovaEvent[];
  constellations: ConstellationEvent[];
  starsCreated: number;
  dualCoreCount: number;
  chainCount: number;
  hardModeDoubleBonus: boolean;
  mergeStreak: number;
  streakMultiplier: number;
  anomalyTriggered: boolean;
  hypernovasCount: number;
}

export function isBlockedCell(row: number, col: number, blockedCells?: BlockedCoord[]): boolean;
export function isLockedCell(row: number, col: number, lockedCells?: LockedCell[]): boolean;
export function createEmptyBoard(): Board;
export function cloneBoard(board: Board): Board;
export function getEmptyCells(board: Board, blockedCells?: BlockedCoord[]): [number, number][];
export function countAdjacentEmptyPairs(board: Board, blockedCells?: BlockedCoord[]): number;
export const MAX_SPAWN_TILE: number;
export function getSpawnWeights(board?: Board | null): number[];
export function pickRandomValue(rng?: () => number, board?: Board | null): number;
export function pickRandomPiece(
  rng?: () => number,
  board?: Board | null,
  hardMode?: boolean,
): CursorPiece;
export function rotatePiece(piece: CursorPiece, delta?: number): CursorPiece;
export function resolvePlacementCells(
  piece: CursorPiece,
  row: number,
  col: number,
  orientationOverride?: number,
): CellCoord[] | null;
export function canPlaceAt(
  board: Board,
  piece: CursorPiece,
  row: number,
  col: number,
  orientationOverride?: number,
  blockedCells?: BlockedCoord[],
): boolean;
export function canPlacePieceAnywhere(
  board: Board,
  piece: CursorPiece,
  hardMode?: boolean,
  blockedCells?: BlockedCoord[],
): boolean;
export function createInitialState(
  rng?: () => number,
  options?: { hardMode?: boolean; disableHold?: boolean; blockedCells?: BlockedCoord[] },
): GameState;
export function hasAnyLegalAction(state: GameState): boolean;
export function isGameOver(board: Board, piece?: CursorPiece): boolean;
export function swapHoldPiece(
  state: GameState,
  rng?: () => number,
): { swapped: boolean; state: GameState };
export function findAlignedLineCells(
  board: Board,
  row: number,
  col: number,
  value: number,
  lockedCells?: LockedCell[],
): { row: number; col: number }[];
export interface SeededRng {
  (): number;
  getState: () => number;
}

export function createSeededRng(seed: number): SeededRng;
export function createSeededRngFromState(state: number): SeededRng;
export function injectDebrisTile(
  state: GameState,
  rng?: () => number,
): { injected: boolean; cell: PlacedCell | null; state: GameState };
export function applyCellLocks(
  state: GameState,
  cells: { row: number; col: number }[],
  turns: number,
): { lockedCount: number; state: GameState };
export function applyOrbitLock(
  state: GameState,
  turns?: number,
): { locked: boolean; state: GameState };
export function clearOneDebrisTile(
  state: GameState,
  rng?: () => number,
): { cleared: boolean; cell: PlacedCell | null; state: GameState };
export type GravityDirection = 'down' | 'up' | 'left' | 'right';

export interface GravityResult {
  direction: GravityDirection;
  movedCount: number;
  pointsGained: number;
  mergePoints: number;
  explosionPoints: number;
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  explosions: SupernovaEvent[];
  constellations: ConstellationEvent[];
  starsCreated: number;
  chainCount: number;
  anomalyTriggered: boolean;
  hypernovasCount: number;
  state: GameState;
}

export function applyGravity(
  state: GameState,
  direction?: GravityDirection,
  rng?: () => number,
): GravityResult;

export function applyGravityDown(
  state: GameState,
  rng?: () => number,
): GravityResult;

export function spawnGravityAnomaly(
  state: GameState,
  rng?: () => number,
  ttl?: number,
): { spawned: boolean; anomalyCell: AnomalyCell | null; state: GameState };

export interface PlacementPreview {
  valid: boolean;
  mergingCoords: { row: number; col: number }[];
  pivotCoords: CellCoord[];
  willFormStar: boolean;
  willExplode: boolean;
  willHypernova: boolean;
  willDualCore: boolean;
  bestConstellationMult: number;
  willTriggerAnomaly: boolean;
  explosionCells: { row: number; col: number }[];
  pointsGained: number;
}

export function previewPlacement(
  board: Board,
  piece: CursorPiece,
  row: number,
  col: number,
  blockedCells?: BlockedCoord[],
  anomalyCell?: AnomalyCell | null,
  lockedCells?: LockedCell[],
): PlacementPreview;

export function placeTile(
  state: GameState,
  row: number,
  col: number,
  rng?: () => number,
  orientationOverride?: number,
): PlaceResult;
