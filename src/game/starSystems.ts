export interface StarSystem {
  id: 'solar' | 'orion' | 'perseus' | 'galactic' | 'horizon';
  name: string;
  minSupernovas: number;
  icon: string;
}

export const STAR_SYSTEMS: StarSystem[] = [
  { id: 'solar', name: 'Sistema Solar', minSupernovas: 0, icon: '☉' },
  { id: 'orion', name: 'Nebulosa de Órion', minSupernovas: 1, icon: '✧' },
  { id: 'perseus', name: 'Braço de Perseu', minSupernovas: 3, icon: '☄' },
  { id: 'galactic', name: 'Núcleo Galáctico', minSupernovas: 6, icon: '✦' },
  { id: 'horizon', name: 'Horizonte Cósmico', minSupernovas: 10, icon: '✵' },
];

export function getStarSystemForSupernovas(supernovas: number): StarSystem {
  let current = STAR_SYSTEMS[0];
  for (const sys of STAR_SYSTEMS) {
    if (supernovas >= sys.minSupernovas) {
      current = sys;
    }
  }
  return current;
}
