import { Capacitor } from '@capacitor/core';
import { ADVENTURE_STAGES } from './adventure';
import { getPublicOrigin } from './multiplayer';
import type { AdventureProgressMap } from './storage';

export type LeaderboardTab = 'solo' | 'adventure' | 'daily';
export type SoloBoardId = 'solo' | 'solo-hard';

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

function getSoloApiUrl(board: SoloBoardId): string {
  return `${getApiOrigin()}/api/leaderboard/${board}`;
}

function getAdventureStageApiUrl(stageId: string): string {
  return `${getApiOrigin()}/api/leaderboard/adventure/${encodeURIComponent(stageId)}`;
}

function getRenameApiUrl(): string {
  return `${getApiOrigin()}/api/leaderboard/rename`;
}

export async function fetchSoloLeaderboard(board: SoloBoardId): Promise<ScoreLeaderboardEntry[]> {
  try {
    const res = await fetch(getSoloApiUrl(board), { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { entries?: ScoreLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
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
): Promise<ScoreLeaderboardEntry[] | null> {
  try {
    const res = await fetch(getSoloApiUrl(board), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { entries?: ScoreLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return null;
  }
}

export async function fetchAdventureStageLeaderboard(
  stageId: string,
): Promise<AdventureStageLeaderboardEntry[]> {
  try {
    const res = await fetch(getAdventureStageApiUrl(stageId), { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { entries?: AdventureStageLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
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
): Promise<AdventureStageLeaderboardEntry[] | null> {
  try {
    const res = await fetch(getAdventureStageApiUrl(stageId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { entries?: AdventureStageLeaderboardEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return null;
  }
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
