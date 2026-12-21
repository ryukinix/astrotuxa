/**
 * Privacy-friendly anonymous usage telemetry client and Global Stats API types.
 * Uses a locally generated random client ID (no PII) and fire-and-forget events.
 */

import { Capacitor } from '@capacitor/core';
import { getPublicOrigin } from './multiplayer';

const CLIENT_ID_KEY = 'astrotuxa_client_id_v1';

export type StatsMode =
  | 'solo'
  | 'solo-hard'
  | 'adventure'
  | 'daily'
  | 'puzzle'
  | 'vs-cpu'
  | 'autoplay'
  | 'coop-local'
  | 'coop-online'
  | 'comp-online';

export type StatsOutcome = 'completed' | 'won' | 'lost' | 'abandoned';
export type StatsPlatform = 'web' | 'pwa' | 'android';

export interface ModeDisplayMeta {
  label: string;
  shortLabel: string;
  icon: string;
  accent: string;
}

export const MODE_META: Record<StatsMode, ModeDisplayMeta> = {
  solo: { label: 'Solo Padrão', shortLabel: 'Solo', icon: '🪐', accent: '#4de2ff' },
  'solo-hard': { label: 'Solo Hard Mode', shortLabel: 'Hard', icon: '🔥', accent: '#ff7a45' },
  adventure: { label: 'Aventura', shortLabel: 'Aventura', icon: '🗺️', accent: '#ffd452' },
  daily: { label: 'Desafio Diário', shortLabel: 'Diário', icon: '📅', accent: '#7cf59b' },
  puzzle: { label: 'Desafios (Puzzles)', shortLabel: 'Puzzles', icon: '🧩', accent: '#b784ff' },
  'vs-cpu': { label: 'Duelo vs CPU', shortLabel: 'vs CPU', icon: '🤖', accent: '#ff6ba9' },
  autoplay: { label: 'Auto-Play IA', shortLabel: 'Auto-Play', icon: '⚡', accent: '#79a8ff' },
  'coop-local': { label: 'Coop Local', shortLabel: 'Coop Local', icon: '🤝', accent: '#49e6c1' },
  'coop-online': { label: 'Coop Online', shortLabel: 'Coop Online', icon: '🛰️', accent: '#56c2ff' },
  'comp-online': { label: 'Competitivo Online', shortLabel: 'Comp Online', icon: '⚔️', accent: '#ff4f9a' },
};

export interface ModeStatsSummary {
  mode: StatsMode;
  gamesStarted: number;
  sharePct: number;
  uniquePlayers: number;
  returningPlayers: number;
  multiDayPlayers: number;
  continuityRate: number;
  multiDayRate: number;
  completionRate: number;
  winRate: number | null;
  avgGamesPerPlayer: number;
  gamesEnded: number;
  gamesCompleted: number;
  gamesWon: number;
  gamesLost: number;
  gamesAbandoned: number;
  replays: number;
  totalMoves: number;
  avgMoves: number;
  avgScore: number;
  bestScore: number;
  totalSupernovas: number;
  totalHypernovas: number;
  avgDurationSec: number;
}

export interface DailyActivityPoint {
  dateKey: string;
  gamesStarted: number;
  gamesCompleted: number;
  uniquePlayers: number;
  moves: number;
  supernovas: number;
}

export interface PlatformStatsEntry {
  games: number;
  players: number;
  sharePct: number;
}

export interface AdventureStageStatsEntry {
  stageId: string;
  starts: number;
  wins: number;
  losses: number;
  abandons: number;
  winRate: number | null;
}

export interface GlobalStatsSummary {
  startedAt: string;
  updatedAt: string;
  generatedAt: string;
  live: {
    activeRooms: number;
    activePlayers: number;
    activeSpectators: number;
    uptimeSec: number;
  };
  totals: {
    gamesStarted: number;
    gamesEnded: number;
    gamesCompleted: number;
    gamesAbandoned: number;
    uniquePlayers: number;
    returningPlayers: number;
    multiDayPlayers: number;
    continuityRate: number;
    multiDayRate: number;
    completionRate: number;
    avgGamesPerPlayer: number;
    totalMoves: number;
    avgMovesPerGame: number;
    totalScore: number;
    avgScorePerGame: number;
    bestScoreEver: number;
    totalSupernovas: number;
    totalHypernovas: number;
    totalConstellations: number;
    maxComboEver: number;
    maxSupernovasInRun: number;
    totalDurationSec: number;
    avgDurationSec: number;
  };
  highlights: {
    mostPopularByPlayers: {
      mode: StatsMode;
      uniquePlayers: number;
      gamesStarted: number;
    } | null;
    mostPopularByGames: {
      mode: StatsMode;
      gamesStarted: number;
      sharePct: number;
    } | null;
    highestContinuity: {
      mode: StatsMode;
      continuityRate: number;
      avgGamesPerPlayer: number;
    } | null;
    highestCompletion: {
      mode: StatsMode;
      completionRate: number;
      gamesEnded: number;
    } | null;
  };
  modes: ModeStatsSummary[];
  daily: DailyActivityPoint[];
  platforms: {
    web: PlatformStatsEntry;
    pwa: PlatformStatsEntry;
    android: PlatformStatsEntry;
  };
  adventureStages: AdventureStageStatsEntry[];
}

export interface GameStartEvent {
  type: 'game_start';
  runId: string;
  clientId: string;
  mode: StatsMode;
  platform: StatsPlatform;
  stageId?: string;
  isReplay?: boolean;
}

export interface GameEndEvent {
  type: 'game_end';
  runId: string;
  clientId: string;
  mode: StatsMode;
  platform: StatsPlatform;
  outcome: StatsOutcome;
  moves: number;
  score: number;
  supernovas: number;
  hypernovas: number;
  constellations: number;
  maxCombo: number;
  durationSec: number;
  stageId?: string;
}

export type TelemetryEvent = GameStartEvent | GameEndEvent;

function randomToken(len: number): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < len; i++) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  }
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

let cachedClientId: string | null = null;

/**
 * Get or create an anonymous persistent client identifier stored in localStorage.
 */
export function getOrCreateClientId(): string {
  if (cachedClientId) return cachedClientId;
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY);
    if (existing && /^[A-Za-z0-9_-]{6,48}$/.test(existing)) {
      cachedClientId = existing;
      return existing;
    }
    const fresh = `c_${Date.now().toString(36)}_${randomToken(8)}`;
    window.localStorage.setItem(CLIENT_ID_KEY, fresh);
    cachedClientId = fresh;
    return fresh;
  } catch {
    const fallback = `c_${Date.now().toString(36)}_${randomToken(8)}`;
    cachedClientId = fallback;
    return fallback;
  }
}

/**
 * Create a unique identifier for a single game run.
 */
export function createRunId(): string {
  return `r_${Date.now().toString(36)}_${randomToken(8)}`;
}

/**
 * Detect whether the user is playing on native Android (Capacitor), installed PWA, or web browser.
 */
export function detectPlatform(): StatsPlatform {
  if (Capacitor.isNativePlatform()) return 'android';
  try {
    if (
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true)
    ) {
      return 'pwa';
    }
  } catch {
    // Ignore matchMedia errors
  }
  return 'web';
}

function getStatsApiBase(): string {
  return Capacitor.isNativePlatform() ? getPublicOrigin() : '';
}

/**
 * Send a fire-and-forget telemetry event to the AstroTuxa backend.
 * Uses `navigator.sendBeacon` when `useBeacon` is true (e.g. during pagehide).
 */
export function sendTelemetryEvent(event: TelemetryEvent, useBeacon = false): void {
  const url = `${getStatsApiBase()}/api/stats/event`;
  const body = JSON.stringify(event);

  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      if (navigator.sendBeacon(url, blob)) return;
    } catch {
      // Fall through to keepalive fetch
    }
  }

  try {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // Ignore network/offline errors — telemetry must never disrupt gameplay
    });
  } catch {
    // Ignore synchronous fetch errors
  }
}

/**
 * Fetch global usage statistics from GET /api/stats.
 */
export async function fetchGlobalStats(): Promise<GlobalStatsSummary> {
  const url = `${getStatsApiBase()}/api/stats`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as GlobalStatsSummary;
}
