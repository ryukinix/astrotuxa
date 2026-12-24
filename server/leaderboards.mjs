import fs from 'node:fs';
import { sanitizeName } from './rooms.mjs';

export const MAX_STORED_ENTRIES = 1000;
export const MAX_VISIBLE_ENTRIES = 100;
export const MAX_DAILY_DAYS = 30;
export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;
export const STAGE_ID_RE = /^[a-z0-9-]{2,32}$/;
export const SOLO_BOARDS = new Set(['solo', 'solo-hard']);

function clampInt(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function normalizeClientId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return CLIENT_ID_RE.test(s) ? s : '';
}

function findEntryIndex(list, { clientId, normalized, prevNormalized }) {
  if (clientId) {
    const idx = list.findIndex((e) => e.clientId && e.clientId === clientId);
    if (idx >= 0) return idx;
  }
  if (prevNormalized) {
    const idx = list.findIndex(
      (e) =>
        (!e.clientId || !clientId || e.clientId === clientId) &&
        e.name.toLocaleLowerCase('pt-BR') === prevNormalized,
    );
    if (idx >= 0) return idx;
  }
  if (normalized) {
    return list.findIndex(
      (e) =>
        (!e.clientId || !clientId || e.clientId === clientId) &&
        e.name.toLocaleLowerCase('pt-BR') === normalized,
    );
  }
  return -1;
}

function toPublicScoreEntry(e) {
  return {
    name: e.name,
    score: e.score,
    supernovas: e.supernovas,
    moves: e.moves,
    updatedAt: e.updatedAt,
  };
}

function toPublicAdventureEntry(e) {
  return {
    name: e.name,
    score: e.score,
    stars: e.stars,
    moves: e.moves,
    updatedAt: e.updatedAt,
  };
}

function toPublicAdventureOverallEntry(e) {
  return {
    name: e.name,
    score: e.score,
    stars: e.stars,
    stagesCompleted: e.stagesCompleted,
    updatedAt: e.updatedAt,
  };
}

function buildPublicView(list, toPublic, lookup = {}) {
  const full = Array.isArray(list) ? list : [];
  const visible = full.slice(0, MAX_VISIBLE_ENTRIES).map(toPublic);
  const clientId = normalizeClientId(lookup.clientId);
  const normalized =
    typeof lookup.name === 'string' && lookup.name.trim()
      ? sanitizeName(lookup.name, '').toLocaleLowerCase('pt-BR')
      : '';

  let selfIdx = -1;
  if (clientId || normalized) {
    selfIdx = findEntryIndex(full, { clientId, normalized, prevNormalized: '' });
  }

  return {
    entries: visible,
    totalPlayers: full.length,
    selfRank: selfIdx >= 0 ? selfIdx + 1 : null,
    selfEntry: selfIdx >= 0 ? toPublic(full[selfIdx]) : null,
  };
}

function sortScoreEntries(list) {
  list.sort(
    (a, b) => b.score - a.score || b.supernovas - a.supernovas || a.updatedAt - b.updatedAt,
  );
}

function sortAdventureEntries(list) {
  list.sort((a, b) => b.score - a.score || b.stars - a.stars || a.updatedAt - b.updatedAt);
}

function sortAdventureOverallEntries(list) {
  list.sort(
    (a, b) =>
      b.stars - a.stars ||
      b.score - a.score ||
      b.stagesCompleted - a.stagesCompleted ||
      a.updatedAt - b.updatedAt,
  );
}

/**
 * Persistent leaderboard store for Daily, Solo (Classic & Hard), and per-stage Adventure.
 * Stores up to MAX_STORED_ENTRIES per board and returns Top MAX_VISIBLE_ENTRIES plus selfRank/totalPlayers.
 */
export function createLeaderboardStore({ dailyFile, boardsFile }) {
  /** @type {Record<string, Array<{ name: string; score: number; supernovas: number; moves: number; updatedAt: number; clientId?: string }>>} */
  let dailyLeaderboards = {};

  /** @type {{ solo: Array<any>; 'solo-hard': Array<any>; adventureOverall: Array<any>; adventure: Record<string, Array<any>> }} */
  let boards = { solo: [], 'solo-hard': [], adventureOverall: [], adventure: {} };

  function loadDaily() {
    try {
      if (dailyFile && fs.existsSync(dailyFile)) {
        const parsed = JSON.parse(fs.readFileSync(dailyFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          dailyLeaderboards = parsed;
        }
      }
    } catch {
      dailyLeaderboards = {};
    }
  }

  function saveDaily() {
    if (!dailyFile) return;
    try {
      const keys = Object.keys(dailyLeaderboards).sort().reverse();
      if (keys.length > MAX_DAILY_DAYS) {
        for (const oldKey of keys.slice(MAX_DAILY_DAYS)) {
          delete dailyLeaderboards[oldKey];
        }
      }
      fs.writeFileSync(dailyFile, JSON.stringify(dailyLeaderboards), 'utf8');
    } catch {
      // Ignore persistence errors on read-only filesystems
    }
  }

  function loadBoards() {
    try {
      if (boardsFile && fs.existsSync(boardsFile)) {
        const parsed = JSON.parse(fs.readFileSync(boardsFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          boards = {
            solo: Array.isArray(parsed.solo) ? parsed.solo : [],
            'solo-hard': Array.isArray(parsed['solo-hard']) ? parsed['solo-hard'] : [],
            adventureOverall: Array.isArray(parsed.adventureOverall)
              ? parsed.adventureOverall
              : [],
            adventure:
              parsed.adventure && typeof parsed.adventure === 'object' ? parsed.adventure : {},
          };
        }
      }
    } catch {
      boards = { solo: [], 'solo-hard': [], adventureOverall: [], adventure: {} };
    }
  }

  function saveBoards() {
    if (!boardsFile) return;
    try {
      fs.writeFileSync(boardsFile, JSON.stringify(boards), 'utf8');
    } catch {
      // Ignore persistence errors on read-only filesystems
    }
  }

  loadDaily();
  loadBoards();

  function upsertScoreList(list, payload) {
    const name = sanitizeName(payload.name, 'Viajante');
    const previousName =
      typeof payload.previousName === 'string' && payload.previousName.trim()
        ? sanitizeName(payload.previousName, '')
        : '';
    const clientId = normalizeClientId(payload.clientId);
    const score = clampInt(payload.score, 0, 9_999_999);
    const supernovas = clampInt(payload.supernovas, 0, 999);
    const moves = clampInt(payload.moves, 0, 9999);

    const next = Array.isArray(list) ? list.slice() : [];
    const normalized = name.toLocaleLowerCase('pt-BR');
    const prevNormalized = previousName ? previousName.toLocaleLowerCase('pt-BR') : '';
    const existingIdx = findEntryIndex(next, { clientId, normalized, prevNormalized });

    if (score <= 0 && existingIdx < 0) {
      return { entries: next, changed: false, lookup: { clientId, name } };
    }

    if (existingIdx >= 0) {
      const prev = next[existingIdx];
      const bestScore = Math.max(prev.score, score);
      const improved = score > prev.score;
      next[existingIdx] = {
        name,
        score: bestScore,
        supernovas: improved ? supernovas : Math.max(prev.supernovas, supernovas),
        moves: improved ? moves : prev.moves,
        updatedAt: improved ? Date.now() : prev.updatedAt,
        ...(clientId ? { clientId } : prev.clientId ? { clientId: prev.clientId } : {}),
      };
    } else {
      next.push({
        name,
        score,
        supernovas,
        moves,
        updatedAt: Date.now(),
        ...(clientId ? { clientId } : {}),
      });
    }

    sortScoreEntries(next);
    return {
      entries: next.slice(0, MAX_STORED_ENTRIES),
      changed: true,
      lookup: { clientId, name },
    };
  }

  function getDailyBoardView(dateKey, lookup = {}) {
    return buildPublicView(dailyLeaderboards[dateKey] || [], toPublicScoreEntry, lookup);
  }

  function submitDailyView(dateKey, payload) {
    const { entries, changed, lookup } = upsertScoreList(dailyLeaderboards[dateKey] || [], payload);
    if (changed) {
      dailyLeaderboards[dateKey] = entries;
      saveDaily();
    }
    return buildPublicView(dailyLeaderboards[dateKey] || entries, toPublicScoreEntry, lookup);
  }

  function getScoreBoardView(boardId, lookup = {}) {
    if (!SOLO_BOARDS.has(boardId)) {
      return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    }
    return buildPublicView(boards[boardId] || [], toPublicScoreEntry, lookup);
  }

  function submitScoreView(boardId, payload) {
    if (!SOLO_BOARDS.has(boardId)) {
      return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    }
    const { entries, changed, lookup } = upsertScoreList(boards[boardId] || [], payload);
    if (changed) {
      boards[boardId] = entries;
      saveBoards();
    }
    return buildPublicView(boards[boardId] || entries, toPublicScoreEntry, lookup);
  }

  function getAdventureBoardView(stageId, lookup = {}) {
    if (!STAGE_ID_RE.test(stageId)) {
      return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    }
    return buildPublicView(boards.adventure[stageId] || [], toPublicAdventureEntry, lookup);
  }

  function submitAdventureView(stageId, payload) {
    if (!STAGE_ID_RE.test(stageId)) {
      return { entries: [], totalPlayers: 0, selfRank: null, selfEntry: null };
    }
    const name = sanitizeName(payload.name, 'Viajante');
    const previousName =
      typeof payload.previousName === 'string' && payload.previousName.trim()
        ? sanitizeName(payload.previousName, '')
        : '';
    const clientId = normalizeClientId(payload.clientId);
    const score = clampInt(payload.score, 0, 9_999_999);
    const stars = clampInt(payload.stars, 1, 3);
    const moves = clampInt(payload.moves, 0, 9999);

    const next = Array.isArray(boards.adventure[stageId]) ? boards.adventure[stageId].slice() : [];
    const normalized = name.toLocaleLowerCase('pt-BR');
    const prevNormalized = previousName ? previousName.toLocaleLowerCase('pt-BR') : '';
    const existingIdx = findEntryIndex(next, { clientId, normalized, prevNormalized });

    if (score <= 0 && existingIdx < 0) {
      return buildPublicView(next, toPublicAdventureEntry, { clientId, name });
    }

    if (existingIdx >= 0) {
      const prev = next[existingIdx];
      const bestScore = Math.max(prev.score, score);
      const bestStars = Math.max(prev.stars || 1, stars);
      const improved = score > prev.score || bestStars > (prev.stars || 1);
      next[existingIdx] = {
        name,
        score: bestScore,
        stars: bestStars,
        moves: score > prev.score ? moves : prev.moves,
        updatedAt: improved ? Date.now() : prev.updatedAt,
        ...(clientId ? { clientId } : prev.clientId ? { clientId: prev.clientId } : {}),
      };
    } else {
      next.push({
        name,
        score,
        stars,
        moves,
        updatedAt: Date.now(),
        ...(clientId ? { clientId } : {}),
      });
    }

    sortAdventureEntries(next);
    boards.adventure[stageId] = next.slice(0, MAX_STORED_ENTRIES);
    saveBoards();
    return buildPublicView(boards.adventure[stageId], toPublicAdventureEntry, { clientId, name });
  }

  function getAdventureOverallView(lookup = {}) {
    return buildPublicView(boards.adventureOverall || [], toPublicAdventureOverallEntry, lookup);
  }

  function submitAdventureOverallView(payload) {
    const name = sanitizeName(payload.name, 'Viajante');
    const previousName =
      typeof payload.previousName === 'string' && payload.previousName.trim()
        ? sanitizeName(payload.previousName, '')
        : '';
    const clientId = normalizeClientId(payload.clientId);
    const score = clampInt(payload.score, 0, 9_999_999);
    const stars = clampInt(payload.stars, 0, 45);
    const stagesCompleted = clampInt(payload.stagesCompleted, 0, 15);

    const next = Array.isArray(boards.adventureOverall) ? boards.adventureOverall.slice() : [];
    const normalized = name.toLocaleLowerCase('pt-BR');
    const prevNormalized = previousName ? previousName.toLocaleLowerCase('pt-BR') : '';
    const existingIdx = findEntryIndex(next, { clientId, normalized, prevNormalized });

    if (score <= 0 && stars <= 0 && existingIdx < 0) {
      return buildPublicView(next, toPublicAdventureOverallEntry, { clientId, name });
    }

    if (existingIdx >= 0) {
      const prev = next[existingIdx];
      const bestStars = Math.max(prev.stars || 0, stars);
      const bestScore = Math.max(prev.score || 0, score);
      const bestStages = Math.max(prev.stagesCompleted || 0, stagesCompleted);
      const improved =
        bestStars > (prev.stars || 0) ||
        bestScore > (prev.score || 0) ||
        bestStages > (prev.stagesCompleted || 0);
      next[existingIdx] = {
        name,
        score: bestScore,
        stars: bestStars,
        stagesCompleted: bestStages,
        updatedAt: improved ? Date.now() : prev.updatedAt,
        ...(clientId ? { clientId } : prev.clientId ? { clientId: prev.clientId } : {}),
      };
    } else {
      next.push({
        name,
        score,
        stars,
        stagesCompleted,
        updatedAt: Date.now(),
        ...(clientId ? { clientId } : {}),
      });
    }

    sortAdventureOverallEntries(next);
    boards.adventureOverall = next.slice(0, MAX_STORED_ENTRIES);
    saveBoards();
    return buildPublicView(boards.adventureOverall, toPublicAdventureOverallEntry, {
      clientId,
      name,
    });
  }

  function renameInList(list, { clientId, name, prevNormalized }) {
    if (!Array.isArray(list) || list.length === 0) return false;
    const idx = findEntryIndex(list, {
      clientId,
      normalized: '',
      prevNormalized,
    });
    if (idx < 0) return false;
    const prev = list[idx];
    list[idx] = {
      ...prev,
      name,
      ...(clientId ? { clientId } : prev.clientId ? { clientId: prev.clientId } : {}),
    };
    return true;
  }

  function renamePlayer({ clientId: rawClientId, name: rawName, previousName: rawPrev, dateKey }) {
    const name = sanitizeName(rawName, 'Viajante');
    const previousName =
      typeof rawPrev === 'string' && rawPrev.trim() ? sanitizeName(rawPrev, '') : '';
    const clientId = normalizeClientId(rawClientId);
    const prevNormalized = previousName ? previousName.toLocaleLowerCase('pt-BR') : '';

    if (!clientId && !prevNormalized) {
      return { updated: false };
    }

    let boardsChanged = false;
    for (const boardId of SOLO_BOARDS) {
      if (renameInList(boards[boardId], { clientId, name, prevNormalized })) {
        boardsChanged = true;
      }
    }
    if (renameInList(boards.adventureOverall, { clientId, name, prevNormalized })) {
      boardsChanged = true;
    }
    for (const stageId of Object.keys(boards.adventure)) {
      if (renameInList(boards.adventure[stageId], { clientId, name, prevNormalized })) {
        boardsChanged = true;
      }
    }
    if (boardsChanged) {
      saveBoards();
    }

    let dailyChanged = false;
    if (dateKey && DATE_KEY_RE.test(dateKey)) {
      if (renameInList(dailyLeaderboards[dateKey], { clientId, name, prevNormalized })) {
        dailyChanged = true;
      }
    } else {
      for (const dk of Object.keys(dailyLeaderboards)) {
        if (renameInList(dailyLeaderboards[dk], { clientId, name, prevNormalized })) {
          dailyChanged = true;
        }
      }
    }
    if (dailyChanged) {
      saveDaily();
    }

    return { updated: boardsChanged || dailyChanged };
  }

  return {
    getDailyBoard: (dateKey) => getDailyBoardView(dateKey).entries,
    submitDaily: (dateKey, payload) => submitDailyView(dateKey, payload).entries,
    getScoreBoard: (boardId) => getScoreBoardView(boardId).entries,
    submitScore: (boardId, payload) => submitScoreView(boardId, payload).entries,
    getAdventureBoard: (stageId) => getAdventureBoardView(stageId).entries,
    submitAdventure: (stageId, payload) => submitAdventureView(stageId, payload).entries,
    getDailyBoardView,
    submitDailyView,
    getScoreBoardView,
    submitScoreView,
    getAdventureBoardView,
    submitAdventureView,
    getAdventureOverallView,
    submitAdventureOverallView,
    renamePlayer,
  };
}
