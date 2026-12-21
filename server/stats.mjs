import fs from 'node:fs';
import path from 'node:path';

export const VALID_MODES = [
  'solo',
  'solo-hard',
  'adventure',
  'daily',
  'puzzle',
  'vs-cpu',
  'autoplay',
  'coop-local',
  'coop-online',
  'comp-online',
];

export const VALID_PLATFORMS = ['web', 'pwa', 'android'];
export const VALID_OUTCOMES = ['completed', 'won', 'lost', 'abandoned'];

const MAX_CLIENTS = 5000;
const MAX_DAILY_DAYS = 30;
const MAX_RECENT_RUNS = 2000;
const MAX_CLIENT_DAYS = 30;
const SAVE_DEBOUNCE_MS = 2000;

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{6,48}$/;
const RUN_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const STAGE_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

function clampInt(raw, min, max) {
  const n = Math.floor(Number(raw) || 0);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function getLocalDateKey(tsMs) {
  const dt = new Date(tsMs);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function createEmptyModeStats() {
  return {
    gamesStarted: 0,
    gamesEnded: 0,
    gamesCompleted: 0,
    gamesWon: 0,
    gamesLost: 0,
    gamesAbandoned: 0,
    replays: 0,
    totalMoves: 0,
    totalScore: 0,
    bestScore: 0,
    totalSupernovas: 0,
    totalHypernovas: 0,
    totalConstellations: 0,
    totalDurationSec: 0,
  };
}

function createEmptyState(nowMs = Date.now()) {
  const modes = {};
  for (const m of VALID_MODES) {
    modes[m] = createEmptyModeStats();
  }
  return {
    version: 1,
    startedAt: new Date(nowMs).toISOString(),
    updatedAt: new Date(nowMs).toISOString(),
    totals: {
      gamesStarted: 0,
      gamesEnded: 0,
      gamesCompleted: 0,
      gamesAbandoned: 0,
      replays: 0,
      totalMoves: 0,
      totalScore: 0,
      bestScoreEver: 0,
      totalSupernovas: 0,
      totalHypernovas: 0,
      totalConstellations: 0,
      maxComboEver: 0,
      maxSupernovasInRun: 0,
      totalDurationSec: 0,
    },
    modes,
    platforms: {
      web: 0,
      pwa: 0,
      android: 0,
    },
    daily: {},
    adventureStages: {},
    clients: {},
  };
}

function roundPct(numerator, denominator) {
  if (!denominator || denominator <= 0) return 0;
  return Math.round((Math.min(numerator, denominator) / denominator) * 1000) / 10;
}

function round1(val) {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function pushBoundedDay(daysArr, dayKey) {
  if (!Array.isArray(daysArr)) return [dayKey];
  if (daysArr.includes(dayKey)) return daysArr;
  const next = [...daysArr, dayKey];
  if (next.length > MAX_CLIENT_DAYS) {
    return next.slice(next.length - MAX_CLIENT_DAYS);
  }
  return next;
}

function trackBoundedSet(set, value, maxSize) {
  if (set.has(value)) return false;
  set.add(value);
  if (set.size > maxSize) {
    const first = set.values().next().value;
    if (first !== undefined) set.delete(first);
  }
  return true;
}

/**
 * Create a persistent, privacy-friendly global usage statistics store.
 * Persists aggregated counters, 30-day daily activity, and bounded anonymous
 * client summaries for accurate continuity and multi-day retention metrics.
 */
export function createStatsStore(filePath, options = {}) {
  const saveDebounceMs =
    typeof options.saveDebounceMs === 'number' ? options.saveDebounceMs : SAVE_DEBOUNCE_MS;
  const bootMs = Date.now();

  let state = createEmptyState(bootMs);
  let saveTimer = null;
  let dirty = false;

  const startedRuns = new Set();
  const endedRuns = new Set();

  function normalizeLoadedState(raw) {
    const base = createEmptyState(bootMs);
    if (!raw || typeof raw !== 'object') return base;
    base.startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : base.startedAt;
    base.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt;
    if (raw.totals && typeof raw.totals === 'object') {
      base.totals = { ...base.totals, ...raw.totals };
    }
    if (raw.modes && typeof raw.modes === 'object') {
      for (const m of VALID_MODES) {
        if (raw.modes[m] && typeof raw.modes[m] === 'object') {
          base.modes[m] = { ...createEmptyModeStats(), ...raw.modes[m] };
        }
      }
    }
    if (raw.platforms && typeof raw.platforms === 'object') {
      for (const p of VALID_PLATFORMS) {
        base.platforms[p] = clampInt(raw.platforms[p], 0, 1_000_000_000);
      }
    }
    if (raw.daily && typeof raw.daily === 'object') {
      base.daily = raw.daily;
    }
    if (raw.adventureStages && typeof raw.adventureStages === 'object') {
      base.adventureStages = raw.adventureStages;
    }
    if (raw.clients && typeof raw.clients === 'object') {
      base.clients = raw.clients;
    }
    return base;
  }

  function load() {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        state = normalizeLoadedState(parsed);
      }
    } catch {
      state = createEmptyState(bootMs);
    }
  }

  function pruneState() {
    const dayKeys = Object.keys(state.daily).sort().reverse();
    if (dayKeys.length > MAX_DAILY_DAYS) {
      for (const oldKey of dayKeys.slice(MAX_DAILY_DAYS)) {
        delete state.daily[oldKey];
      }
    }

    const clientEntries = Object.entries(state.clients);
    if (clientEntries.length > MAX_CLIENTS) {
      clientEntries.sort((a, b) => (b[1].lastSeen || 0) - (a[1].lastSeen || 0));
      const trimmed = {};
      for (const [id, info] of clientEntries.slice(0, MAX_CLIENTS)) {
        trimmed[id] = info;
      }
      state.clients = trimmed;
    }
  }

  function flush() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!filePath || !dirty) return;
    try {
      pruneState();
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
      fs.renameSync(tmpPath, filePath);
      dirty = false;
    } catch {
      // Ignore persistence errors on read-only filesystems
    }
  }

  function scheduleSave() {
    dirty = true;
    if (!filePath) return;
    if (saveDebounceMs <= 0) {
      flush();
      return;
    }
    if (saveTimer === null) {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        flush();
      }, saveDebounceMs);
      if (typeof saveTimer.unref === 'function') {
        saveTimer.unref();
      }
    }
  }

  function ensureClient(clientId, platform, dayKey, nowMs) {
    let client = state.clients[clientId];
    if (!client) {
      client = {
        firstDay: dayKey,
        lastDay: dayKey,
        lastSeen: nowMs,
        platform,
        days: [dayKey],
        totalGames: 0,
        modes: {},
      };
      state.clients[clientId] = client;
    } else {
      client.lastDay = dayKey;
      client.lastSeen = nowMs;
      client.platform = platform;
      client.days = pushBoundedDay(client.days, dayKey);
    }
    return client;
  }

  function ensureDailyBucket(dayKey) {
    let bucket = state.daily[dayKey];
    if (!bucket) {
      bucket = {
        gamesStarted: 0,
        gamesCompleted: 0,
        moves: 0,
        supernovas: 0,
        clients: [],
      };
      state.daily[dayKey] = bucket;
    }
    return bucket;
  }

  /**
   * Record a sanitized telemetry event (`game_start` or `game_end`).
   * Returns `{ accepted: boolean, reason?: string }`.
   */
  function recordEvent(raw, nowMs = Date.now()) {
    if (!raw || typeof raw !== 'object') {
      return { accepted: false, reason: 'invalid_payload' };
    }

    const type = raw.type;
    if (type !== 'game_start' && type !== 'game_end') {
      return { accepted: false, reason: 'invalid_type' };
    }

    const mode = typeof raw.mode === 'string' ? raw.mode : '';
    if (!VALID_MODES.includes(mode)) {
      return { accepted: false, reason: 'invalid_mode' };
    }

    const clientId = typeof raw.clientId === 'string' ? raw.clientId.trim() : '';
    if (!CLIENT_ID_RE.test(clientId)) {
      return { accepted: false, reason: 'invalid_client_id' };
    }

    const runId = typeof raw.runId === 'string' ? raw.runId.trim() : '';
    if (!RUN_ID_RE.test(runId)) {
      return { accepted: false, reason: 'invalid_run_id' };
    }

    const platform = VALID_PLATFORMS.includes(raw.platform) ? raw.platform : 'web';
    const stageId =
      typeof raw.stageId === 'string' && STAGE_ID_RE.test(raw.stageId.trim())
        ? raw.stageId.trim()
        : null;

    const dayKey = getLocalDateKey(nowMs);
    const modeStats = state.modes[mode];
    const dailyBucket = ensureDailyBucket(dayKey);
    const client = ensureClient(clientId, platform, dayKey, nowMs);

    if (!client.modes[mode]) {
      client.modes[mode] = {
        games: 0,
        completed: 0,
        days: [],
      };
    }
    const clientMode = client.modes[mode];

    if (type === 'game_start') {
      if (!trackBoundedSet(startedRuns, runId, MAX_RECENT_RUNS)) {
        return { accepted: true, duplicate: true };
      }

      const isRepeatInMode = clientMode.games >= 1 || Boolean(raw.isReplay);
      client.totalGames += 1;
      clientMode.games += 1;
      clientMode.days = pushBoundedDay(clientMode.days, dayKey);

      state.totals.gamesStarted += 1;
      modeStats.gamesStarted += 1;
      state.platforms[platform] = (state.platforms[platform] || 0) + 1;

      if (isRepeatInMode) {
        modeStats.replays += 1;
        state.totals.replays += 1;
      }

      dailyBucket.gamesStarted += 1;
      if (!dailyBucket.clients.includes(clientId) && dailyBucket.clients.length < MAX_CLIENTS) {
        dailyBucket.clients.push(clientId);
      }

      if (mode === 'adventure' && stageId) {
        if (!state.adventureStages[stageId]) {
          state.adventureStages[stageId] = { starts: 0, wins: 0, losses: 0, abandons: 0 };
        }
        state.adventureStages[stageId].starts += 1;
      }

      state.updatedAt = new Date(nowMs).toISOString();
      scheduleSave();
      return { accepted: true };
    }

    // type === 'game_end'
    const outcome = VALID_OUTCOMES.includes(raw.outcome) ? raw.outcome : 'completed';
    if (!trackBoundedSet(endedRuns, runId, MAX_RECENT_RUNS)) {
      return { accepted: true, duplicate: true };
    }

    const moves = clampInt(raw.moves, 0, 10_000);
    const score = clampInt(raw.score, 0, 9_999_999);
    const supernovas = clampInt(raw.supernovas, 0, 999);
    const hypernovas = clampInt(raw.hypernovas, 0, 999);
    const constellations = clampInt(raw.constellations, 0, 9_999);
    const maxCombo = clampInt(raw.maxCombo, 0, 99);
    const durationSec = clampInt(raw.durationSec, 0, 86_400);

    const isCompleted = outcome !== 'abandoned';

    state.totals.gamesEnded += 1;
    modeStats.gamesEnded += 1;

    if (isCompleted) {
      state.totals.gamesCompleted += 1;
      modeStats.gamesCompleted += 1;
      clientMode.completed += 1;
      dailyBucket.gamesCompleted += 1;
      if (outcome === 'won') modeStats.gamesWon += 1;
      if (outcome === 'lost') modeStats.gamesLost += 1;
    } else {
      state.totals.gamesAbandoned += 1;
      modeStats.gamesAbandoned += 1;
    }

    state.totals.totalMoves += moves;
    state.totals.totalScore += score;
    state.totals.bestScoreEver = Math.max(state.totals.bestScoreEver, score);
    state.totals.totalSupernovas += supernovas;
    state.totals.totalHypernovas += hypernovas;
    state.totals.totalConstellations += constellations;
    state.totals.maxComboEver = Math.max(state.totals.maxComboEver, maxCombo);
    state.totals.maxSupernovasInRun = Math.max(state.totals.maxSupernovasInRun, supernovas);
    state.totals.totalDurationSec += durationSec;

    modeStats.totalMoves += moves;
    modeStats.totalScore += score;
    modeStats.bestScore = Math.max(modeStats.bestScore, score);
    modeStats.totalSupernovas += supernovas;
    modeStats.totalHypernovas += hypernovas;
    modeStats.totalConstellations += constellations;
    modeStats.totalDurationSec += durationSec;

    dailyBucket.moves += moves;
    dailyBucket.supernovas += supernovas;
    if (!dailyBucket.clients.includes(clientId) && dailyBucket.clients.length < MAX_CLIENTS) {
      dailyBucket.clients.push(clientId);
    }

    if (mode === 'adventure' && stageId) {
      if (!state.adventureStages[stageId]) {
        state.adventureStages[stageId] = { starts: 0, wins: 0, losses: 0, abandons: 0 };
      }
      if (outcome === 'won') state.adventureStages[stageId].wins += 1;
      else if (outcome === 'lost') state.adventureStages[stageId].losses += 1;
      else if (outcome === 'abandoned') state.adventureStages[stageId].abandons += 1;
    }

    state.updatedAt = new Date(nowMs).toISOString();
    scheduleSave();
    return { accepted: true };
  }

  /**
   * Build the public global usage summary payload for GET /api/stats.
   */
  function getSummary(liveInfo = {}, nowMs = Date.now()) {
    const clientValues = Object.values(state.clients);
    const totalUniquePlayers = clientValues.length;
    let returningPlayers = 0;
    let multiDayPlayers = 0;

    const platformPlayers = { web: 0, pwa: 0, android: 0 };
    const modeClientAgg = {};
    for (const m of VALID_MODES) {
      modeClientAgg[m] = { uniquePlayers: 0, returningPlayers: 0, multiDayPlayers: 0 };
    }

    for (const c of clientValues) {
      if ((c.totalGames || 0) >= 2) returningPlayers += 1;
      if (Array.isArray(c.days) && c.days.length >= 2) multiDayPlayers += 1;
      const plat = VALID_PLATFORMS.includes(c.platform) ? c.platform : 'web';
      platformPlayers[plat] += 1;

      if (c.modes && typeof c.modes === 'object') {
        for (const [m, cm] of Object.entries(c.modes)) {
          if (!modeClientAgg[m] || !cm || (cm.games || 0) <= 0) continue;
          modeClientAgg[m].uniquePlayers += 1;
          if (cm.games >= 2) modeClientAgg[m].returningPlayers += 1;
          if (Array.isArray(cm.days) && cm.days.length >= 2) {
            modeClientAgg[m].multiDayPlayers += 1;
          }
        }
      }
    }

    const totalGamesStarted = state.totals.gamesStarted;
    const totalGamesEnded = state.totals.gamesEnded;

    const modesSummary = VALID_MODES.map((mode) => {
      const ms = state.modes[mode] || createEmptyModeStats();
      const mc = modeClientAgg[mode];
      const ended = ms.gamesEnded;
      const decided = ms.gamesWon + ms.gamesLost;
      return {
        mode,
        gamesStarted: ms.gamesStarted,
        sharePct: roundPct(ms.gamesStarted, totalGamesStarted),
        uniquePlayers: mc.uniquePlayers,
        returningPlayers: mc.returningPlayers,
        multiDayPlayers: mc.multiDayPlayers,
        continuityRate: roundPct(mc.returningPlayers, mc.uniquePlayers),
        multiDayRate: roundPct(mc.multiDayPlayers, mc.uniquePlayers),
        completionRate: roundPct(ms.gamesCompleted, ended),
        winRate: decided > 0 ? roundPct(ms.gamesWon, decided) : null,
        avgGamesPerPlayer:
          mc.uniquePlayers > 0 ? round1(ms.gamesStarted / mc.uniquePlayers) : 0,
        gamesEnded: ended,
        gamesCompleted: ms.gamesCompleted,
        gamesWon: ms.gamesWon,
        gamesLost: ms.gamesLost,
        gamesAbandoned: ms.gamesAbandoned,
        replays: ms.replays,
        totalMoves: ms.totalMoves,
        avgMoves: ended > 0 ? round1(ms.totalMoves / ended) : 0,
        avgScore: ended > 0 ? Math.round(ms.totalScore / ended) : 0,
        bestScore: ms.bestScore,
        totalSupernovas: ms.totalSupernovas,
        totalHypernovas: ms.totalHypernovas,
        avgDurationSec: ended > 0 ? Math.round(ms.totalDurationSec / ended) : 0,
      };
    });

    const activeModes = modesSummary.filter((m) => m.gamesStarted > 0);
    const mostPopularByPlayers =
      activeModes.length > 0
        ? activeModes.slice().sort((a, b) => b.uniquePlayers - a.uniquePlayers || b.gamesStarted - a.gamesStarted)[0]
        : null;
    const mostPopularByGames =
      activeModes.length > 0
        ? activeModes.slice().sort((a, b) => b.gamesStarted - a.gamesStarted)[0]
        : null;
    const highestContinuity =
      activeModes.length > 0
        ? activeModes
            .slice()
            .sort(
              (a, b) =>
                b.continuityRate - a.continuityRate ||
                b.avgGamesPerPlayer - a.avgGamesPerPlayer ||
                b.gamesStarted - a.gamesStarted,
            )[0]
        : null;
    const modesWithEnded = activeModes.filter((m) => m.gamesEnded > 0);
    const highestCompletion =
      modesWithEnded.length > 0
        ? modesWithEnded
            .slice()
            .sort((a, b) => b.completionRate - a.completionRate || b.gamesEnded - a.gamesEnded)[0]
        : null;

    // Continuous 14-day timeline ending today
    const todayKey = getLocalDateKey(nowMs);
    const daily = [];
    for (let i = 13; i >= 0; i--) {
      const dk = addDaysToDateKey(todayKey, -i);
      const bucket = state.daily[dk];
      daily.push({
        dateKey: dk,
        gamesStarted: bucket ? bucket.gamesStarted : 0,
        gamesCompleted: bucket ? bucket.gamesCompleted : 0,
        uniquePlayers: bucket && Array.isArray(bucket.clients) ? bucket.clients.length : 0,
        moves: bucket ? bucket.moves : 0,
        supernovas: bucket ? bucket.supernovas : 0,
      });
    }

    const totalPlatformGames =
      (state.platforms.web || 0) + (state.platforms.pwa || 0) + (state.platforms.android || 0);
    const platforms = {
      web: {
        games: state.platforms.web || 0,
        players: platformPlayers.web,
        sharePct: roundPct(state.platforms.web || 0, totalPlatformGames),
      },
      pwa: {
        games: state.platforms.pwa || 0,
        players: platformPlayers.pwa,
        sharePct: roundPct(state.platforms.pwa || 0, totalPlatformGames),
      },
      android: {
        games: state.platforms.android || 0,
        players: platformPlayers.android,
        sharePct: roundPct(state.platforms.android || 0, totalPlatformGames),
      },
    };

    const adventureStages = Object.entries(state.adventureStages)
      .map(([stageId, s]) => {
        const decided = (s.wins || 0) + (s.losses || 0);
        return {
          stageId,
          starts: s.starts || 0,
          wins: s.wins || 0,
          losses: s.losses || 0,
          abandons: s.abandons || 0,
          winRate: decided > 0 ? roundPct(s.wins || 0, decided) : null,
        };
      })
      .sort((a, b) => b.starts - a.starts)
      .slice(0, 12);

    return {
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      generatedAt: new Date(nowMs).toISOString(),
      live: {
        activeRooms: clampInt(liveInfo.activeRooms, 0, 100_000),
        activePlayers: clampInt(liveInfo.activePlayers, 0, 100_000),
        activeSpectators: clampInt(liveInfo.activeSpectators, 0, 100_000),
        uptimeSec: Math.max(0, Math.floor((nowMs - bootMs) / 1000)),
      },
      totals: {
        gamesStarted: totalGamesStarted,
        gamesEnded: totalGamesEnded,
        gamesCompleted: state.totals.gamesCompleted,
        gamesAbandoned: state.totals.gamesAbandoned,
        uniquePlayers: totalUniquePlayers,
        returningPlayers,
        multiDayPlayers,
        continuityRate: roundPct(returningPlayers, totalUniquePlayers),
        multiDayRate: roundPct(multiDayPlayers, totalUniquePlayers),
        completionRate: roundPct(state.totals.gamesCompleted, totalGamesEnded),
        avgGamesPerPlayer:
          totalUniquePlayers > 0 ? round1(totalGamesStarted / totalUniquePlayers) : 0,
        totalMoves: state.totals.totalMoves,
        avgMovesPerGame:
          totalGamesEnded > 0 ? round1(state.totals.totalMoves / totalGamesEnded) : 0,
        totalScore: state.totals.totalScore,
        avgScorePerGame:
          totalGamesEnded > 0 ? Math.round(state.totals.totalScore / totalGamesEnded) : 0,
        bestScoreEver: state.totals.bestScoreEver,
        totalSupernovas: state.totals.totalSupernovas,
        totalHypernovas: state.totals.totalHypernovas,
        totalConstellations: state.totals.totalConstellations,
        maxComboEver: state.totals.maxComboEver,
        maxSupernovasInRun: state.totals.maxSupernovasInRun,
        totalDurationSec: state.totals.totalDurationSec,
        avgDurationSec:
          totalGamesEnded > 0 ? Math.round(state.totals.totalDurationSec / totalGamesEnded) : 0,
      },
      highlights: {
        mostPopularByPlayers: mostPopularByPlayers
          ? {
              mode: mostPopularByPlayers.mode,
              uniquePlayers: mostPopularByPlayers.uniquePlayers,
              gamesStarted: mostPopularByPlayers.gamesStarted,
            }
          : null,
        mostPopularByGames: mostPopularByGames
          ? {
              mode: mostPopularByGames.mode,
              gamesStarted: mostPopularByGames.gamesStarted,
              sharePct: mostPopularByGames.sharePct,
            }
          : null,
        highestContinuity: highestContinuity
          ? {
              mode: highestContinuity.mode,
              continuityRate: highestContinuity.continuityRate,
              avgGamesPerPlayer: highestContinuity.avgGamesPerPlayer,
            }
          : null,
        highestCompletion: highestCompletion
          ? {
              mode: highestCompletion.mode,
              completionRate: highestCompletion.completionRate,
              gamesEnded: highestCompletion.gamesEnded,
            }
          : null,
      },
      modes: modesSummary,
      daily,
      platforms,
      adventureStages,
    };
  }

  load();

  return {
    recordEvent,
    getSummary,
    flush,
  };
}
