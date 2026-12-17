import { NEBULA_VALUE, STAR_VALUE } from '../../shared/engine.mjs';

export interface TileMeta {
  value: number;
  label: string;
  name: string;
  shortName: string;
}

export const TILE_CATALOG: Record<number, TileMeta> = {
  1: { value: 1, label: '1', name: 'Poeira Cósmica', shortName: 'Poeira' },
  2: { value: 2, label: '2', name: 'Cometa', shortName: 'Cometa' },
  3: { value: 3, label: '3', name: 'Lua', shortName: 'Lua' },
  4: { value: 4, label: '4', name: 'Planeta Rochoso', shortName: 'Planeta' },
  5: { value: 5, label: '5', name: 'Gigante Gasoso', shortName: 'Gigante' },
  6: { value: 6, label: '6', name: 'Anã Vermelha', shortName: 'Anã Vermelha' },
  [STAR_VALUE]: { value: STAR_VALUE, label: '★', name: 'Estrela', shortName: 'Estrela' },
  [NEBULA_VALUE]: { value: NEBULA_VALUE, label: '✦', name: 'Nebulosa Curinga', shortName: 'Nebulosa' },
};

export function getTileMeta(value: number): TileMeta {
  return TILE_CATALOG[value] ?? { value, label: String(value), name: `Nível ${value}`, shortName: String(value) };
}
