import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  applyBlackHole,
  createInitialState,
  placeTile,
  swapHoldPiece,
} from '../shared/engine.mjs';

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

function broadcast(room, payload) {
  for (const player of room.players) {
    send(player.ws, payload);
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
  }));
}

function removeClientFromRoom(ws) {
  const code = ws._roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws._roomCode = null;
  if (!room) return;

  const leaving = room.players.find((p) => p.ws === ws);
  room.players = room.players.filter((p) => p.ws !== ws);

  if (room.players.length === 0) {
    rooms.delete(code);
    return;
  }

  // Re-index remaining player to slot 0 and notify them.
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

function handleStatic(req, res) {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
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
      };
      const room = {
        code,
        mode,
        compFormat,
        seed: null,
        endsAt: null,
        players: [player],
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
        send(ws, { type: 'error', message: `Sala "${code}" já está cheia.` });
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
        room.gameState = createInitialState();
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

    if (msg.type === 'coop_black_hole') {
      const code = ws._roomCode;
      const room = code ? rooms.get(code) : null;
      if (!room || room.mode !== 'coop' || !room.started || !room.gameState) return;
      const player = room.players.find((p) => p.ws === ws);
      if (!player || player.slot !== room.turnIndex) return;

      const row = Number(msg.row);
      const col = Number(msg.col);
      if (!Number.isInteger(row) || !Number.isInteger(col)) return;
      const res = applyBlackHole(room.gameState, row, col);
      if (!res.used) return;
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
      });

      if (room.mode === 'coop') {
        room.gameState = createInitialState();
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
