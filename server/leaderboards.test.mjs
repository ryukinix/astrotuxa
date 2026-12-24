import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLeaderboardStore } from './leaderboards.mjs';

const tempDirs = [];

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astrotuxa-lb-'));
  tempDirs.push(dir);
  const dailyFile = path.join(dir, 'daily.json');
  const boardsFile = path.join(dir, 'leaderboards.json');
  return {
    dir,
    dailyFile,
    boardsFile,
    store: createLeaderboardStore({ dailyFile, boardsFile }),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('createLeaderboardStore', () => {
  it('stores solo and solo-hard scores independently without leaking clientId', () => {
    const { store } = createTempStore();

    const solo1 = store.submitScore('solo', {
      clientId: 'client_alpha',
      name: 'Kepler',
      score: 4200,
      supernovas: 2,
      moves: 88,
    });
    expect(solo1).toHaveLength(1);
    expect(solo1[0]).toMatchObject({ name: 'Kepler', score: 4200, supernovas: 2, moves: 88 });
    expect('clientId' in solo1[0]).toBe(false);

    // Lower score from same clientId does not downgrade existing record
    const solo2 = store.submitScore('solo', {
      clientId: 'client_alpha',
      name: 'Kepler',
      score: 1800,
      supernovas: 1,
      moves: 40,
    });
    expect(solo2).toHaveLength(1);
    expect(solo2[0].score).toBe(4200);

    // Solo Hard stays completely separate
    expect(store.getScoreBoard('solo-hard')).toEqual([]);
    const hard1 = store.submitScore('solo-hard', {
      clientId: 'client_alpha',
      name: 'Kepler',
      score: 9100,
      supernovas: 4,
      moves: 95,
    });
    expect(hard1).toHaveLength(1);
    expect(hard1[0].score).toBe(9100);
    expect(store.getScoreBoard('solo')[0].score).toBe(4200);
  });

  it('tracks adventure stages separately, clamps stars, and sorts by score then stars', () => {
    const { store } = createTempStore();

    store.submitAdventure('saturn', {
      clientId: 'c_one',
      name: 'Cassini',
      score: 1400,
      stars: 2,
      moves: 28,
    });
    store.submitAdventure('saturn', {
      clientId: 'c_two',
      name: 'Huygens',
      score: 1400,
      stars: 5, // clamped to 3
      moves: 24,
    });
    store.submitAdventure('saturn', {
      clientId: 'c_three',
      name: 'Voyager',
      score: 2100,
      stars: 3,
      moves: 31,
    });
    store.submitAdventure('mars', {
      clientId: 'c_one',
      name: 'Cassini',
      score: 900,
      stars: 3,
      moves: 18,
    });

    const saturn = store.getAdventureBoard('saturn');
    expect(saturn.map((e) => [e.name, e.score, e.stars])).toEqual([
      ['Voyager', 2100, 3],
      ['Huygens', 1400, 3],
      ['Cassini', 1400, 2],
    ]);
    expect(saturn.every((e) => !('clientId' in e))).toBe(true);

    const mars = store.getAdventureBoard('mars');
    expect(mars).toHaveLength(1);
    expect(mars[0]).toMatchObject({ name: 'Cassini', score: 900, stars: 3 });

    // Lower score with higher stars preserves best score AND best stars
    const updated = store.submitAdventure('saturn', {
      clientId: 'c_one',
      name: 'Cassini',
      score: 1100,
      stars: 3,
      moves: 22,
    });
    const cassini = updated.find((e) => e.name === 'Cassini');
    expect(cassini).toMatchObject({ score: 1400, stars: 3 });
  });

  it('propagates rename across solo, solo-hard, all adventure stages, and daily without duplicates', () => {
    const { store } = createTempStore();

    store.submitScore('solo', { clientId: 'cid_1', name: 'Tétis', score: 3000, supernovas: 1, moves: 60 });
    store.submitScore('solo-hard', { clientId: 'cid_1', name: 'Tétis', score: 5000, supernovas: 2, moves: 70 });
    store.submitAdventure('earth', { clientId: 'cid_1', name: 'Tétis', score: 800, stars: 3, moves: 14 });
    store.submitAdventure('saturn', { clientId: 'cid_1', name: 'Tétis', score: 1500, stars: 2, moves: 25 });
    store.submitDaily('2026-12-23', { clientId: 'cid_1', name: 'Tétis', score: 2200, supernovas: 1, moves: 50 });

    store.renamePlayer({
      clientId: 'cid_1',
      previousName: 'Tétis',
      name: 'Manoel',
      dateKey: '2026-12-23',
    });

    expect(store.getScoreBoard('solo')).toHaveLength(1);
    expect(store.getScoreBoard('solo')[0]).toMatchObject({ name: 'Manoel', score: 3000 });
    expect(store.getScoreBoard('solo-hard')[0]).toMatchObject({ name: 'Manoel', score: 5000 });
    expect(store.getAdventureBoard('earth')[0]).toMatchObject({ name: 'Manoel', score: 800, stars: 3 });
    expect(store.getAdventureBoard('saturn')[0]).toMatchObject({ name: 'Manoel', score: 1500, stars: 2 });
    expect(store.getDailyBoard('2026-12-23')[0]).toMatchObject({ name: 'Manoel', score: 2200 });
  });

  it('persists and reloads all boards cleanly from disk', () => {
    const { dailyFile, boardsFile, store } = createTempStore();

    store.submitScore('solo', { clientId: 'cid_p', name: 'Galileu', score: 7777, supernovas: 3, moves: 110 });
    store.submitAdventure('jupiter', { clientId: 'cid_p', name: 'Galileu', score: 1950, stars: 3, moves: 26 });
    store.submitDaily('2026-12-23', { clientId: 'cid_p', name: 'Galileu', score: 2400, supernovas: 2, moves: 55 });

    const reloaded = createLeaderboardStore({ dailyFile, boardsFile });
    expect(reloaded.getScoreBoard('solo')[0]).toMatchObject({ name: 'Galileu', score: 7777 });
    expect(reloaded.getAdventureBoard('jupiter')[0]).toMatchObject({ name: 'Galileu', score: 1950, stars: 3 });
    expect(reloaded.getDailyBoard('2026-12-23')[0]).toMatchObject({ name: 'Galileu', score: 2400 });
  });

  it('stores beyond top 100 and returns Top 100 plus exact selfRank and totalPlayers', () => {
    const { store } = createTempStore();

    for (let i = 1; i <= 115; i++) {
      store.submitScoreView('solo', {
        clientId: `cid_${i}`,
        name: `Pilot${i}`,
        score: (120 - i) * 100,
        supernovas: 1,
        moves: 20,
      });
    }

    const view = store.getScoreBoardView('solo', { clientId: 'cid_108' });
    expect(view.entries).toHaveLength(100);
    expect(view.totalPlayers).toBe(115);
    expect(view.selfRank).toBe(108);
    expect(view.selfEntry).toMatchObject({ name: 'Pilot108', score: 1200 });
    expect('clientId' in view.selfEntry).toBe(false);
  });

  it('ranks adventure overall by total stars then total score and propagates rename', () => {
    const { store } = createTempStore();

    store.submitAdventureOverallView({
      clientId: 'adv_1',
      name: 'Lyra',
      stars: 24,
      stagesCompleted: 9,
      score: 18500,
    });
    store.submitAdventureOverallView({
      clientId: 'adv_2',
      name: 'Vega',
      stars: 24,
      stagesCompleted: 10,
      score: 21400,
    });
    store.submitAdventureOverallView({
      clientId: 'adv_3',
      name: 'Altair',
      stars: 60, // clamped to 45
      stagesCompleted: 20, // clamped to 15
      score: 15000,
    });

    const view = store.getAdventureOverallView({ clientId: 'adv_1' });
    expect(view.entries.map((e) => [e.name, e.stars, e.stagesCompleted, e.score])).toEqual([
      ['Altair', 45, 15, 15000],
      ['Vega', 24, 10, 21400],
      ['Lyra', 24, 9, 18500],
    ]);
    expect(view.selfRank).toBe(3);
    expect(view.totalPlayers).toBe(3);

    store.renamePlayer({ clientId: 'adv_1', previousName: 'Lyra', name: 'Deneb' });
    expect(store.getAdventureOverallView({ clientId: 'adv_1' }).entries[2].name).toBe('Deneb');
  });
});
