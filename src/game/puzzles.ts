import {
  GRID_SIZE,
  NEBULA_VALUE,
  STAR_VALUE,
  createEmptyBoard,
  type CursorPiece,
  type GameState,
  type PlaceResult,
} from '../../shared/engine.mjs';

export interface CuratedPuzzle {
  id: string;
  title: string;
  difficulty: 'Fácil' | 'Médio' | 'Difícil';
  objective: string;
  maxMoves: number;
  hardMode?: boolean;
  tiles: Array<{ row: number; col: number; value: number }>;
  pieces: CursorPiece[];
  checkWin: (state: GameState, lastResult: PlaceResult) => boolean;
}

const single = (v: number): CursorPiece => ({ kind: 'single', values: [v], orientation: 0 });
const dbl = (a: number, b: number, orientation = 0): CursorPiece => ({
  kind: 'double',
  values: [a, b],
  orientation,
});

export const CURATED_PUZZLES: CuratedPuzzle[] = [
  {
    id: 'p1-first-fusion',
    title: '1. Primeira Fusão',
    difficulty: 'Fácil',
    objective: 'Alinhe 3 peças iguais em 1 jogada para criar um nível 2.',
    maxMoves: 1,
    tiles: [
      { row: 2, col: 1, value: 1 },
      { row: 2, col: 2, value: 1 },
    ],
    pieces: [single(1)],
    checkWin: (st) => st.board.some((r) => r.some((c) => c && c.value >= 2)),
  },
  {
    id: 'p2-cosmic-cross',
    title: '2. Cruz Cósmica (×2)',
    difficulty: 'Fácil',
    objective: 'Forme uma Constelação em Cruz (5 peças) em 1 jogada.',
    maxMoves: 1,
    tiles: [
      { row: 1, col: 2, value: 2 },
      { row: 3, col: 2, value: 2 },
      { row: 2, col: 1, value: 2 },
      { row: 2, col: 3, value: 2 },
    ],
    pieces: [single(2)],
    checkWin: (_st, res) => res.constellations.some((c) => c.multiplier >= 2),
  },
  {
    id: 'p3-forge-star',
    title: '3. Forja de Estrela',
    difficulty: 'Fácil',
    objective: 'Crie uma Estrela (★) em 1 jogada usando uma peça dupla.',
    maxMoves: 1,
    tiles: [
      { row: 2, col: 1, value: 6 },
      { row: 3, col: 1, value: 6 },
    ],
    pieces: [dbl(6, 1, 0)],
    checkWin: (_st, res) => res.starsCreated >= 1,
  },
  {
    id: 'p4-supernova-one',
    title: '4. Supernova em 1 Jogada',
    difficulty: 'Médio',
    objective: 'Forje uma ★ ao lado de outra ★ para detonar uma Supernova 3×3!',
    maxMoves: 1,
    tiles: [
      { row: 2, col: 1, value: 6 },
      { row: 2, col: 2, value: 6 },
      { row: 1, col: 3, value: STAR_VALUE },
      { row: 3, col: 2, value: 4 },
      { row: 3, col: 3, value: 5 },
    ],
    pieces: [single(6)],
    checkWin: (st) => st.supernovas >= 1,
  },
  {
    id: 'p5-chain-combo',
    title: '5. Reação em Cadeia ×3',
    difficulty: 'Médio',
    objective: 'Dispare um Combo ×3 em 1 única jogada para desbloquear uma Nebulosa!',
    maxMoves: 1,
    tiles: [
      { row: 2, col: 0, value: 1 },
      { row: 2, col: 1, value: 1 },
      { row: 0, col: 2, value: 2 },
      { row: 1, col: 2, value: 2 },
      { row: 3, col: 2, value: 3 },
      { row: 4, col: 2, value: 3 },
    ],
    pieces: [single(1)],
    checkWin: (_st, res) => res.chainCount >= 3,
  },
  {
    id: 'p6-nebula-strike',
    title: '6. Golpe de Nebulosa',
    difficulty: 'Médio',
    objective: 'Use a Nebulosa Curinga (✦) para detonar a Supernova 3×3.',
    maxMoves: 1,
    tiles: [
      { row: 2, col: 2, value: STAR_VALUE },
      { row: 2, col: 3, value: 5 },
      { row: 1, col: 2, value: 4 },
      { row: 3, col: 2, value: 3 },
    ],
    pieces: [single(NEBULA_VALUE)],
    checkWin: (st) => st.supernovas >= 1,
  },
  {
    id: 'p7-hard-precision',
    title: '7. Precisão Hard Mode',
    difficulty: 'Difícil',
    objective: 'Sem girar peças! Faça 24+ pontos em 1 jogada com peça dupla travada.',
    maxMoves: 1,
    hardMode: true,
    tiles: [
      { row: 2, col: 1, value: 3 },
      { row: 2, col: 2, value: 3 },
      { row: 3, col: 3, value: 2 },
      { row: 4, col: 3, value: 2 },
    ],
    pieces: [dbl(3, 2, 0)],
    checkWin: (st) => st.score >= 24,
  },
  {
    id: 'p8-two-step-nova',
    title: '8. Supernova em 2 Passos',
    difficulty: 'Difícil',
    objective: 'Prepare o pivô na 1ª jogada e detone uma Supernova na 2ª jogada.',
    maxMoves: 2,
    tiles: [
      { row: 1, col: 2, value: 5 },
      { row: 2, col: 1, value: 5 },
      { row: 2, col: 3, value: 6 },
      { row: 2, col: 4, value: 6 },
      { row: 1, col: 3, value: STAR_VALUE },
    ],
    pieces: [single(5), single(6)],
    checkWin: (st) => st.supernovas >= 1,
  },
];

export function createPuzzleInitialState(puzzle: CuratedPuzzle): GameState {
  const board = createEmptyBoard();
  let nextTileId = 1;
  for (const t of puzzle.tiles) {
    if (t.row >= 0 && t.row < GRID_SIZE && t.col >= 0 && t.col < GRID_SIZE) {
      board[t.row][t.col] = { id: nextTileId++, value: t.value };
    }
  }
  const currentPiece = puzzle.pieces[0] ?? single(1);
  const nextPiece = puzzle.pieces[1] ?? single(1);

  return {
    board,
    currentPiece,
    nextPiece,
    heldPiece: null,
    holdUsedThisTurn: true, // disable Orbit inside curated puzzles so move sequence stays exact
    blackHoleCharges: 0,
    hardMode: Boolean(puzzle.hardMode),
    score: 0,
    moves: 0,
    supernovas: 0,
    gameOver: false,
    nextTileId,
  };
}
