/**
 * Deterministic Daily Challenge seed generator, rotating Cosmic Phenomena & mutators,
 * local daily best & history persistence, server Top 10 leaderboard client, and
 * Wordle-style shareable result summary.
 */

import { Capacitor } from '@capacitor/core';
import {
  GRID_SIZE,
  STAR_VALUE,
  applyCellLocks,
  applyGravity,
  createInitialState,
  createSeededRng,
  hasAnyLegalAction,
  injectDebrisTile,
  isBlockedCell,
  isLockedCell,
  spawnGravityAnomaly,
  type AnomalyCell,
  type BlockedCoord,
  type GameState,
  type GravityDirection,
  type GravityResult,
  type PlacedCell,
  type SeededRng,
} from '../../shared/engine.mjs';
import { getPublicOrigin } from './multiplayer';
import type { StarSystem } from './starSystems';

export const OFFICIAL_URL = 'https://astrotuxa.manoel.dev';
const DAILY_EPOCH_UTC_MS = Date.UTC(2026, 11, 1); // 2026-12-01 = Day #1
const DAILY_BEST_PREFIX = 'astrotuxa_daily_best_';
const DAILY_HISTORY_KEY = 'astrotuxa_daily_history_v1';

export type DailyGravityMode = 'down' | 'rotating';

export interface DailyInitialTile {
  row: number;
  col: number;
  value: number;
}

export interface DailyModifiers {
  blockedCells?: BlockedCoord[];
  initialTiles?: DailyInitialTile[];
  gravityInterval?: number;
  gravityMode?: DailyGravityMode;
  debrisInterval?: number;
  anomalyInterval?: number;
  initialAnomaly?: boolean;
  freezeInterval?: number;
  hardMode?: boolean;
  disableHold?: boolean;
}

export interface DailyPhenomenon {
  id: string;
  icon: string;
  name: string;
  description: string;
  sectorId: StarSystem['id'];
  modifiers: DailyModifiers;
}

export interface DailyChallengeInfo {
  dateKey: string;
  dayNumber: number;
  seed: number;
  phenomenon: DailyPhenomenon;
}

export interface DailyHistoryEntry {
  dateKey: string;
  dayNumber: number;
  bestScore: number;
  supernovas: number;
  moves: number;
  updatedAt: number;
}

export interface DailyLeaderboardEntry {
  name: string;
  score: number;
  supernovas: number;
  moves: number;
  updatedAt: number;
}

export interface DailyTurnDynamicsResult {
  state: GameState;
  banner: string | null;
  bannerTone: 'super' | 'const' | 'anomaly';
  gravityResult: GravityResult | null;
  debrisInjected: PlacedCell | null;
  frozenCell: { row: number; col: number } | null;
  anomalySpawned: AnomalyCell | null;
}

const ROTATING_GRAVITY_ORDER: GravityDirection[] = ['down', 'right', 'up', 'left'];

export const GRAVITY_DIRECTION_ARROW: Record<GravityDirection, string> = {
  down: '⬇️',
  right: '➡️',
  up: '⬆️',
  left: '⬅️',
};

/**
 * Curated roster of 10 distinct Daily Cosmic Phenomena.
 * Each day selects one phenomenon deterministically (without consecutive repeats)
 * and applies deterministic board symmetry derived from the day's seed.
 */
export const DAILY_PHENOMENA: DailyPhenomenon[] = [
  {
    id: 'tidal-wave',
    icon: '🌊',
    name: 'Maré Gravitacional',
    description: 'Ondas gravitacionais puxam peças para baixo a cada 5 jogadas entre 2 crateras.',
    sectorId: 'perseus',
    modifiers: {
      gravityInterval: 5,
      gravityMode: 'down',
      blockedCells: [
        { row: 2, col: 1 },
        { row: 3, col: 4 },
      ],
      initialTiles: [
        { row: 5, col: 2, value: 5 },
        { row: 5, col: 3, value: 4 },
      ],
    },
  },
  {
    id: 'orbital-vortex',
    icon: '🌀',
    name: 'Vórtice Gravitacional',
    description: 'Ondas gravitacionais rotativas (⬇️ ➡️ ⬆️ ⬅️) a cada 5 jogadas com núcleo nível 5.',
    sectorId: 'galactic',
    modifiers: {
      gravityInterval: 5,
      gravityMode: 'rotating',
      initialTiles: [
        { row: 2, col: 2, value: 5 },
        { row: 3, col: 3, value: 5 },
      ],
    },
  },
  {
    id: 'crater-field',
    icon: '🪨',
    name: 'Campo de Crateras',
    description: '4 crateras simétricas no tabuleiro e Anomalias ×2 recorrentes a cada 7 jogadas.',
    sectorId: 'solar',
    modifiers: {
      blockedCells: [
        { row: 1, col: 1 },
        { row: 1, col: 4 },
        { row: 4, col: 1 },
        { row: 4, col: 4 },
      ],
      initialAnomaly: true,
      anomalyInterval: 7,
    },
  },
  {
    id: 'stellar-nursery',
    icon: '✨',
    name: 'Berçário Estelar',
    description: 'Comece com 1 Estrela (★) e peças altas sob leve chuva de meteoros a cada 7 jogadas.',
    sectorId: 'orion',
    modifiers: {
      debrisInterval: 7,
      initialTiles: [
        { row: 2, col: 2, value: STAR_VALUE },
        { row: 2, col: 1, value: 6 },
        { row: 3, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'meteor-shower',
    icon: '☄️',
    name: 'Chuva de Meteoros',
    description: 'Detritos caem a cada 4 jogadas, compensados por Anomalias ×2 a cada 6 jogadas.',
    sectorId: 'perseus',
    modifiers: {
      debrisInterval: 4,
      anomalyInterval: 6,
      initialTiles: [
        { row: 1, col: 2, value: 4 },
        { row: 4, col: 3, value: 4 },
      ],
    },
  },
  {
    id: 'rigid-rings',
    icon: '🪐',
    name: 'Anéis Rígidos ×2',
    description: 'Rotação travada com bônus ×2 nas duplas, 2 crateras diagonais e peças nível 5.',
    sectorId: 'orion',
    modifiers: {
      hardMode: true,
      blockedCells: [
        { row: 1, col: 4 },
        { row: 4, col: 1 },
      ],
      initialTiles: [
        { row: 2, col: 2, value: 5 },
        { row: 3, col: 3, value: 5 },
      ],
    },
  },
  {
    id: 'cryo-storm',
    icon: '❄️',
    name: 'Tempestade Criogênica',
    description: 'A cada 5 jogadas 1 peça congela por 2 turnos; Anomalias ×2 abrem para compensar.',
    sectorId: 'galactic',
    modifiers: {
      freezeInterval: 5,
      initialAnomaly: true,
      anomalyInterval: 7,
      initialTiles: [
        { row: 2, col: 1, value: 4 },
        { row: 3, col: 4, value: 4 },
      ],
    },
  },
  {
    id: 'binary-core',
    icon: '💫',
    name: 'Núcleo Binário',
    description: '2 Estrelas (★) iniciais separadas por crateras sob ondas gravitacionais a cada 6 jogadas.',
    sectorId: 'horizon',
    modifiers: {
      gravityInterval: 6,
      gravityMode: 'down',
      blockedCells: [
        { row: 2, col: 2 },
        { row: 3, col: 3 },
      ],
      initialTiles: [
        { row: 4, col: 1, value: STAR_VALUE },
        { row: 4, col: 4, value: STAR_VALUE },
      ],
    },
  },
  {
    id: 'no-orbit-drift',
    icon: '🚫',
    name: 'Deriva Sem Órbita',
    description: 'Órbita desativada, mas Anomalias ×2 abrem a cada 5 jogadas com peças iniciais altas.',
    sectorId: 'solar',
    modifiers: {
      disableHold: true,
      initialAnomaly: true,
      anomalyInterval: 5,
      initialTiles: [
        { row: 1, col: 1, value: 5 },
        { row: 2, col: 4, value: 5 },
        { row: 4, col: 2, value: 4 },
      ],
    },
  },
  {
    id: 'event-horizon',
    icon: '🕳️',
    name: 'Horizonte de Eventos',
    description: 'Crateras centrais, ondas rotativas e detritos a cada 6 jogadas com 1 Estrela (★) inicial.',
    sectorId: 'horizon',
    modifiers: {
      blockedCells: [
        { row: 2, col: 2 },
        { row: 3, col: 3 },
      ],
      gravityInterval: 6,
      gravityMode: 'rotating',
      debrisInterval: 6,
      initialTiles: [
        { row: 2, col: 3, value: STAR_VALUE },
        { row: 1, col: 3, value: 5 },
      ],
    },
  },
];

/**
 * Apply deterministic dihedral symmetry (0..7) to a 6x6 coordinate.
 * For downward-gravity templates, restrict to horizontal mirror (0..1) so bottom setups remain anchored.
 */
function transformCoord(
  row: number,
  col: number,
  symmetry: number,
  horizontalOnly: boolean,
): { row: number; col: number } {
  const max = GRID_SIZE - 1;
  if (horizontalOnly) {
    return symmetry % 2 === 1 ? { row, col: max - col } : { row, col };
  }
  const rot = symmetry & 3;
  const flip = (symmetry & 4) !== 0;
  let r = row;
  let c = col;
  for (let i = 0; i < rot; i++) {
    const nr = c;
    const nc = max - r;
    r = nr;
    c = nc;
  }
  if (flip) {
    c = max - c;
  }
  return { row: r, col: c };
}

function buildDailyPhenomenon(dayNumber: number, seed: number): DailyPhenomenon {
  const template = DAILY_PHENOMENA[(Math.max(1, dayNumber) - 1) % DAILY_PHENOMENA.length];
  const horizontalOnly = template.modifiers.gravityMode === 'down';
  const symmetry = (seed >>> 8) & 7;

  const blockedCells = template.modifiers.blockedCells?.map((cell) =>
    transformCoord(cell.row, cell.col, symmetry, horizontalOnly),
  );
  const initialTiles = template.modifiers.initialTiles?.map((tile) => {
    const pos = transformCoord(tile.row, tile.col, symmetry, horizontalOnly);
    return { row: pos.row, col: pos.col, value: tile.value };
  });

  return {
    ...template,
    modifiers: {
      ...template.modifiers,
      ...(blockedCells ? { blockedCells } : {}),
      ...(initialTiles ? { initialTiles } : {}),
    },
  };
}

/**
 * Derive a deterministic secondary RNG for daily dynamic events (anomalies, debris, freezes)
 * so piece generation order remains independent of event spawns.
 */
export function createDailyEventRng(seed: number): SeededRng {
  return createSeededRng(((seed ^ 0x9e3779b9) >>> 0) || 1);
}

/**
 * Compute deterministic daily challenge info (including today's Cosmic Phenomenon) from a Date.
 */
export function getDailyChallengeInfo(now: Date = new Date()): DailyChallengeInfo {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const dayUtcMs = Date.UTC(year, month - 1, day);
  const diffDays = Math.floor((dayUtcMs - DAILY_EPOCH_UTC_MS) / 86_400_000);
  const dayNumber = Math.max(1, diffDays + 1);

  // FNV-1a 32-bit hash of the date key for a clean, deterministic seed.
  let hash = 2166136261;
  const input = `astrotuxa-daily-${dateKey}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const seed = (hash >>> 0) || 1;
  const phenomenon = buildDailyPhenomenon(dayNumber, seed);

  return { dateKey, dayNumber, seed, phenomenon };
}

/**
 * Determine the gravity pull direction for a given move number when gravity triggers.
 */
export function getDailyGravityDirection(
  modifiers: DailyModifiers,
  moveNumber: number,
): GravityDirection {
  if (modifiers.gravityMode !== 'rotating' || !modifiers.gravityInterval) {
    return 'down';
  }
  const waveIndex = Math.max(0, Math.floor(moveNumber / modifiers.gravityInterval) - 1);
  return ROTATING_GRAVITY_ORDER[waveIndex % ROTATING_GRAVITY_ORDER.length];
}

/**
 * Telegraph the next gravitational wave direction and remaining moves for the Daily HUD.
 */
export function getNextDailyGravityInfo(
  modifiers: DailyModifiers,
  currentMoves: number,
): { direction: GravityDirection; arrow: string; movesUntil: number } | null {
  const interval = modifiers.gravityInterval;
  if (!interval || interval <= 0) return null;
  const rem = currentMoves % interval;
  const movesUntil = rem === 0 ? interval : interval - rem;
  const nextWaveMove = currentMoves + movesUntil;
  const direction = getDailyGravityDirection(modifiers, nextWaveMove);
  return {
    direction,
    arrow: GRAVITY_DIRECTION_ARROW[direction],
    movesUntil,
  };
}

/**
 * Build the deterministic initial GameState for a Daily Challenge day.
 */
export function createDailyInitialState(
  info: DailyChallengeInfo,
  pieceRng: () => number,
  eventRng?: () => number,
): GameState {
  const m = info.phenomenon.modifiers;
  const setupRng = eventRng ?? createDailyEventRng(info.seed);

  const state = createInitialState(pieceRng, {
    hardMode: Boolean(m.hardMode),
    disableHold: Boolean(m.disableHold),
    blockedCells: m.blockedCells ?? [],
  });

  if (m.initialTiles && m.initialTiles.length > 0) {
    let nextTileId = state.nextTileId;
    for (const t of m.initialTiles) {
      if (!isBlockedCell(t.row, t.col, state.blockedCells)) {
        state.board[t.row][t.col] = { id: nextTileId++, value: t.value };
      }
    }
    state.nextTileId = nextTileId;
  }

  let finalState = state;
  if (m.initialAnomaly) {
    const spawned = spawnGravityAnomaly(finalState, setupRng);
    finalState = spawned.state;
  }

  finalState.gameOver = !hasAnyLegalAction(finalState);
  return finalState;
}

/**
 * Apply all periodic Daily Challenge modifiers after a completed move.
 */
export function applyDailyTurnDynamics(
  state: GameState,
  info: DailyChallengeInfo,
  eventRng: () => number,
): DailyTurnDynamicsResult {
  const m = info.phenomenon.modifiers;
  let nextState = state;
  let gravityResult: GravityResult | null = null;
  let debrisInjected: PlacedCell | null = null;
  let frozenCell: { row: number; col: number } | null = null;
  let anomalySpawned: AnomalyCell | null = null;
  const bannerParts: string[] = [];
  let bannerTone: 'super' | 'const' | 'anomaly' = 'super';

  if (nextState.gameOver || nextState.moves <= 0) {
    return {
      state: nextState,
      banner: null,
      bannerTone,
      gravityResult,
      debrisInjected,
      frozenCell,
      anomalySpawned,
    };
  }

  // 1. Periodic Gravitational Wave (downward or rotating).
  if (m.gravityInterval && nextState.moves % m.gravityInterval === 0) {
    const dir = getDailyGravityDirection(m, nextState.moves);
    const arrow = GRAVITY_DIRECTION_ARROW[dir];
    const grav = applyGravity(nextState, dir, eventRng);
    gravityResult = grav;
    nextState = grav.state;
    if (grav.movedCount > 0) {
      bannerParts.push(
        grav.pointsGained > 0
          ? `🌊 Onda ${arrow} +${grav.pointsGained} pts!`
          : `🌊 Onda Gravitacional ${arrow}`,
      );
    }
  }

  // 2. Periodic Meteor Debris drop.
  if (!nextState.gameOver && m.debrisInterval && nextState.moves % m.debrisInterval === 0) {
    const deb = injectDebrisTile(nextState, eventRng);
    nextState = deb.state;
    if (deb.injected && deb.cell) {
      debrisInjected = deb.cell;
      bannerParts.push('☄️ Detrito Cósmico!');
    }
  }

  // 3. Periodic Cryo Freeze (locks 1 occupied cell for 2 turns; shatterable by Supernova).
  if (!nextState.gameOver && m.freezeInterval && nextState.moves % m.freezeInterval === 0) {
    const occupied: { row: number; col: number }[] = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (
          nextState.board[r][c] !== null &&
          !isBlockedCell(r, c, nextState.blockedCells) &&
          !isLockedCell(r, c, nextState.lockedCells)
        ) {
          occupied.push({ row: r, col: c });
        }
      }
    }
    if (occupied.length > 0) {
      const target = occupied[Math.floor(eventRng() * occupied.length)];
      const locked = applyCellLocks(nextState, [target], 2);
      if (locked.lockedCount > 0) {
        nextState = locked.state;
        frozenCell = target;
        bannerParts.push('❄️ Célula Congelada (2t)');
        bannerTone = 'const';
      }
    }
  }

  // 4. Periodic x2 Gravity Anomaly pulse (if none is currently active).
  if (
    !nextState.gameOver &&
    !nextState.anomalyCell &&
    m.anomalyInterval &&
    nextState.moves % m.anomalyInterval === 0
  ) {
    const anom = spawnGravityAnomaly(nextState, eventRng);
    if (anom.spawned && anom.anomalyCell) {
      nextState = anom.state;
      anomalySpawned = anom.anomalyCell;
      bannerParts.push('✨ Anomalia ×2 Aberta!');
      if (bannerParts.length === 1) bannerTone = 'anomaly';
    }
  }

  return {
    state: nextState,
    banner: bannerParts.length > 0 ? bannerParts.join(' • ') : null,
    bannerTone,
    gravityResult,
    debrisInjected,
    frozenCell,
    anomalySpawned,
  };
}

/**
 * Format compact modifier tags for the Daily HUD strip and leaderboard modal.
 * When `currentMoves` is provided, periodic dynamics show live countdowns.
 */
export function getDailyModifierTags(
  info: DailyChallengeInfo,
  currentMoves?: number,
): string[] {
  const tags: string[] = [];
  const m = info.phenomenon.modifiers;
  const countdown = (interval: number) => {
    if (currentMoves === undefined) return `/${interval}`;
    const rem = currentMoves % interval;
    return `em ${rem === 0 ? interval : interval - rem}`;
  };

  if (m.gravityInterval) {
    if (currentMoves !== undefined) {
      const next = getNextDailyGravityInfo(m, currentMoves);
      if (next) {
        tags.push(`🌊 ${next.arrow} em ${next.movesUntil}`);
      }
    } else {
      tags.push(
        m.gravityMode === 'rotating'
          ? `🌀 Onda Rotativa /${m.gravityInterval}`
          : `🌊 Gravidade ⬇️ /${m.gravityInterval}`,
      );
    }
  }
  if (m.blockedCells && m.blockedCells.length > 0) {
    tags.push(`🪨 ${m.blockedCells.length} Crateras`);
  }
  if (m.debrisInterval) {
    tags.push(`☄️ Detrito ${countdown(m.debrisInterval)}`);
  }
  if (m.freezeInterval) {
    tags.push(`❄️ Gelo ${countdown(m.freezeInterval)}`);
  }
  if (m.anomalyInterval) {
    tags.push(`✨ ×2 ${countdown(m.anomalyInterval)}`);
  }
  if (m.hardMode) {
    tags.push('🔥 Sem Girar ×2');
  }
  if (m.disableHold) {
    tags.push('🚫 Sem Órbita');
  }
  if (m.initialTiles && m.initialTiles.length > 0) {
    const hasStar = m.initialTiles.some((t) => t.value === STAR_VALUE);
    tags.push(hasStar ? '★ Inicial' : `💠 ${m.initialTiles.length} Iniciais`);
  }
  return tags;
}

export function loadDailyBest(dateKey: string): number {
  try {
    const raw = window.localStorage.getItem(`${DAILY_BEST_PREFIX}${dateKey}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveDailyBest(dateKey: string, score: number): number {
  const current = loadDailyBest(dateKey);
  const best = Math.max(current, Math.floor(score));
  try {
    window.localStorage.setItem(`${DAILY_BEST_PREFIX}${dateKey}`, String(best));
  } catch {
    // Ignore storage errors in private browsing
  }
  return best;
}

export function loadDailyHistory(): DailyHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(DAILY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && typeof e.dateKey === 'string' && typeof e.bestScore === 'number')
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  } catch {
    return [];
  }
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

/**
 * Compute consecutive Daily Challenge days played ending today (or yesterday if today not played yet).
 */
export function computeDailyStreak(history: DailyHistoryEntry[], todayDateKey: string): number {
  const played = new Set(history.filter((e) => e.bestScore > 0).map((e) => e.dateKey));
  let cursor = played.has(todayDateKey) ? todayDateKey : addDaysToDateKey(todayDateKey, -1);
  let streak = 0;
  while (played.has(cursor)) {
    streak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return streak;
}

export function recordDailyHistoryEntry(entry: {
  dateKey: string;
  dayNumber: number;
  score: number;
  supernovas: number;
  moves: number;
}): DailyHistoryEntry[] {
  const list = loadDailyHistory();
  const score = Math.max(0, Math.floor(entry.score));
  if (score <= 0) return list;

  const idx = list.findIndex((item) => item.dateKey === entry.dateKey);
  if (idx >= 0) {
    if (score >= list[idx].bestScore) {
      list[idx] = {
        dateKey: entry.dateKey,
        dayNumber: entry.dayNumber,
        bestScore: score,
        supernovas: Math.max(list[idx].supernovas, entry.supernovas),
        moves: entry.moves,
        updatedAt: Date.now(),
      };
    }
  } else {
    list.push({
      dateKey: entry.dateKey,
      dayNumber: entry.dayNumber,
      bestScore: score,
      supernovas: entry.supernovas,
      moves: entry.moves,
      updatedAt: Date.now(),
    });
  }

  list.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const trimmed = list.slice(0, 60);
  try {
    window.localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
  return trimmed;
}

export interface DailyLeaderboardResponse {
  entries: DailyLeaderboardEntry[];
  totalPlayers: number;
  selfRank: number | null;
  selfEntry: DailyLeaderboardEntry | null;
}

function getDailyApiUrl(dateKey: string, lookup?: { clientId?: string; name?: string }): string {
  const base = Capacitor.isNativePlatform() ? getPublicOrigin() : '';
  const params = new URLSearchParams();
  if (lookup?.clientId) params.set('clientId', lookup.clientId);
  if (lookup?.name) params.set('name', lookup.name);
  const qs = params.toString();
  return `${base}/api/daily/${encodeURIComponent(dateKey)}${qs ? `?${qs}` : ''}`;
}

function parseDailyResponse(data: Partial<DailyLeaderboardResponse>): DailyLeaderboardResponse {
  const entries = Array.isArray(data.entries) ? data.entries : [];
  return {
    entries,
    totalPlayers: typeof data.totalPlayers === 'number' ? data.totalPlayers : entries.length,
    selfRank: typeof data.selfRank === 'number' ? data.selfRank : null,
    selfEntry: data.selfEntry ?? null,
  };
}

export async function fetchDailyLeaderboardView(
  dateKey: string,
  lookup?: { clientId?: string; name?: string },
): Promise<DailyLeaderboardResponse> {
  try {
    const res = await fetch(getDailyApiUrl(dateKey, lookup), { cache: 'no-store' });
    if (!res.ok) return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    return parseDailyResponse((await res.json()) as Partial<DailyLeaderboardResponse>);
  } catch {
    return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
  }
}

export async function fetchDailyLeaderboard(dateKey: string): Promise<DailyLeaderboardEntry[]> {
  return (await fetchDailyLeaderboardView(dateKey)).entries;
}

export async function submitDailyScoreView(
  dateKey: string,
  payload: {
    name: string;
    score: number;
    supernovas: number;
    moves: number;
    clientId?: string;
    previousName?: string;
  },
): Promise<DailyLeaderboardResponse | null> {
  try {
    const res = await fetch(getDailyApiUrl(dateKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return parseDailyResponse((await res.json()) as Partial<DailyLeaderboardResponse>);
  } catch {
    return null;
  }
}

export async function submitDailyScore(
  dateKey: string,
  payload: {
    name: string;
    score: number;
    supernovas: number;
    moves: number;
    clientId?: string;
    previousName?: string;
  },
): Promise<DailyLeaderboardEntry[] | null> {
  const res = await submitDailyScoreView(dateKey, payload);
  return res ? res.entries : null;
}

export interface ShareSummaryParams {
  isDaily: boolean;
  hardMode?: boolean;
  dayNumber?: number;
  phenomenonLabel?: string;
  score: number;
  supernovas: number;
  moves: number;
}

/**
 * Build a compact Wordle-style shareable text summary pointing to the official URL.
 */
export function buildShareSummary({
  isDaily,
  hardMode,
  dayNumber,
  phenomenonLabel,
  score,
  supernovas,
  moves,
}: ShareSummaryParams): string {
  const dailyTitle =
    isDaily && dayNumber
      ? phenomenonLabel
        ? `AstroTuxa Diário #${dayNumber} • ${phenomenonLabel}`
        : `AstroTuxa Diário #${dayNumber}`
      : null;
  const header = dailyTitle ?? (hardMode ? 'AstroTuxa 🔥 Hard Mode' : 'AstroTuxa');
  const formattedScore = score.toLocaleString('pt-BR');
  return `${header}\n✨ ${formattedScore} pts | 💥×${supernovas} | ${moves} jogadas\n${OFFICIAL_URL}`;
}
