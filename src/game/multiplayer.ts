import { Capacitor } from '@capacitor/core';
import {
  GRID_SIZE,
  applyCellLocks,
  applyGravityDown,
  applyOrbitLock,
  getConstellationLockTurns,
  injectDebrisTile,
  type Board,
  type CellCoord,
  type CompAttackOptions,
  type ConstellationEvent,
  type GameState,
  type GravityResult,
  type LockedCell,
  type MergingTile,
  type PlaceResult,
  type PlacedCell,
  type SupernovaEvent,
} from '../../shared/engine.mjs';

const DEFAULT_PUBLIC_ORIGIN = 'https://astrotuxa.manoel.dev';
const DEFAULT_NATIVE_WS_URL = 'wss://astrotuxa.manoel.dev/ws';

export type MultiplayerMode = 'coop' | 'comp';
export type CompFormat = 'survival' | 'blitz';
export type BoardSnapshot = (number | null)[][];

export interface RemoteMoveFx {
  seq: number;
  placedCells: PlacedCell[];
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  explosions: SupernovaEvent[];
  constellations: ConstellationEvent[];
  pointsGained: number;
  starsCreated: number;
  chainCount: number;
}

export interface RemotePlayer {
  slot: number;
  name: string;
  score: number;
  supernovas: number;
  moves: number;
  gameOver: boolean;
  connected?: boolean;
  lastEvent: string | null;
  board?: BoardSnapshot | null;
  lockedCells?: LockedCell[];
  lastFx?: RemoteMoveFx | null;
}

export function serializeBoard(board: Board): BoardSnapshot {
  return board.map((row) => row.map((cell) => (cell ? cell.value : null)));
}

export function deserializeBoard(snapshot?: BoardSnapshot | null): Board {
  const board: Board = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    const row: Board[number] = [];
    const srcRow = Array.isArray(snapshot) ? snapshot[r] : null;
    for (let c = 0; c < GRID_SIZE; c++) {
      const val = Array.isArray(srcRow) ? srcRow[c] : null;
      row.push(typeof val === 'number' && val >= 1 ? { id: r * GRID_SIZE + c + 1, value: val } : null);
    }
    board.push(row);
  }
  return board;
}

export interface CoopLastMove {
  bySlot: number;
  byName: string;
  placedCells: PlacedCell[];
  pointsGained: number;
  mergePoints: number;
  explosionPoints: number;
  mergedCells: CellCoord[];
  mergingTiles?: MergingTile[];
  explosions: SupernovaEvent[];
  constellations?: ConstellationEvent[];
  starsCreated: number;
  chainCount?: number;
}

export type CompAttackPayload =
  | { kind: 'debris'; count: number }
  | { kind: 'lock'; cells: { row: number; col: number }[]; turns: number }
  | { kind: 'gravity'; debrisCount: number }
  | { kind: 'orbit_lock'; turns: number };

export type ServerMessage =
  | {
      type: 'room_created';
      code: string;
      mode: MultiplayerMode;
      compFormat?: CompFormat;
      compAttacks?: CompAttackOptions;
      hardMode?: boolean;
      slot: number;
      reconnectToken?: string;
      players: RemotePlayer[];
    }
  | {
      type: 'game_start';
      code: string;
      mode: MultiplayerMode;
      compFormat?: CompFormat;
      compAttacks?: CompAttackOptions;
      hardMode?: boolean;
      seed?: number | null;
      endsAt?: number | null;
      slot: number;
      reconnectToken?: string;
      players: RemotePlayer[];
      gameState: GameState | null;
      turnIndex: number;
      spectatorCount?: number;
    }
  | {
      type: 'rejoin_ok';
      code: string;
      mode: MultiplayerMode;
      compFormat?: CompFormat;
      compAttacks?: CompAttackOptions;
      hardMode?: boolean;
      seed?: number | null;
      endsAt?: number | null;
      slot: number;
      started: boolean;
      reconnectToken?: string;
      players: RemotePlayer[];
      gameState: GameState | null;
      turnIndex: number;
      spectatorCount?: number;
    }
  | {
      type: 'rejoin_failed';
      message: string;
    }
  | {
      type: 'peer_disconnected';
      slot: number;
      name: string;
      graceMs?: number;
      players: RemotePlayer[];
    }
  | {
      type: 'peer_reconnected';
      slot: number;
      name: string;
      players: RemotePlayer[];
    }
  | {
      type: 'pong';
      ts?: number;
    }
  | {
      type: 'spectator_join';
      code: string;
      mode: MultiplayerMode;
      compFormat?: CompFormat;
      compAttacks?: CompAttackOptions;
      hardMode?: boolean;
      endsAt?: number | null;
      players: RemotePlayer[];
      gameState: GameState | null;
      turnIndex: number;
      spectatorCount: number;
    }
  | {
      type: 'spectator_count';
      count: number;
    }
  | {
      type: 'coop_state';
      gameState: GameState;
      turnIndex: number;
      lastMove?: CoopLastMove;
    }
  | {
      type: 'comp_state';
      players: RemotePlayer[];
    }
  | {
      type: 'comp_disruption';
      fromName: string;
    }
  | {
      type: 'comp_attack';
      fromName: string;
      attack: CompAttackPayload;
    }
  | {
      type: 'peer_left';
      name: string;
      players: RemotePlayer[];
    }
  | {
      type: 'error';
      message: string;
    };

export function getWebSocketUrl(): string {
  const configured = import.meta.env.VITE_WS_URL?.trim();
  if (configured) return configured;
  if (Capacitor.isNativePlatform()) return DEFAULT_NATIVE_WS_URL;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function getPublicOrigin(): string {
  const configured = import.meta.env.VITE_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (Capacitor.isNativePlatform()) return DEFAULT_PUBLIC_ORIGIN;
  return `${window.location.origin}${window.location.pathname.replace(/\/+$/, '')}`;
}

/**
 * Compute all competitive attacks triggered by a single move according to the room's enabled attack options.
 */
export function buildOutgoingCompAttacks(
  result: PlaceResult,
  config: CompAttackOptions,
): CompAttackPayload[] {
  const attacks: CompAttackPayload[] = [];

  for (const exp of result.explosions) {
    if (exp.isHypernova) {
      if (config.hypernovaGravity) {
        attacks.push({ kind: 'gravity', debrisCount: 2 });
      }
    } else if (config.supernovaDebris) {
      attacks.push({ kind: 'debris', count: 1 });
    }
  }

  if (config.constellationLock && result.constellations.length > 0) {
    for (const c of result.constellations) {
      if (c.cells.length >= 4) {
        attacks.push({
          kind: 'lock',
          cells: [{ row: c.pivot.row, col: c.pivot.col }],
          turns: getConstellationLockTurns(c.cells.length),
        });
      }
    }
  }

  if (
    config.overdriveOrbitLock &&
    result.mergeStreak >= 5 &&
    (result.mergeStreak === 5 || (result.mergeStreak - 5) % 3 === 0)
  ) {
    attacks.push({ kind: 'orbit_lock', turns: 2 });
  }

  return attacks;
}

/**
 * Apply an incoming competitive attack to a player's local `GameState` and return UI feedback copy.
 */
export function applyIncomingCompAttack(
  state: GameState,
  attack: CompAttackPayload,
  rng: () => number,
): {
  state: GameState;
  changed: boolean;
  eventLabel: string;
  formatBanner: (fromName: string) => string;
  gravityResult?: GravityResult;
} {
  if (attack.kind === 'debris') {
    let next = state;
    let count = 0;
    for (let i = 0; i < attack.count; i++) {
      const res = injectDebrisTile(next, rng);
      if (res.injected) {
        next = res.state;
        count += 1;
      }
    }
    return {
      state: next,
      changed: count > 0,
      eventLabel: count > 1 ? `Recebeu ${count} detritos!` : 'Recebeu detrito!',
      formatBanner: (fromName) =>
        `☄️ Supernova de ${fromName}! +${count} ${count > 1 ? 'detritos' : 'detrito'}`,
    };
  }

  if (attack.kind === 'lock') {
    const res = applyCellLocks(state, attack.cells, attack.turns);
    return {
      state: res.state,
      changed: res.lockedCount > 0,
      eventLabel:
        res.lockedCount === 1
          ? `Posição travada (${attack.turns}t)!`
          : `${res.lockedCount} cél. travadas!`,
      formatBanner: (fromName) =>
        res.lockedCount === 1
          ? `🔒 Constelação de ${fromName}! Posição travada (${attack.turns}t)`
          : `🔒 Constelação de ${fromName}! ${res.lockedCount} células travadas (${attack.turns}t)`,
    };
  }

  if (attack.kind === 'gravity') {
    let next = state;
    let debrisAdded = 0;
    for (let i = 0; i < attack.debrisCount; i++) {
      const res = injectDebrisTile(next, rng);
      if (res.injected) {
        next = res.state;
        debrisAdded += 1;
      }
    }
    const grav = applyGravityDown(next, rng);
    next = grav.state;
    return {
      state: next,
      changed: debrisAdded > 0 || grav.movedCount > 0,
      eventLabel: 'Pulso Gravitacional!',
      formatBanner: (fromName) =>
        `🌌 Hypernova de ${fromName}! Pulso Gravitacional${debrisAdded > 0 ? ` +${debrisAdded} detritos` : ''}`,
      gravityResult: grav,
    };
  }

  // orbit_lock
  const res = applyOrbitLock(state, attack.turns);
  return {
    state: res.state,
    changed: res.locked,
    eventLabel: `Órbita travada (${attack.turns}t)!`,
    formatBanner: (fromName) =>
      `⚡ Overdrive de ${fromName}! Órbita travada por ${attack.turns} turnos`,
  };
}
