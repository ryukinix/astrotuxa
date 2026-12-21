import { Capacitor } from '@capacitor/core';
import {
  GRID_SIZE,
  type Board,
  type CellCoord,
  type GameState,
  type MergingTile,
  type PlacedCell,
  type SupernovaEvent,
} from '../../shared/engine.mjs';

const DEFAULT_PUBLIC_ORIGIN = 'https://astrotuxa.manoel.dev';
const DEFAULT_NATIVE_WS_URL = 'wss://astrotuxa.manoel.dev/ws';

export type MultiplayerMode = 'coop' | 'comp';
export type CompFormat = 'survival' | 'blitz';
export type BoardSnapshot = (number | null)[][];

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
  starsCreated: number;
  chainCount?: number;
}

export type ServerMessage =
  | {
      type: 'room_created';
      code: string;
      mode: MultiplayerMode;
      compFormat?: CompFormat;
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
