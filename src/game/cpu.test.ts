import { describe, it, expect } from 'vitest';
import {
  STAR_VALUE,
  createEmptyBoard,
  createInitialState,
  createSeededRng,
  placeTile,
  type GameState,
} from '../../shared/engine.mjs';
import { chooseCpuAction } from './cpu';

describe('AstroTuxa CPU heuristic AI', () => {
  it('chooses the Supernova 3x3 placement when available', () => {
    const board = createEmptyBoard();
    board[2][1] = { id: 1, value: 6 };
    board[2][2] = { id: 2, value: 6 };
    board[1][3] = { id: 3, value: STAR_VALUE };
    const state: GameState = {
      board,
      currentPiece: { kind: 'single', values: [6], orientation: 0 },
      nextPiece: { kind: 'single', values: [1], orientation: 0 },
      heldPiece: null,
      holdUsedThisTurn: false,
      blackHoleCharges: 0,
      hardMode: false,
      score: 0,
      moves: 3,
      supernovas: 0,
      gameOver: false,
      nextTileId: 4,
    };

    const action = chooseCpuAction(state, 'hard', () => 0.1);
    expect(action.type).toBe('place');
    if (action.type === 'place') {
      const res = placeTile(state, action.row, action.col, () => 0.5, action.orientation);
      expect(res.explosions.length).toBe(1);
    }
  });

  it('plays valid moves on a fresh seeded game without crashing', () => {
    const rng = createSeededRng(12345);
    let state = createInitialState(rng);
    for (let i = 0; i < 12 && !state.gameOver; i++) {
      const action = chooseCpuAction(state, 'medium', rng);
      expect(action.type).not.toBe('none');
      if (action.type === 'place') {
        const res = placeTile(state, action.row, action.col, rng, action.orientation);
        expect(res.placed).toBe(true);
        state = res.state;
      }
    }
    expect(state.moves).toBeGreaterThan(0);
  });
});
