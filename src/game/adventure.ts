import {
  STAR_VALUE,
  createInitialState,
  createSeededRng,
  type BlockedCoord,
  type CellCoord,
  type ConstellationEvent,
  type GameState,
} from '../../shared/engine.mjs';
import type { StarSystem } from './starSystems';
import type { AdventureProgressMap } from './storage';

export type AdventureObjective =
  | { type: 'score'; target: number }
  | { type: 'createTileCount'; tileValue: number; target: number }
  | { type: 'constellations'; target: number }
  | { type: 'starsCreated'; target: number }
  | { type: 'supernovas'; target: number }
  | { type: 'all'; objectives: AdventureObjective[] };

export interface AdventureModifiers {
  blockedCells?: BlockedCoord[];
  hardMode?: boolean;
  disableHold?: boolean;
  debrisInterval?: number;
  gravityInterval?: number;
  initialTiles?: Array<{ row: number; col: number; value: number }>;
}

export interface AdventureStage {
  id: string;
  index: number;
  icon: string;
  name: string;
  zone: string;
  sectorId: StarSystem['id'];
  subtitle: string;
  objectiveSummary: string;
  maxMoves: number | null;
  seed: number;
  objective: AdventureObjective;
  modifiers: AdventureModifiers;
}

export interface AdventureMetrics {
  constellationsFormed: number;
  starsCreated: number;
  tilesCreatedByValue: Record<number, number>;
}

export interface ObjectiveEvaluation {
  completed: boolean;
  current: number;
  target: number;
  progressRatio: number;
  label: string;
}

export const ADVENTURE_STAGES: AdventureStage[] = [
  {
    id: 'earth',
    index: 0,
    icon: '🌍',
    name: 'Terra',
    zone: 'Sistema Solar Interior',
    sectorId: 'solar',
    subtitle: 'Primeiro lançamento em órbita baixa.',
    objectiveSummary: 'Atinja 200 pontos',
    maxMoves: null,
    seed: 10101,
    objective: { type: 'score', target: 200 },
    modifiers: {},
  },
  {
    id: 'moon',
    index: 1,
    icon: '🌙',
    name: 'Lua',
    zone: 'Sistema Solar Interior',
    sectorId: 'solar',
    subtitle: 'Desvie das crateras lunares fixas no tabuleiro.',
    objectiveSummary: 'Crie 2 peças nível 5',
    maxMoves: 30,
    seed: 20202,
    objective: { type: 'createTileCount', tileValue: 5, target: 2 },
    modifiers: {
      blockedCells: [
        { row: 2, col: 2 },
        { row: 3, col: 3 },
      ],
    },
  },
  {
    id: 'mars',
    index: 2,
    icon: '🔴',
    name: 'Marte',
    zone: 'Sistema Solar Interior',
    sectorId: 'solar',
    subtitle: 'Tempestades de poeira derrubam detritos a cada 4 jogadas.',
    objectiveSummary: 'Forme 2 Constelações (4+ peças)',
    maxMoves: 26,
    seed: 30303,
    objective: { type: 'constellations', target: 2 },
    modifiers: {
      debrisInterval: 4,
    },
  },
  {
    id: 'saturn',
    index: 3,
    icon: '🪐',
    name: 'Saturno',
    zone: 'Gigantes & Anéis',
    sectorId: 'orion',
    subtitle: 'Anéis rígidos travam a rotação, mas duplas valem ×2.',
    objectiveSummary: 'Atinja 260 pontos',
    maxMoves: 36,
    seed: 40404,
    objective: { type: 'score', target: 260 },
    modifiers: {
      hardMode: true,
    },
  },
  {
    id: 'jupiter',
    index: 4,
    icon: '🟠',
    name: 'Júpiter',
    zone: 'Gigantes & Anéis',
    sectorId: 'orion',
    subtitle: 'A Grande Mancha bloqueia um quadrante 2×2 e trava a Órbita.',
    objectiveSummary: 'Forje 1 Estrela (★)',
    maxMoves: 30,
    seed: 50505,
    objective: { type: 'starsCreated', target: 1 },
    modifiers: {
      blockedCells: [
        { row: 0, col: 4 },
        { row: 0, col: 5 },
        { row: 1, col: 4 },
        { row: 1, col: 5 },
      ],
      disableHold: true,
      initialTiles: [
        { row: 3, col: 1, value: 5 },
        { row: 3, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'orion-nebula',
    index: 5,
    icon: '✨',
    name: 'Nebulosa de Órion',
    zone: 'Berçários Estelares',
    sectorId: 'orion',
    subtitle: 'Berçário quente: comece com 1 Estrela (★) e gás pronto para colidir.',
    objectiveSummary: 'Detone 1 Supernova 3×3',
    maxMoves: 34,
    seed: 60606,
    objective: { type: 'supernovas', target: 1 },
    modifiers: {
      initialTiles: [
        { row: 2, col: 2, value: STAR_VALUE },
        { row: 2, col: 1, value: 6 },
        { row: 3, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'crab-nebula',
    index: 6,
    icon: '🦀',
    name: 'Nebulosa do Caranguejo',
    zone: 'Berçários Estelares',
    sectorId: 'perseus',
    subtitle: 'Pulso de pulsar: gravidade puxa peças para baixo a cada 5 jogadas.',
    objectiveSummary: '1 Supernova e 280 pontos',
    maxMoves: 44,
    seed: 70707,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 1 },
        { type: 'score', target: 280 },
      ],
    },
    modifiers: {
      gravityInterval: 5,
      initialTiles: [
        { row: 4, col: 2, value: STAR_VALUE },
        { row: 4, col: 3, value: 6 },
        { row: 5, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'milky-way',
    index: 7,
    icon: '🌌',
    name: 'Via Láctea',
    zone: 'Espaço Profundo',
    sectorId: 'galactic',
    subtitle: 'Crateras diagonais e pulso gravitacional a cada 6 jogadas.',
    objectiveSummary: 'Atinja 280 pontos',
    maxMoves: 46,
    seed: 80808,
    objective: { type: 'score', target: 280 },
    modifiers: {
      blockedCells: [
        { row: 1, col: 1 },
        { row: 4, col: 4 },
      ],
      gravityInterval: 6,
      initialTiles: [
        { row: 2, col: 2, value: 6 },
        { row: 2, col: 3, value: 6 },
      ],
    },
  },
  {
    id: 'andromeda',
    index: 8,
    icon: '🌀',
    name: 'Andrômeda',
    zone: 'Espaço Profundo',
    sectorId: 'galactic',
    subtitle: 'Colisão galáctica: Hard Mode (×2) com chuva de detritos.',
    objectiveSummary: '1 Supernova e 360 pontos',
    maxMoves: 48,
    seed: 90909,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 1 },
        { type: 'score', target: 360 },
      ],
    },
    modifiers: {
      hardMode: true,
      debrisInterval: 5,
      initialTiles: [
        { row: 2, col: 3, value: STAR_VALUE },
        { row: 2, col: 2, value: 6 },
        { row: 3, col: 2, value: 6 },
      ],
    },
  },
  {
    id: 'sagittarius-a',
    index: 9,
    icon: '🕳️',
    name: 'Sagitário A*',
    zone: 'Espaço Profundo',
    sectorId: 'horizon',
    subtitle: 'Horizonte de eventos: núcleo bloqueado, gravidade e detritos.',
    objectiveSummary: '1 Supernova e 340 pontos',
    maxMoves: 52,
    seed: 101010,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 1 },
        { type: 'score', target: 340 },
      ],
    },
    modifiers: {
      blockedCells: [
        { row: 2, col: 2 },
        { row: 3, col: 3 },
      ],
      gravityInterval: 6,
      debrisInterval: 6,
      initialTiles: [
        { row: 2, col: 3, value: STAR_VALUE },
        { row: 1, col: 3, value: 6 },
        { row: 1, col: 2, value: 6 },
        { row: 3, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'proxima-centauri',
    index: 10,
    icon: '☀️',
    name: 'Próxima Centauri',
    zone: 'Rota das Supergigantes',
    sectorId: 'orion',
    subtitle: 'Erupções da anã vermelha lançam detritos e crateras laterais.',
    objectiveSummary: '3 Constelações e 240 pontos',
    maxMoves: 44,
    seed: 111111,
    objective: {
      type: 'all',
      objectives: [
        { type: 'constellations', target: 3 },
        { type: 'score', target: 240 },
      ],
    },
    modifiers: {
      blockedCells: [
        { row: 2, col: 0 },
        { row: 3, col: 5 },
      ],
      debrisInterval: 5,
      initialTiles: [
        { row: 2, col: 2, value: 5 },
        { row: 3, col: 2, value: 5 },
      ],
    },
  },
  {
    id: 'sirius',
    index: 11,
    icon: '💎',
    name: 'Sirius',
    zone: 'Rota das Supergigantes',
    sectorId: 'perseus',
    subtitle: 'Sistema binário: Hard Mode (×2) sob pulso gravitacional.',
    objectiveSummary: 'Forje 2 Estrelas (★)',
    maxMoves: 48,
    seed: 121212,
    objective: { type: 'starsCreated', target: 2 },
    modifiers: {
      hardMode: true,
      gravityInterval: 5,
      initialTiles: [
        { row: 4, col: 1, value: 5 },
        { row: 4, col: 2, value: 5 },
        { row: 5, col: 1, value: 6 },
      ],
    },
  },
  {
    id: 'rigel',
    index: 12,
    icon: '🔷',
    name: 'Rigel',
    zone: 'Rota das Supergigantes',
    sectorId: 'galactic',
    subtitle: 'Vento estelar da supergigante azul trava a Órbita e puxa peças.',
    objectiveSummary: '1 Supernova e 320 pontos',
    maxMoves: 52,
    seed: 131313,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 1 },
        { type: 'score', target: 320 },
      ],
    },
    modifiers: {
      disableHold: true,
      gravityInterval: 5,
      initialTiles: [
        { row: 4, col: 3, value: STAR_VALUE },
        { row: 5, col: 3, value: 6 },
        { row: 4, col: 2, value: 6 },
      ],
    },
  },
  {
    id: 'betelgeuse',
    index: 13,
    icon: '🔥',
    name: 'Betelgeuse',
    zone: 'Rota das Supergigantes',
    sectorId: 'horizon',
    subtitle: 'Supergigante pulsante: Hard Mode (×2), detritos e manchas solares.',
    objectiveSummary: '1 Supernova e 520 pontos',
    maxMoves: 54,
    seed: 141414,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 1 },
        { type: 'score', target: 520 },
      ],
    },
    modifiers: {
      hardMode: true,
      debrisInterval: 5,
      blockedCells: [
        { row: 1, col: 4 },
        { row: 4, col: 1 },
      ],
      initialTiles: [
        { row: 2, col: 2, value: STAR_VALUE },
        { row: 2, col: 3, value: 6 },
        { row: 3, col: 2, value: 6 },
        { row: 4, col: 3, value: STAR_VALUE },
      ],
    },
  },
  {
    id: 'antares',
    index: 14,
    icon: '❤️‍🔥',
    name: 'Antares',
    zone: 'Rota das Supergigantes',
    sectorId: 'horizon',
    subtitle: 'Coração do Escorpião: o desafio final das supergigantes.',
    objectiveSummary: '2 Supernovas e 2.000 pontos',
    maxMoves: null,
    seed: 151515,
    objective: {
      type: 'all',
      objectives: [
        { type: 'supernovas', target: 2 },
        { type: 'score', target: 2000 },
      ],
    },
    modifiers: {
      blockedCells: [
        { row: 1, col: 1 },
        { row: 1, col: 4 },
        { row: 4, col: 1 },
        { row: 4, col: 4 },
      ],
      gravityInterval: 6,
      debrisInterval: 6,
      initialTiles: [
        { row: 0, col: 2, value: STAR_VALUE },
        { row: 0, col: 3, value: 6 },
        { row: 1, col: 3, value: 6 },
        { row: 5, col: 3, value: STAR_VALUE },
        { row: 5, col: 2, value: 6 },
        { row: 4, col: 2, value: 6 },
      ],
    },
  },
];

export function createInitialAdventureMetrics(): AdventureMetrics {
  return {
    constellationsFormed: 0,
    starsCreated: 0,
    tilesCreatedByValue: {},
  };
}

export function updateAdventureMetrics(
  prev: AdventureMetrics,
  delta: {
    constellations: ConstellationEvent[];
    starsCreated: number;
    mergedCells: CellCoord[];
  },
): AdventureMetrics {
  const nextTiles = { ...prev.tilesCreatedByValue };
  for (const m of delta.mergedCells) {
    nextTiles[m.value] = (nextTiles[m.value] ?? 0) + 1;
  }
  return {
    constellationsFormed: prev.constellationsFormed + delta.constellations.length,
    starsCreated: prev.starsCreated + delta.starsCreated,
    tilesCreatedByValue: nextTiles,
  };
}

export function createAdventureInitialState(
  stage: AdventureStage,
  seedOverride?: number,
): GameState {
  const rng = createSeededRng(seedOverride ?? stage.seed);
  const state = createInitialState(rng, {
    hardMode: Boolean(stage.modifiers.hardMode),
    disableHold: Boolean(stage.modifiers.disableHold),
    blockedCells: stage.modifiers.blockedCells ?? [],
  });

  let nextTileId = state.nextTileId;
  if (stage.modifiers.initialTiles && stage.modifiers.initialTiles.length > 0) {
    for (const t of stage.modifiers.initialTiles) {
      state.board[t.row][t.col] = { id: nextTileId++, value: t.value };
    }
    state.nextTileId = nextTileId;
  }

  return state;
}

export function evaluateStageObjective(
  obj: AdventureObjective,
  state: GameState,
  metrics: AdventureMetrics,
): ObjectiveEvaluation {
  switch (obj.type) {
    case 'score': {
      const current = state.score;
      const ratio = Math.min(1, current / Math.max(1, obj.target));
      return {
        completed: current >= obj.target,
        current,
        target: obj.target,
        progressRatio: ratio,
        label: `${current.toLocaleString('pt-BR')} / ${obj.target.toLocaleString('pt-BR')} pts`,
      };
    }
    case 'createTileCount': {
      const current = metrics.tilesCreatedByValue[obj.tileValue] ?? 0;
      const ratio = Math.min(1, current / Math.max(1, obj.target));
      return {
        completed: current >= obj.target,
        current,
        target: obj.target,
        progressRatio: ratio,
        label: `${current}/${obj.target} peças nível ${obj.tileValue}`,
      };
    }
    case 'constellations': {
      const current = metrics.constellationsFormed;
      const ratio = Math.min(1, current / Math.max(1, obj.target));
      return {
        completed: current >= obj.target,
        current,
        target: obj.target,
        progressRatio: ratio,
        label: `${current}/${obj.target} Constelações`,
      };
    }
    case 'starsCreated': {
      const current = metrics.starsCreated;
      const ratio = Math.min(1, current / Math.max(1, obj.target));
      return {
        completed: current >= obj.target,
        current,
        target: obj.target,
        progressRatio: ratio,
        label: `${current}/${obj.target} ★ forjada${obj.target > 1 ? 's' : ''}`,
      };
    }
    case 'supernovas': {
      const current = state.supernovas;
      const ratio = Math.min(1, current / Math.max(1, obj.target));
      return {
        completed: current >= obj.target,
        current,
        target: obj.target,
        progressRatio: ratio,
        label: `${current}/${obj.target} Supernova${obj.target > 1 ? 's' : ''}`,
      };
    }
    case 'all': {
      const results = obj.objectives.map((sub) => evaluateStageObjective(sub, state, metrics));
      const completed = results.every((r) => r.completed);
      const progressRatio =
        results.reduce((acc, r) => acc + r.progressRatio, 0) / Math.max(1, results.length);
      return {
        completed,
        current: results.filter((r) => r.completed).length,
        target: results.length,
        progressRatio,
        label: results.map((r) => r.label).join(' • '),
      };
    }
  }
}

export function computeStageStars(
  stage: AdventureStage,
  result: { moves: number; score: number },
): number {
  if (stage.maxMoves && stage.maxMoves > 0) {
    const remainingRatio = (stage.maxMoves - result.moves) / stage.maxMoves;
    if (remainingRatio >= 0.4) return 3;
    if (remainingRatio >= 0.2) return 2;
    return 1;
  }
  const targetScore = stage.objective.type === 'score' ? stage.objective.target : 250;
  if (result.score >= targetScore * 1.5) return 3;
  if (result.score >= targetScore * 1.2) return 2;
  return 1;
}

export function isStageUnlocked(stageIndex: number, progress: AdventureProgressMap): boolean {
  if (stageIndex <= 0) return true;
  const prevStage = ADVENTURE_STAGES[stageIndex - 1];
  if (!prevStage) return false;
  return Boolean(progress[prevStage.id]?.completed);
}

export function getStageModifierTags(stage: AdventureStage): string[] {
  const tags: string[] = [];
  const m = stage.modifiers;
  if (m.blockedCells && m.blockedCells.length > 0) {
    tags.push(`🪨 ${m.blockedCells.length} Crateras`);
  }
  if (m.debrisInterval) {
    tags.push(`☄️ Detrito /${m.debrisInterval}`);
  }
  if (m.gravityInterval) {
    tags.push(`⬇️ Gravidade /${m.gravityInterval}`);
  }
  if (m.hardMode) {
    tags.push('🔥 Sem Girar ×2');
  }
  if (m.disableHold) {
    tags.push('🚫 Sem Órbita');
  }
  if (m.initialTiles && m.initialTiles.length > 0) {
    tags.push('★ Inicial');
  }
  return tags;
}
