import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createStatsStore } from './stats.mjs';

function makeTempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astrotuxa-stats-test-'));
  return path.join(dir, 'usage-stats.json');
}

describe('Global usage stats store (server/stats.mjs)', () => {
  it('rejects malformed or invalid events cleanly', () => {
    const store = createStatsStore(null);
    expect(store.recordEvent(null).accepted).toBe(false);
    expect(
      store.recordEvent({ type: 'other', mode: 'solo', clientId: 'c_123456', runId: 'r_123456' })
        .accepted,
    ).toBe(false);
    expect(
      store.recordEvent({
        type: 'game_start',
        mode: 'unknown',
        clientId: 'c_123456',
        runId: 'r_123456',
      }).accepted,
    ).toBe(false);
    expect(
      store.recordEvent({ type: 'game_start', mode: 'solo', clientId: 'bad', runId: 'r_123456' })
        .accepted,
    ).toBe(false);
    expect(
      store.recordEvent({ type: 'game_start', mode: 'solo', clientId: 'c_123456', runId: 'x' })
        .accepted,
    ).toBe(false);
  });

  it('tracks games, unique players, continuity, completion, multi-day return, and highlights', () => {
    const file = makeTempFile();
    const store = createStatsStore(file, { saveDebounceMs: 0 });

    const day1 = Date.UTC(2026, 11, 18, 15, 0, 0);
    const day2 = Date.UTC(2026, 11, 19, 15, 0, 0);

    // Client A plays 2 Solo games across 2 days (both completed)
    store.recordEvent(
      { type: 'game_start', runId: 'run_a1', clientId: 'client_alpha', mode: 'solo', platform: 'web' },
      day1,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_a1',
        clientId: 'client_alpha',
        mode: 'solo',
        platform: 'web',
        outcome: 'completed',
        moves: 40,
        score: 1200,
        supernovas: 2,
        hypernovas: 1,
        constellations: 3,
        maxCombo: 4,
        durationSec: 180,
      },
      day1,
    );

    // Duplicate event for run_a1 must not double-count
    store.recordEvent(
      { type: 'game_start', runId: 'run_a1', clientId: 'client_alpha', mode: 'solo', platform: 'web' },
      day1,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_a1',
        clientId: 'client_alpha',
        mode: 'solo',
        platform: 'web',
        outcome: 'completed',
        moves: 40,
        score: 1200,
        supernovas: 2,
        hypernovas: 1,
        constellations: 3,
        maxCombo: 4,
        durationSec: 180,
      },
      day1,
    );

    store.recordEvent(
      { type: 'game_start', runId: 'run_a2', clientId: 'client_alpha', mode: 'solo', platform: 'web' },
      day2,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_a2',
        clientId: 'client_alpha',
        mode: 'solo',
        platform: 'web',
        outcome: 'completed',
        moves: 50,
        score: 1800,
        supernovas: 3,
        hypernovas: 0,
        constellations: 4,
        maxCombo: 5,
        durationSec: 220,
      },
      day2,
    );

    // Client B plays 1 Solo game (abandoned) and 2 Adventure games (1 won, 1 lost) on Android
    store.recordEvent(
      {
        type: 'game_start',
        runId: 'run_b1',
        clientId: 'client_bravo',
        mode: 'solo',
        platform: 'android',
      },
      day1,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_b1',
        clientId: 'client_bravo',
        mode: 'solo',
        platform: 'android',
        outcome: 'abandoned',
        moves: 5,
        score: 80,
        supernovas: 0,
        hypernovas: 0,
        constellations: 0,
        maxCombo: 1,
        durationSec: 25,
      },
      day1,
    );

    store.recordEvent(
      {
        type: 'game_start',
        runId: 'run_b2',
        clientId: 'client_bravo',
        mode: 'adventure',
        platform: 'android',
        stageId: 'stage-1',
      },
      day1,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_b2',
        clientId: 'client_bravo',
        mode: 'adventure',
        platform: 'android',
        outcome: 'won',
        moves: 18,
        score: 420,
        supernovas: 1,
        hypernovas: 0,
        constellations: 1,
        maxCombo: 2,
        durationSec: 95,
        stageId: 'stage-1',
      },
      day1,
    );

    store.recordEvent(
      {
        type: 'game_start',
        runId: 'run_b3',
        clientId: 'client_bravo',
        mode: 'adventure',
        platform: 'android',
        stageId: 'stage-2',
      },
      day1,
    );
    store.recordEvent(
      {
        type: 'game_end',
        runId: 'run_b3',
        clientId: 'client_bravo',
        mode: 'adventure',
        platform: 'android',
        outcome: 'lost',
        moves: 25,
        score: 300,
        supernovas: 0,
        hypernovas: 0,
        constellations: 1,
        maxCombo: 2,
        durationSec: 120,
        stageId: 'stage-2',
      },
      day1,
    );

    const summary = store.getSummary(
      { activeRooms: 2, activePlayers: 4, activeSpectators: 1 },
      day2,
    );

    expect(summary.live.activeRooms).toBe(2);
    expect(summary.live.activePlayers).toBe(4);
    expect(summary.live.activeSpectators).toBe(1);

    expect(summary.totals.gamesStarted).toBe(5);
    expect(summary.totals.gamesEnded).toBe(5);
    expect(summary.totals.gamesCompleted).toBe(4);
    expect(summary.totals.gamesAbandoned).toBe(1);
    expect(summary.totals.completionRate).toBe(80);
    expect(summary.totals.uniquePlayers).toBe(2);
    expect(summary.totals.returningPlayers).toBe(2);
    expect(summary.totals.continuityRate).toBe(100);
    expect(summary.totals.multiDayPlayers).toBe(1);
    expect(summary.totals.multiDayRate).toBe(50);
    expect(summary.totals.bestScoreEver).toBe(1800);
    expect(summary.totals.totalSupernovas).toBe(6);
    expect(summary.totals.totalHypernovas).toBe(1);
    expect(summary.totals.maxComboEver).toBe(5);

    const solo = summary.modes.find((m) => m.mode === 'solo');
    expect(solo.gamesStarted).toBe(3);
    expect(solo.uniquePlayers).toBe(2);
    expect(solo.continuityRate).toBe(50);
    expect(solo.multiDayRate).toBe(50);
    expect(solo.completionRate).toBe(66.7);

    const adv = summary.modes.find((m) => m.mode === 'adventure');
    expect(adv.gamesStarted).toBe(2);
    expect(adv.uniquePlayers).toBe(1);
    expect(adv.continuityRate).toBe(100);
    expect(adv.completionRate).toBe(100);
    expect(adv.winRate).toBe(50);

    expect(summary.highlights.mostPopularByPlayers.mode).toBe('solo');
    expect(summary.highlights.mostPopularByGames.mode).toBe('solo');
    expect(summary.highlights.highestContinuity.mode).toBe('adventure');
    expect(summary.highlights.highestCompletion.mode).toBe('adventure');

    expect(summary.platforms.web.games).toBe(2);
    expect(summary.platforms.android.games).toBe(3);
    expect(summary.daily.length).toBe(14);
    expect(summary.adventureStages).toHaveLength(2);

    // Reload from disk and verify persistence
    store.flush();
    const reloaded = createStatsStore(file, { saveDebounceMs: 0 });
    const reloadedSummary = reloaded.getSummary({}, day2);
    expect(reloadedSummary.totals.gamesStarted).toBe(5);
    expect(reloadedSummary.totals.uniquePlayers).toBe(2);
    expect(reloadedSummary.totals.bestScoreEver).toBe(1800);
  });
});
