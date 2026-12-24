import { describe, expect, it } from 'vitest';
import {
  computeAdventureTotals,
  resolveDefaultAdventureStageId,
  resolveHeaderRecord,
} from './leaderboard';

describe('resolveHeaderRecord', () => {
  const progress = {
    earth: { completed: true, stars: 3, bestScore: 980 },
    saturn: { completed: true, stars: 2, bestScore: 1320 },
  };

  it('returns Solo classic record in solo normal mode', () => {
    const res = resolveHeaderRecord({
      activeMode: 'solo',
      hardMode: false,
      bestScore: 12450,
      hardBestScore: 24100,
      dailyBest: 1840,
      activeStageId: null,
      adventureProgress: progress,
    });
    expect(res).toMatchObject({
      label: 'RECORDE',
      value: 12450,
      isHard: false,
      defaultTab: 'solo',
      defaultSoloHard: false,
      defaultStageId: 'saturn',
    });
  });

  it('returns Solo Hard record in solo hard mode', () => {
    const res = resolveHeaderRecord({
      activeMode: 'solo',
      hardMode: true,
      bestScore: 12450,
      hardBestScore: 24100,
      dailyBest: 1840,
      activeStageId: null,
      adventureProgress: progress,
    });
    expect(res).toMatchObject({
      label: 'RECORDE 🔥',
      value: 24100,
      isHard: true,
      defaultTab: 'solo',
      defaultSoloHard: true,
    });
  });

  it('returns active stage record in adventure mode', () => {
    const res = resolveHeaderRecord({
      activeMode: 'adventure',
      hardMode: false,
      bestScore: 12450,
      hardBestScore: 24100,
      dailyBest: 1840,
      activeStageId: 'saturn',
      adventureProgress: progress,
    });
    expect(res).toMatchObject({
      label: 'RECORDE',
      value: 1320,
      isHard: false,
      defaultTab: 'adventure',
      defaultStageId: 'saturn',
    });

    const unplayed = resolveHeaderRecord({
      activeMode: 'adventure',
      hardMode: false,
      bestScore: 12450,
      hardBestScore: 24100,
      dailyBest: 1840,
      activeStageId: 'mars',
      adventureProgress: progress,
    });
    expect(unplayed.value).toBe(0);
    expect(unplayed.defaultStageId).toBe('mars');
  });

  it('returns daily best in daily mode', () => {
    const res = resolveHeaderRecord({
      activeMode: 'daily',
      hardMode: false,
      bestScore: 12450,
      hardBestScore: 24100,
      dailyBest: 1840,
      activeStageId: null,
      adventureProgress: progress,
    });
    expect(res).toMatchObject({
      label: 'RECORDE',
      value: 1840,
      defaultTab: 'daily',
    });
  });

  it('falls back to earth when no adventure stage is completed', () => {
    expect(resolveDefaultAdventureStageId(null, {})).toBe('earth');
  });

  it('aggregates adventure campaign totals across completed stages', () => {
    expect(computeAdventureTotals({})).toEqual({
      totalStars: 0,
      stagesCompleted: 0,
      totalScore: 0,
    });
    expect(computeAdventureTotals(progress)).toEqual({
      totalStars: 5,
      stagesCompleted: 2,
      totalScore: 2300,
    });
  });
});
