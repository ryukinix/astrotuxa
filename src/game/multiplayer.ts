import { Capacitor } from '@capacitor/core';
import type {
  CellCoord,
  GameState,
  MergingTile,
  PlacedCell,
  SupernovaEvent,
} from '../../shared/engine.mjs';

const DEFAULT_PUBLIC_ORIGIN = 'https://astrotuxa.manoel.dev';
const DEFAULT_NATIVE_WS_URL = 'wss://astrotuxa.manoel.dev/ws';

export type MultiplayerMode = 'coop' | 'comp';
export type CompFormat = 'survival' | 'blitz';

export interface RemotePlayer {
  slot: number;
  name: string;
  score: number;
  supernovas: number;
  moves: number;
  gameOver: boolean;
  lastEvent: string | null;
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
      players: RemotePlayer[];
      gameState: GameState | null;
      turnIndex: number;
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
