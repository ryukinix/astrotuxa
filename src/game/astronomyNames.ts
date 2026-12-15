/**
 * Curated list of planets, natural satellites, comets, and stars
 * for random multiplayer player nickname suggestions.
 */

export const ASTRONOMY_NAMES: readonly string[] = [
  // Planets & dwarf planets
  'Mercúrio',
  'Vênus',
  'Marte',
  'Júpiter',
  'Saturno',
  'Urano',
  'Netuno',
  'Plutão',
  'Ceres',
  'Éris',
  'Haumea',
  'Makemake',
  // Natural satellites (moons)
  'Europa',
  'Titã',
  'Ganimedes',
  'Calisto',
  'Io',
  'Encélado',
  'Fobos',
  'Deimos',
  'Tritão',
  'Caronte',
  'Miranda',
  'Dione',
  'Reia',
  'Tétis',
  // Comets
  'Halley',
  'Hale-Bopp',
  'Hyakutake',
  'Encke',
  'Neowise',
  'Lovejoy',
  'Shoemaker',
  'Borrelly',
  'Tempel',
  'Swift-Tuttle',
  // Stars
  'Sirius',
  'Vega',
  'Rigel',
  'Betelgeuse',
  'Antares',
  'Altair',
  'Polaris',
  'Aldebarã',
  'Canopus',
  'Arcturus',
  'Deneb',
  'Próxima',
  'Capella',
  'Spica',
  'Bellatrix',
  'Centauri',
];

/**
 * Return a random astronomy name, avoiding `exclude` when possible.
 */
export function pickRandomAstronomyName(exclude?: string): string {
  const pool = exclude
    ? ASTRONOMY_NAMES.filter((n) => n.toLowerCase() !== exclude.trim().toLowerCase())
    : ASTRONOMY_NAMES;
  const list = pool.length > 0 ? pool : ASTRONOMY_NAMES;
  return list[Math.floor(Math.random() * list.length)];
}
