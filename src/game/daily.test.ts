import { describe, it, expect } from 'vitest';
import { OFFICIAL_URL, buildShareSummary, getDailyChallengeInfo } from './daily';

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
});
