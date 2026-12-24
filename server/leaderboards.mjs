import fs from 'node:fs';
import { sanitizeName } from './rooms.mjs';

export const MAX_LEADERBOARD_ENTRIES = 10;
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

function toPublicScoreEntries(entries) {
  return (entries || []).map((e) => ({
    name: e.name,
    score: e.score,
    supernovas: e.supernovas,
    moves: e.moves,
    updatedAt: e.updatedAt,
  }));
}

function toPublicAdventureEntries(entries) {
  return (entries || []).map((e) => ({
    name: e.name,
    score: e.score,
    stars: e.stars,
    moves: e.moves,
    updatedAt: e.updatedAt,
  }));
}

function sortScoreEntries(list) {
  list.sort(
    (a, b) => b.score - a.score || b.supernovas - a.supernovas || a.updatedAt - b.updatedAt,
  );
}

function sortAdventureEntries(list) {
  list.sort((a, b) => b.score - a.score || b.stars - a.stars || a.updatedAt - b.updatedAt);
}

/**
 * Persistent leaderboard store for Daily, Solo (Classic & Hard), and per-stage Adventure.
 */
export function createLeaderboardStore({ dailyFile, boardsFile }) {
  /** @type {Record<string, Array<{ name: string; score: number; supernovas: number; moves: number; updatedAt: number; clientId?: string }>>} */
  let dailyLeaderboards = {};

  /** @type {{ solo: Array<any>; 'solo-hard': Array<any>; adventure: Record<string, Array<any>> }} */
  let boards = { solo: [], 'solo-hard': [], adventure: {} };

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
            adventure:
              parsed.adventure && typeof parsed.adventure === 'object' ? parsed.adventure : {},
          };
        }
      }
    } catch {
      boards = { solo: [], 'solo-hard': [], adventure: {} };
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
      return { entries: next, changed: false };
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
    return { entries: next.slice(0, MAX_LEADERBOARD_ENTRIES), changed: true };
  }

  function getDailyBoard(dateKey) {
    return toPublicScoreEntries(dailyLeaderboards[dateKey] || []);
  }

  function submitDaily(dateKey, payload) {
    const { entries, changed } = upsertScoreList(dailyLeaderboards[dateKey] || [], payload);
    if (changed) {
      dailyLeaderboards[dateKey] = entries;
      saveDaily();
    }
    return toPublicScoreEntries(dailyLeaderboards[dateKey] || entries);
  }

  function getScoreBoard(boardId) {
    if (!SOLO_BOARDS.has(boardId)) return [];
    return toPublicScoreEntries(boards[boardId] || []);
  }

  function submitScore(boardId, payload) {
    if (!SOLO_BOARDS.has(boardId)) return [];
    const { entries, changed } = upsertScoreList(boards[boardId] || [], payload);
    if (changed) {
      boards[boardId] = entries;
      saveBoards();
    }
    return toPublicScoreEntries(boards[boardId] || entries);
  }

  function getAdventureBoard(stageId) {
    if (!STAGE_ID_RE.test(stageId)) return [];
    return toPublicAdventureEntries(boards.adventure[stageId] || []);
  }

  function submitAdventure(stageId, payload) {
    if (!STAGE_ID_RE.test(stageId)) return [];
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
      return toPublicAdventureEntries(next);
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
    boards.adventure[stageId] = next.slice(0, MAX_LEADERBOARD_ENTRIES);
    saveBoards();
    return toPublicAdventureEntries(boards.adventure[stageId]);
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
    getDailyBoard,
    submitDaily,
    getScoreBoard,
    submitScore,
    getAdventureBoard,
    submitAdventure,
    renamePlayer,
  };
}
