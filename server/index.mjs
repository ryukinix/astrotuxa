import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  createInitialState,
  placeTile,
  swapHoldPiece,
} from '../shared/engine.mjs';
import { createStatsStore } from './stats.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8764);
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** @type {Map<string, any>} */
const rooms = new Map();

const DAILY_LEADERBOARD_FILE =
  process.env.DAILY_DATA_FILE || path.join(os.tmpdir(), 'astrotuxa-daily-leaderboard.json');
const STATS_DATA_FILE =
  process.env.STATS_DATA_FILE ||
  path.join(path.dirname(DAILY_LEADERBOARD_FILE), 'usage-stats.json');
const statsStore = createStatsStore(STATS_DATA_FILE);
const MAX_DAILY_ENTRIES = 10;
const MAX_DAILY_DAYS = 30;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** @type {Record<string, Array<{ name: string; score: number; supernovas: number; moves: number; updatedAt: number }>>} */
let dailyLeaderboards = {};

function loadDailyLeaderboards() {
  try {
    if (fs.existsSync(DAILY_LEADERBOARD_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DAILY_LEADERBOARD_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        dailyLeaderboards = parsed;
      }
    }
  } catch {
    dailyLeaderboards = {};
  }
}

function saveDailyLeaderboards() {
  try {
    const keys = Object.keys(dailyLeaderboards).sort().reverse();
    if (keys.length > MAX_DAILY_DAYS) {
      for (const oldKey of keys.slice(MAX_DAILY_DAYS)) {
        delete dailyLeaderboards[oldKey];
      }
    }
    fs.writeFileSync(DAILY_LEADERBOARD_FILE, JSON.stringify(dailyLeaderboards), 'utf8');
  } catch {
    // Ignore persistence errors on read-only filesystems
  }
}

loadDailyLeaderboards();

function sendJson(res, statusCode, payload, cors = false) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  };
  if (cors) {
    headers['Access-Control-Allow-Origin'] = '*';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(payload));
}

function handleDailyApi(req, res, dateKey) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (!DATE_KEY_RE.test(dateKey)) {
    sendJson(res, 400, { error: 'Invalid date key.' }, true);
    return;
  }

  if (req.method === 'GET') {
    const entries = dailyLeaderboards[dateKey] || [];
    sendJson(res, 200, { dateKey, entries }, true);
    return;
  }

  if (req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const name = sanitizeName(parsed.name, 'Viajante');
        const score = Math.max(0, Math.min(9_999_999, Math.floor(Number(parsed.score) || 0)));
        const supernovas = Math.max(0, Math.min(999, Math.floor(Number(parsed.supernovas) || 0)));
        const moves = Math.max(0, Math.min(9999, Math.floor(Number(parsed.moves) || 0)));

        if (score <= 0) {
          sendJson(res, 400, { error: 'Score must be greater than zero.' }, true);
          return;
        }

        const list = Array.isArray(dailyLeaderboards[dateKey])
          ? dailyLeaderboards[dateKey].slice()
          : [];
        const normalized = name.toLocaleLowerCase('pt-BR');
        const existingIdx = list.findIndex(
          (e) => e.name.toLocaleLowerCase('pt-BR') === normalized,
        );

        if (existingIdx >= 0) {
          if (score > list[existingIdx].score) {
            list[existingIdx] = { name, score, supernovas, moves, updatedAt: Date.now() };
          }
        } else {
          list.push({ name, score, supernovas, moves, updatedAt: Date.now() });
        }

        list.sort((a, b) => b.score - a.score || b.supernovas - a.supernovas || a.updatedAt - b.updatedAt);
        dailyLeaderboards[dateKey] = list.slice(0, MAX_DAILY_ENTRIES);
        saveDailyLeaderboards();

        sendJson(res, 200, { dateKey, entries: dailyLeaderboards[dateKey] }, true);
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON payload.' }, true);
      }
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function getLiveMetrics() {
  let activePlayers = 0;
  let activeSpectators = 0;
  for (const room of rooms.values()) {
    activePlayers += Array.isArray(room.players) ? room.players.length : 0;
    activeSpectators += Array.isArray(room.spectators) ? room.spectators.length : 0;
  }
  return {
    activeRooms: rooms.size,
    activePlayers,
    activeSpectators,
  };
}

function handleStatsApi(req, res, pathname) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (pathname === '/api/stats' && req.method === 'GET') {
    sendJson(res, 200, statsStore.getSummary(getLiveMetrics()), true);
    return;
  }

  if (pathname === '/api/stats/event' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const outcome = statsStore.recordEvent(parsed);
        if (!outcome.accepted) {
          sendJson(res, 400, { ok: false, error: outcome.reason || 'Invalid event.' }, true);
          return;
        }
        sendJson(res, 202, { ok: true }, true);
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON payload.' }, true);
      }
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .trim()
    .slice(0, 16);
  return cleaned || fallback;
}

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function sanitizeBoardSnapshot(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const out = [];
  for (let r = 0; r < 6; r++) {
    const row = raw[r];
    if (!Array.isArray(row) || row.length !== 6) return null;
    const cleanRow = [];
    for (let c = 0; c < 6; c++) {
      const v = row[c];
      cleanRow.push(Number.isInteger(v) && v >= 1 && v <= 7 ? v : null);
    }
    out.push(cleanRow);
  }
  return out;
}

function broadcast(room, payload) {
  for (const player of room.players) {
    send(player.ws, payload);
  }
  if (Array.isArray(room.spectators)) {
    for (const spec of room.spectators) {
      send(spec.ws, payload);
    }
  }
}

function publicPlayers(room) {
  return room.players.map((p) => ({
    slot: p.slot,
    name: p.name,
    score: p.score,
    supernovas: p.supernovas,
    moves: p.moves,
    gameOver: p.gameOver,
    lastEvent: p.lastEvent || null,
    board: room.mode === 'comp' ? p.board || null : null,
  }));
}

function removeClientFromRoom(ws) {
  const code = ws._roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws._roomCode = null;
  ws._isSpectator = false;
  if (!room) return;

  // Spectators leaving never disrupt active players.
  if (Array.isArray(room.spectators) && room.spectators.some((s) => s.ws === ws)) {
    room.spectators = room.spectators.filter((s) => s.ws !== ws);
    broadcast(room, {
      type: 'spectator_count',
      count: room.spectators.length,
    });
    return;
  }

  const leaving = room.players.find((p) => p.ws === ws);
  room.players = room.players.filter((p) => p.ws !== ws);

  if (room.players.length === 0) {
    if (Array.isArray(room.spectators)) {
      for (const spec of room.spectators) {
        spec.ws._roomCode = null;
        spec.ws._isSpectator = false;
        send(spec.ws, {
          type: 'peer_left',
          name: leaving?.name || 'Jogador',
          players: [],
        });
      }
    }
    rooms.delete(code);
    return;
  }

  // Re-index remaining player to slot 0 and notify everyone in the room.
  room.players.forEach((p, idx) => {
    p.slot = idx;
  });
  room.started = false;
  broadcast(room, {
    type: 'peer_left',
    name: leaving?.name || 'Jogador',
    players: publicPlayers(room),
  });
}

const DEFAULT_ASSETLINKS_FINGERPRINTS = [
  '12:83:75:BA:DC:E5:C5:37:67:9C:E5:80:E5:EC:71:9D:42:86:AA:F2:C5:45:81:6B:77:D5:37:2E:47:71:63:5A',
];

function getAssetLinksPayload() {
  const extra = String(process.env.ASSETLINKS_SHA256 || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const fingerprints = Array.from(new Set([...DEFAULT_ASSETLINKS_FINGERPRINTS, ...extra]));
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'dev.manoel.astrotuxa',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

function handleStatic(req, res) {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname === '/.well-known/assetlinks.json') {
    sendJson(res, 200, getAssetLinksPayload(), true);
    return;
  }

  if (urlObj.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (urlObj.pathname === '/api/stats' || urlObj.pathname === '/api/stats/event') {
    handleStatsApi(req, res, urlObj.pathname);
    return;
  }

  const dailyMatch = urlObj.pathname.match(/^\/api\/daily\/([^/]+)$/);
  if (dailyMatch) {
    handleDailyApi(req, res, decodeURIComponent(dailyMatch[1]));
    return;
  }

  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === '/') reqPath = '/index.html';

  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(DIST_DIR, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('AstroTuxa frontend build not found. Run npm run build.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const baseName = path.basename(filePath);
  const headers = { 'Content-Type': mime };
  if (baseName === 'sw.js' || baseName === 'index.html' || baseName === 'manifest.webmanifest') {
    headers['Cache-Control'] = 'no-cache';
  } else if (reqPath.startsWith('/assets/')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(handleStatic);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws._roomCode = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      send(ws, { type: 'error', message: 'Mensagem inválida.' });
      return;
    }

    if (msg.type === 'create_room') {
      removeClientFromRoom(ws);
      const mode = msg.mode === 'comp' ? 'comp' : 'coop';
      const compFormat = msg.compFormat === 'blitz' ? 'blitz' : 'survival';
      const hardMode = Boolean(msg.hardMode);
      const code = generateRoomCode();
      const name = sanitizeName(msg.name, 'Astronauta 1');
      const player = {
        ws,
        slot: 0,
        name,
        score: 0,
        supernovas: 0,
        moves: 0,
        gameOver: false,
        lastEvent: null,
        board: null,
      };
      const room = {
        code,
        mode,
        compFormat,
        hardMode,
        seed: null,
        endsAt: null,
        players: [player],
        spectators: [],
        started: false,
        gameState: null,
        turnIndex: 0,
        starterIndex: 0,
      };
      rooms.set(code, room);
      ws._roomCode = code;
      send(ws, {
        type: 'room_created',
        code,
        mode,
        compFormat,
        hardMode,
        slot: 0,
        players: publicPlayers(room),
      });
      return;
    }

    if (msg.type === 'join_room') {
      removeClientFromRoom(ws);
      const code = String(msg.code || '')
        .trim()
        .toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(ws, { type: 'error', message: `Sala "${code}" não encontrada.` });
        return;
      }
      if (room.players.length >= 2) {
        const specName = sanitizeName(msg.name, 'Espectador');
        room.spectators.push({ ws, name: specName });
        ws._roomCode = code;
        ws._isSpectator = true;
        send(ws, {
          type: 'spectator_join',
          code: room.code,
          mode: room.mode,
          compFormat: room.compFormat,
          hardMode: Boolean(room.hardMode),
          endsAt: room.endsAt,
          players: publicPlayers(room),
          gameState: room.gameState,
          turnIndex: room.turnIndex,
          spectatorCount: room.spectators.length,
        });
        broadcast(room, {
          type: 'spectator_count',
          count: room.spectators.length,
        });
        return;
      }

      const name = sanitizeName(msg.name, 'Astronauta 2');
      const normalized = name.toLocaleLowerCase('pt-BR');
      const nameTaken = room.players.some(
        (p) => p.name.toLocaleLowerCase('pt-BR') === normalized,
      );
      if (nameTaken) {
        send(ws, {
          type: 'error',
          message: `Já existe um jogador chamado "${name}" nesta sala. Escolha outro apelido.`,
        });
        return;
      }

      const player = {
        ws,
        slot: 1,
        name,
        score: 0,
        supernovas: 0,
        moves: 0,
        gameOver: false,
        lastEvent: null,
        board: null,
      };
      room.players.push(player);
      ws._roomCode = code;

      // Start the match immediately when 2nd player joins.
      room.started = true;
      room.players.forEach((p) => {
        p.score = 0;
        p.supernovas = 0;
        p.moves = 0;
        p.gameOver = false;
        p.lastEvent = null;
      });

      if (room.mode === 'coop') {
        room.gameState = createInitialState(Math.random, { hardMode: Boolean(room.hardMode) });
        room.turnIndex = 0;
        room.starterIndex = 0;
        room.seed = null;
        room.endsAt = null;
      } else {
        room.seed = Math.floor(Math.random() * 2147483647) + 1;
        room.endsAt = room.compFormat === 'blitz' ? Date.now() + 180_000 : null;
      }

      for (const p of room.players) {
        send(p.ws, {
          type: 'game_start',
          code: room.code,
          mode: room.mode,
          compFormat: room.compFormat,
          hardMode: Boolean(room.hardMode),
          seed: room.seed,
          endsAt: room.endsAt,
          slot: p.slot,
          players: publicPlayers(room),
          gameState: room.gameState,
          turnIndex: room.turnIndex,
        });
      }
      return;
    }

    if (msg.type === 'coop_place') {
      const code = ws._roomCode;
      const room = code ? rooms.get(code) : null;
      if (!room || room.mode !== 'coop' || !room.started || !room.gameState) return;

      const player = room.players.find((p) => p.ws === ws);
      if (!player || player.slot !== room.turnIndex) {
        send(ws, { type: 'error', message: 'Aguarde a sua vez!' });
        return;
      }

      const row = Number(msg.row);
      const col = Number(msg.col);
      const orientation = Number.isInteger(Number(msg.orientation))
        ? Number(msg.orientation)
        : undefined;
      if (!Number.isInteger(row) || !Number.isInteger(col)) return;

      const result = placeTile(room.gameState, row, col, Math.random, orientation);
      if (!result.placed) return;

      room.gameState = result.state;
      room.turnIndex = (room.turnIndex + 1) % room.players.length;

      broadcast(room, {
        type: 'coop_state',
        gameState: room.gameState,
        turnIndex: room.turnIndex,
        lastMove: {
          bySlot: player.slot,
          byName: player.name,
          placedCells: result.placedCells,
          pointsGained: result.pointsGained,
          mergePoints: result.mergePoints,
          explosionPoints: result.explosionPoints,
          mergedCells: result.mergedCells,
          mergingTiles: result.mergingTiles,
          explosions: result.explosions,
          starsCreated: result.starsCreated,
          chainCount: result.chainCount,
        },
      });
      return;
    }

    if (msg.type === 'coop_hold') {
      const code = ws._roomCode;
      const room = code ? rooms.get(code) : null;
      if (!room || room.mode !== 'coop' || !room.started || !room.gameState) return;
      const player = room.players.find((p) => p.ws === ws);
      if (!player || player.slot !== room.turnIndex) return;

      const res = swapHoldPiece(room.gameState);
      if (!res.swapped) return;
      room.gameState = res.state;
      broadcast(room, {
        type: 'coop_state',
        gameState: room.gameState,
        turnIndex: room.turnIndex,
      });
      return;
    }

    if (msg.type === 'comp_progress') {
      const code = ws._roomCode;
      const room = code ? rooms.get(code) : null;
      if (!room || room.mode !== 'comp' || !room.started) return;

      const player = room.players.find((p) => p.ws === ws);
      if (!player) return;

      const prevSupernovas = player.supernovas;
      player.score = Math.max(0, Number(msg.score) || 0);
      player.supernovas = Math.max(0, Number(msg.supernovas) || 0);
      player.moves = Math.max(0, Number(msg.moves) || 0);
      player.gameOver = Boolean(msg.gameOver);
      player.lastEvent = msg.lastEvent ? String(msg.lastEvent).slice(0, 64) : null;
      if (msg.board !== undefined) {
        player.board = sanitizeBoardSnapshot(msg.board);
      }

      broadcast(room, {
        type: 'comp_state',
        players: publicPlayers(room),
      });

      // Supernova disruption: send 1 cosmic debris tile to the opponent!
      if (player.supernovas > prevSupernovas) {
        const opp = room.players.find((p) => p.ws !== ws);
        if (opp && !opp.gameOver) {
          send(opp.ws, {
            type: 'comp_disruption',
            fromName: player.name,
          });
        }
      }
      return;
    }

    if (msg.type === 'rematch') {
      const code = ws._roomCode;
      const room = code ? rooms.get(code) : null;
      if (!room || room.players.length < 2) return;

      room.started = true;
      room.players.forEach((p) => {
        p.score = 0;
        p.supernovas = 0;
        p.moves = 0;
        p.gameOver = false;
        p.lastEvent = null;
        p.board = null;
      });

      if (room.mode === 'coop') {
        room.gameState = createInitialState(Math.random, { hardMode: Boolean(room.hardMode) });
        room.starterIndex = (room.starterIndex + 1) % room.players.length;
        room.turnIndex = room.starterIndex;
        room.seed = null;
        room.endsAt = null;
      } else {
        room.seed = Math.floor(Math.random() * 2147483647) + 1;
        room.endsAt = room.compFormat === 'blitz' ? Date.now() + 180_000 : null;
      }

      for (const p of room.players) {
        send(p.ws, {
          type: 'game_start',
          code: room.code,
          mode: room.mode,
          compFormat: room.compFormat,
          hardMode: Boolean(room.hardMode),
          seed: room.seed,
          endsAt: room.endsAt,
          slot: p.slot,
          players: publicPlayers(room),
          gameState: room.gameState,
          turnIndex: room.turnIndex,
          spectatorCount: room.spectators.length,
        });
      }
      for (const spec of room.spectators) {
        send(spec.ws, {
          type: 'spectator_join',
          code: room.code,
          mode: room.mode,
          compFormat: room.compFormat,
          hardMode: Boolean(room.hardMode),
          endsAt: room.endsAt,
          players: publicPlayers(room),
          gameState: room.gameState,
          turnIndex: room.turnIndex,
          spectatorCount: room.spectators.length,
        });
      }
      return;
    }

    if (msg.type === 'leave_room') {
      removeClientFromRoom(ws);
    }
  });

  ws.on('close', () => {
    removeClientFromRoom(ws);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`AstroTuxa server listening on http://${HOST}:${PORT}`);
});

function handleShutdown() {
  statsStore.flush();
  process.exit(0);
}

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
