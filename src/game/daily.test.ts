import { describe, it, expect } from 'vitest';
import {
  OFFICIAL_URL,
  buildShareSummary,
  computeDailyStreak,
  getDailyChallengeInfo,
} from './daily';
import { CURATED_PUZZLES, createPuzzleInitialState } from './puzzles';

describe('AstroTuxa Daily Challenge', () => {
  it('computes a deterministic dayNumber and seed for a given date', () => {
    const d1 = getDailyChallengeInfo(new Date(2026, 11, 15, 10, 0, 0));
    const d2 = getDailyChallengeInfo(new Date(2026, 11, 15, 22, 30, 0));
    const nextDay = getDailyChallengeInfo(new Date(2026, 11, 16, 8, 0, 0));

    expect(d1.dateKey).toBe('2026-12-15');
    expect(d1.dayNumber).toBe(15);
    expect(d1.seed).toBe(d2.seed);
    expect(nextDay.dayNumber).toBe(16);
    expect(nextDay.seed).not.toBe(d1.seed);
  });

  it('builds a clean Wordle-style share summary with the official URL', () => {
    const text = buildShareSummary({
      isDaily: true,
      dayNumber: 15,
      score: 4280,
      supernovas: 2,
      moves: 48,
    });
    expect(text).toContain('AstroTuxa Diário #15');
    expect(text).toContain('💥×2');
    expect(text).toContain('48 jogadas');
    expect(text).toContain(OFFICIAL_URL);
  });

  it('computes consecutive daily streaks and initializes all curated puzzles cleanly', () => {
    const history = [
      { dateKey: '2026-12-16', dayNumber: 16, bestScore: 300, supernovas: 1, moves: 20, updatedAt: 3 },
      { dateKey: '2026-12-15', dayNumber: 15, bestScore: 250, supernovas: 0, moves: 18, updatedAt: 2 },
      { dateKey: '2026-12-14', dayNumber: 14, bestScore: 180, supernovas: 0, moves: 15, updatedAt: 1 },
      { dateKey: '2026-12-12', dayNumber: 12, bestScore: 400, supernovas: 1, moves: 25, updatedAt: 0 },
    ];
    expect(computeDailyStreak(history, '2026-12-16')).toBe(3);
    expect(computeDailyStreak(history.slice(1), '2026-12-16')).toBe(2); // still alive from yesterday

    expect(CURATED_PUZZLES.length).toBeGreaterThanOrEqual(8);
    for (const p of CURATED_PUZZLES) {
      const st = createPuzzleInitialState(p);
      expect(st.gameOver).toBe(false);
      expect(st.currentPiece).toBeTruthy();
    }
  });
});
