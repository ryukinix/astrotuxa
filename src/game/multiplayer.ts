import type {
  CellCoord,
  GameState,
  MergingTile,
  PlacedCell,
  SupernovaEvent,
} from '../../shared/engine.mjs';

export type MultiplayerMode = 'coop' | 'comp';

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
      slot: number;
      players: RemotePlayer[];
    }
  | {
      type: 'game_start';
      code: string;
      mode: MultiplayerMode;
      slot: number;
      players: RemotePlayer[];
      gameState: GameState | null;
      turnIndex: number;
    }
  | {
      type: 'coop_state';
      gameState: GameState;
      turnIndex: number;
      lastMove: CoopLastMove;
    }
  | {
      type: 'comp_state';
      players: RemotePlayer[];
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
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}
