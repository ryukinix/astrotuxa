import { Capacitor } from '@capacitor/core';
import { ADVENTURE_STAGES } from './adventure';
import { getPublicOrigin } from './multiplayer';
import type { AdventureProgressMap } from './storage';

export type LeaderboardTab = 'solo' | 'adventure' | 'daily';
export type SoloBoardId = 'solo' | 'solo-hard';
export const ADVENTURE_OVERALL_ID = 'overall';

export interface ScoreLeaderboardEntry {
  name: string;
  score: number;
  supernovas: number;
  moves: number;
  updatedAt: number;
}

export interface AdventureStageLeaderboardEntry {
  name: string;
  score: number;
  stars: number;
  moves: number;
  updatedAt: number;
}

export interface AdventureOverallEntry {
  name: string;
  score: number;
  stars: number;
  stagesCompleted: number;
  updatedAt: number;
}

export interface AdventureTotals {
  totalStars: number;
  stagesCompleted: number;
  totalScore: number;
}

export interface LeaderboardView<T> {
  entries: T[];
  totalPlayers: number;
  selfRank: number | null;
  selfEntry: T | null;
}

export interface HeaderRecordView {
  label: string;
  value: number;
  isHard: boolean;
  defaultTab: LeaderboardTab;
  defaultSoloHard: boolean;
  defaultStageId: string;
}

function getApiOrigin(): string {
  return Capacitor.isNativePlatform() ? getPublicOrigin() : '';
}

function buildQuery(lookup?: { clientId?: string; name?: string }): string {
  const params = new URLSearchParams();
  if (lookup?.clientId) params.set('clientId', lookup.clientId);
  if (lookup?.name) params.set('name', lookup.name);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function getSoloApiUrl(board: SoloBoardId, lookup?: { clientId?: string; name?: string }): string {
  return `${getApiOrigin()}/api/leaderboard/${board}${buildQuery(lookup)}`;
}

function getAdventureStageApiUrl(
  stageId: string,
  lookup?: { clientId?: string; name?: string },
): string {
  return `${getApiOrigin()}/api/leaderboard/adventure/${encodeURIComponent(stageId)}${buildQuery(lookup)}`;
}

function getAdventureOverallApiUrl(lookup?: { clientId?: string; name?: string }): string {
  return `${getApiOrigin()}/api/leaderboard/adventure/overall${buildQuery(lookup)}`;
}

function getRenameApiUrl(): string {
  return `${getApiOrigin()}/api/leaderboard/rename`;
}

function parseView<T>(data: Partial<LeaderboardView<T>>): LeaderboardView<T> {
  const entries = Array.isArray(data.entries) ? data.entries : [];
  return {
    entries,
    totalPlayers: typeof data.totalPlayers === 'number' ? data.totalPlayers : entries.length,
    selfRank: typeof data.selfRank === 'number' ? data.selfRank : null,
    selfEntry: data.selfEntry ?? null,
  };
}

export async function fetchSoloLeaderboard(
  board: SoloBoardId,
  lookup?: { clientId?: string; name?: string },
): Promise<LeaderboardView<ScoreLeaderboardEntry>> {
  try {
    const res = await fetch(getSoloApiUrl(board, lookup), { cache: 'no-store' });
    if (!res.ok) return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    return parseView<ScoreLeaderboardEntry>(await res.json());
  } catch {
    return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
  }
}

export async function submitSoloLeaderboard(
  board: SoloBoardId,
  payload: {
    name: string;
    score: number;
    supernovas: number;
    moves: number;
    clientId?: string;
    previousName?: string;
  },
): Promise<LeaderboardView<ScoreLeaderboardEntry> | null> {
  try {
    const res = await fetch(getSoloApiUrl(board), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return parseView<ScoreLeaderboardEntry>(await res.json());
  } catch {
    return null;
  }
}

export async function fetchAdventureStageLeaderboard(
  stageId: string,
  lookup?: { clientId?: string; name?: string },
): Promise<LeaderboardView<AdventureStageLeaderboardEntry>> {
  try {
    const res = await fetch(getAdventureStageApiUrl(stageId, lookup), { cache: 'no-store' });
    if (!res.ok) return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    return parseView<AdventureStageLeaderboardEntry>(await res.json());
  } catch {
    return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
  }
}

export async function submitAdventureStageLeaderboard(
  stageId: string,
  payload: {
    name: string;
    score: number;
    stars: number;
    moves: number;
    clientId?: string;
    previousName?: string;
  },
): Promise<LeaderboardView<AdventureStageLeaderboardEntry> | null> {
  try {
    const res = await fetch(getAdventureStageApiUrl(stageId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return parseView<AdventureStageLeaderboardEntry>(await res.json());
  } catch {
    return null;
  }
}

export async function fetchAdventureOverallLeaderboard(
  lookup?: { clientId?: string; name?: string },
): Promise<LeaderboardView<AdventureOverallEntry>> {
  try {
    const res = await fetch(getAdventureOverallApiUrl(lookup), { cache: 'no-store' });
    if (!res.ok) return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    return parseView<AdventureOverallEntry>(await res.json());
  } catch {
    return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
  }
}

export async function submitAdventureOverallLeaderboard(payload: {
  name: string;
  score: number;
  stars: number;
  stagesCompleted: number;
  clientId?: string;
  previousName?: string;
}): Promise<LeaderboardView<AdventureOverallEntry> | null> {
  try {
    const res = await fetch(getAdventureOverallApiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return parseView<AdventureOverallEntry>(await res.json());
  } catch {
    return null;
  }
}

/**
 * Aggregate total stars, completed stages, and summed best scores across the Adventure campaign.
 */
export function computeAdventureTotals(progress: AdventureProgressMap): AdventureTotals {
  let totalStars = 0;
  let stagesCompleted = 0;
  let totalScore = 0;
  for (const stage of ADVENTURE_STAGES) {
    const p = progress[stage.id];
    if (!p?.completed) continue;
    stagesCompleted += 1;
    totalStars += Math.max(0, Math.min(3, Math.floor(Number(p.stars) || 0)));
    totalScore += Math.max(0, Math.floor(Number(p.bestScore) || 0));
  }
  return { totalStars, stagesCompleted, totalScore };
}

export async function renameAcrossLeaderboards(payload: {
  name: string;
  previousName?: string;
  clientId?: string;
  dateKey?: string;
}): Promise<boolean> {
  try {
    const res = await fetch(getRenameApiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Pick the most relevant default Adventure stage ID when opening the leaderboard.
 */
export function resolveDefaultAdventureStageId(
  activeStageId: string | null,
  progress: AdventureProgressMap,
): string {
  if (activeStageId && ADVENTURE_STAGES.some((s) => s.id === activeStageId)) {
    return activeStageId;
  }
  for (let i = ADVENTURE_STAGES.length - 1; i >= 0; i--) {
    const stage = ADVENTURE_STAGES[i];
    if (progress[stage.id]?.completed) {
      return stage.id;
    }
  }
  return ADVENTURE_STAGES[0]?.id ?? 'earth';
}

/**
 * Resolve contextual header RECORDE value, label, and target Ranking tab for the active game mode.
 */
export function resolveHeaderRecord(params: {
  activeMode: string;
  hardMode: boolean;
  bestScore: number;
  hardBestScore: number;
  dailyBest: number;
  activeStageId: string | null;
  adventureProgress: AdventureProgressMap;
}): HeaderRecordView {
  const {
    activeMode,
    hardMode,
    bestScore,
    hardBestScore,
    dailyBest,
    activeStageId,
    adventureProgress,
  } = params;
  const defaultStageId = resolveDefaultAdventureStageId(activeStageId, adventureProgress);

  if (activeMode === 'adventure') {
    const stageBest = activeStageId ? (adventureProgress[activeStageId]?.bestScore ?? 0) : 0;
    return {
      label: 'RECORDE',
      value: stageBest,
      isHard: false,
      defaultTab: 'adventure',
      defaultSoloHard: false,
      defaultStageId,
    };
  }

  if (activeMode === 'daily') {
    return {
      label: 'RECORDE',
      value: dailyBest,
      isHard: false,
      defaultTab: 'daily',
      defaultSoloHard: false,
      defaultStageId,
    };
  }

  if (activeMode === 'solo' && hardMode) {
    return {
      label: 'RECORDE 🔥',
      value: hardBestScore,
      isHard: true,
      defaultTab: 'solo',
      defaultSoloHard: true,
      defaultStageId,
    };
  }

  return {
    label: 'RECORDE',
    value: bestScore,
    isHard: false,
    defaultTab: 'solo',
    defaultSoloHard: false,
    defaultStageId,
  };
}
