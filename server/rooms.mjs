import crypto from 'node:crypto';
import {
  GRID_SIZE,
  createInitialState,
  placeTile,
  sanitizeCompAttacks,
  swapHoldPiece,
} from '../shared/engine.mjs';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULT_RECONNECT_GRACE_MS = 120_000;
const MAX_QUEUED_DISRUPTIONS = 5;
const MAX_QUEUED_ATTACKS = 8;

function sanitizeCompAttack(raw, compAttacks) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind;
  if (kind === 'debris') {
    if (!compAttacks.supernovaDebris) return null;
    const count = Math.max(1, Math.min(3, Math.floor(Number(raw.count) || 1)));
    return { kind: 'debris', count };
  }
  if (kind === 'lock') {
    if (!compAttacks.constellationLock) return null;
    if (!Array.isArray(raw.cells) || raw.cells.length === 0) return null;
    const cells = [];
    for (const c of raw.cells.slice(0, 12)) {
      const r = Number(c?.row);
      const col = Number(c?.col);
      if (Number.isInteger(r) && Number.isInteger(col) && r >= 0 && r < GRID_SIZE && col >= 0 && col < GRID_SIZE) {
        cells.push({ row: r, col });
      }
    }
    if (cells.length === 0) return null;
    const turns = Math.max(1, Math.min(4, Math.floor(Number(raw.turns) || 2)));
    return { kind: 'lock', cells, turns };
  }
  if (kind === 'gravity') {
    if (!compAttacks.hypernovaGravity) return null;
    const debrisCount = Math.max(0, Math.min(3, Math.floor(Number(raw.debrisCount) || 0)));
    return { kind: 'gravity', debrisCount };
  }
  if (kind === 'orbit_lock') {
    if (!compAttacks.overdriveOrbitLock) return null;
    const turns = Math.max(1, Math.min(4, Math.floor(Number(raw.turns) || 2)));
    return { kind: 'orbit_lock', turns };
  }
  return null;
}

export function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .trim()
    .slice(0, 16);
  return cleaned || fallback;
}

export function sanitizeBoardSnapshot(raw) {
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

function sanitizeLockedCells(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 36)) {
    const r = Number(item?.row);
    const c = Number(item?.col);
    const turns = Math.floor(Number(item?.turns) || 0);
    if (
      Number.isInteger(r) &&
      Number.isInteger(c) &&
      r >= 0 &&
      r < GRID_SIZE &&
      c >= 0 &&
      c < GRID_SIZE &&
      turns > 0
    ) {
      out.push({ row: r, col: c, turns: Math.min(10, turns) });
    }
  }
  return out;
}

function sanitizeMoveFx(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const seq = Math.max(0, Math.floor(Number(raw.seq) || 0));
  if (seq <= 0) return null;
  const placedCells = Array.isArray(raw.placedCells) ? raw.placedCells.slice(0, 4) : [];
  const mergedCells = Array.isArray(raw.mergedCells) ? raw.mergedCells.slice(0, 12) : [];
  const mergingTiles = Array.isArray(raw.mergingTiles) ? raw.mergingTiles.slice(0, 36) : [];
  const explosions = Array.isArray(raw.explosions) ? raw.explosions.slice(0, 6) : [];
  const constellations = Array.isArray(raw.constellations) ? raw.constellations.slice(0, 6) : [];
  return {
    seq,
    placedCells,
    mergedCells,
    mergingTiles,
    explosions,
    constellations,
    pointsGained: Math.max(0, Math.floor(Number(raw.pointsGained) || 0)),
    starsCreated: Math.max(0, Math.floor(Number(raw.starsCreated) || 0)),
    chainCount: Math.max(0, Math.floor(Number(raw.chainCount) || 0)),
  };
}

function generateReconnectToken() {
  return crypto.randomBytes(16).toString('hex');
}

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

export function createRoomManager(options = {}) {
  const graceMs =
    typeof options.graceMs === 'number' && options.graceMs >= 0
      ? options.graceMs
      : DEFAULT_RECONNECT_GRACE_MS;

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

  function broadcast(room, payload, excludeWs = null) {
    for (const player of room.players) {
      if (player.ws && player.ws !== excludeWs) {
        send(player.ws, payload);
      }
    }
    if (Array.isArray(room.spectators)) {
      for (const spec of room.spectators) {
        if (spec.ws && spec.ws !== excludeWs) {
          send(spec.ws, payload);
        }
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
      connected: Boolean(p.connected),
      lastEvent: p.lastEvent || null,
      board: room.mode === 'comp' ? p.board || null : null,
      lockedCells: room.mode === 'comp' ? p.lockedCells || [] : [],
      lastFx: room.mode === 'comp' ? p.lastFx || null : null,
    }));
  }

  function clearPlayerTimer(player) {
    if (player && player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }
  }

  function finalizePlayerRemoval(room, leaving) {
    clearPlayerTimer(leaving);
    if (!rooms.has(room.code)) return;
    if (!room.players.includes(leaving)) return;

    room.players = room.players.filter((p) => p !== leaving);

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
      rooms.delete(room.code);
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

  function removeSpectator(room, ws) {
    if (!Array.isArray(room.spectators)) return false;
    if (!room.spectators.some((s) => s.ws === ws)) return false;
    room.spectators = room.spectators.filter((s) => s.ws !== ws);
    broadcast(room, {
      type: 'spectator_count',
      count: room.spectators.length,
    });
    return true;
  }

  function leaveRoomImmediate(ws) {
    const code = ws._roomCode;
    if (!code) return;
    const room = rooms.get(code);
    ws._roomCode = null;
    ws._isSpectator = false;
    ws._playerToken = null;
    if (!room) return;

    if (removeSpectator(room, ws)) return;

    const leaving = room.players.find((p) => p.ws === ws);
    if (!leaving) return;
    leaving.ws = null;
    leaving.connected = false;
    finalizePlayerRemoval(room, leaving);
  }

  function handleSocketDisconnect(ws) {
    const code = ws._roomCode;
    if (!code) return;
    const room = rooms.get(code);
    ws._roomCode = null;
    ws._isSpectator = false;
    ws._playerToken = null;
    if (!room) return;

    // Spectators leaving never disrupt active players.
    if (removeSpectator(room, ws)) return;

    // Ignore stale sockets that were already replaced by a reconnected socket.
    const player = room.players.find((p) => p.ws === ws);
    if (!player) return;

    player.ws = null;
    player.connected = false;

    if (graceMs <= 0) {
      finalizePlayerRemoval(room, player);
      return;
    }

    broadcast(room, {
      type: 'peer_disconnected',
      slot: player.slot,
      name: player.name,
      graceMs,
      players: publicPlayers(room),
    });

    clearPlayerTimer(player);
    player.disconnectTimer = setTimeout(() => {
      player.disconnectTimer = null;
      if (!player.connected) {
        finalizePlayerRemoval(room, player);
      }
    }, graceMs);
  }

  function applyCompProgress(room, player, payload) {
    const prevSupernovas = player.supernovas;
    player.score = Math.max(0, Number(payload.score) || 0);
    player.supernovas = Math.max(0, Number(payload.supernovas) || 0);
    player.moves = Math.max(0, Number(payload.moves) || 0);
    player.gameOver = Boolean(payload.gameOver);
    player.lastEvent = payload.lastEvent ? String(payload.lastEvent).slice(0, 64) : null;
    if (payload.board !== undefined) {
      player.board = sanitizeBoardSnapshot(payload.board);
    }
    if (payload.lockedCells !== undefined) {
      player.lockedCells = sanitizeLockedCells(payload.lockedCells);
    }
    if (payload.lastFx !== undefined) {
      player.lastFx = sanitizeMoveFx(payload.lastFx);
    }

    // Supernova disruption: legacy fallback when client does not send explicit `comp_attack`.
    const addedSupernovas = Math.max(0, player.supernovas - prevSupernovas);
    if (addedSupernovas > 0 && !payload.attacksHandled && room.compAttacks?.supernovaDebris) {
      const opp = room.players.find((p) => p !== player);
      if (opp && !opp.gameOver) {
        for (let i = 0; i < addedSupernovas; i++) {
          if (opp.connected && opp.ws && opp.ws.readyState === 1) {
            send(opp.ws, {
              type: 'comp_disruption',
              fromName: player.name,
            });
          } else if (opp.pendingDisruptions.length < MAX_QUEUED_DISRUPTIONS) {
            opp.pendingDisruptions.push(player.name);
          }
        }
      }
    }
  }

  function handleConnection(ws) {
    ws._roomCode = null;
    ws._isSpectator = false;
    ws._playerToken = null;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        send(ws, { type: 'error', message: 'Mensagem inválida.' });
        return;
      }

      if (msg.type === 'ping') {
        ws.isAlive = true;
        send(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'create_room') {
        leaveRoomImmediate(ws);
        const mode = msg.mode === 'comp' ? 'comp' : 'coop';
        const compFormat = msg.compFormat === 'blitz' ? 'blitz' : 'survival';
        const compAttacks = sanitizeCompAttacks(msg.compAttacks);
        const hardMode = Boolean(msg.hardMode);
        const code = generateRoomCode();
        const name = sanitizeName(msg.name, 'Astronauta 1');
        const token = generateReconnectToken();
        const player = {
          ws,
          token,
          slot: 0,
          name,
          score: 0,
          supernovas: 0,
          moves: 0,
          gameOver: false,
          connected: true,
          disconnectTimer: null,
          pendingDisruptions: [],
          pendingAttacks: [],
          lastEvent: null,
          board: null,
        };
        const room = {
          code,
          mode,
          compFormat,
          compAttacks,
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
        ws._playerToken = token;
        send(ws, {
          type: 'room_created',
          code,
          mode,
          compFormat,
          compAttacks,
          hardMode,
          slot: 0,
          reconnectToken: token,
          players: publicPlayers(room),
        });
        return;
      }

      if (msg.type === 'join_room') {
        leaveRoomImmediate(ws);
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
            compAttacks: room.compAttacks,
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

        const token = generateReconnectToken();
        const player = {
          ws,
          token,
          slot: 1,
          name,
          score: 0,
          supernovas: 0,
          moves: 0,
          gameOver: false,
          connected: true,
          disconnectTimer: null,
          pendingDisruptions: [],
          pendingAttacks: [],
          lastEvent: null,
          board: null,
        };
        room.players.push(player);
        ws._roomCode = code;
        ws._playerToken = token;

        // Start the match immediately when 2nd player joins.
        room.started = true;
        room.players.forEach((p) => {
          p.score = 0;
          p.supernovas = 0;
          p.moves = 0;
          p.gameOver = false;
          p.lastEvent = null;
          p.board = null;
          p.lockedCells = [];
          p.lastFx = null;
          p.pendingDisruptions = [];
          p.pendingAttacks = [];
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
            compAttacks: room.compAttacks,
            hardMode: Boolean(room.hardMode),
            seed: room.seed,
            endsAt: room.endsAt,
            slot: p.slot,
            reconnectToken: p.token,
            players: publicPlayers(room),
            gameState: room.gameState,
            turnIndex: room.turnIndex,
          });
        }
        return;
      }

      if (msg.type === 'rejoin_room') {
        const code = String(msg.code || '')
          .trim()
          .toUpperCase();
        const token = typeof msg.token === 'string' ? msg.token.trim() : '';

        if (ws._roomCode && ws._roomCode !== code) {
          leaveRoomImmediate(ws);
        }

        const room = rooms.get(code);
        const player = room && token ? room.players.find((p) => p.token === token) : null;
        if (!room || !player) {
          send(ws, {
            type: 'rejoin_failed',
            message: 'A sala não existe mais ou o tempo de reconexão expirou.',
          });
          return;
        }

        clearPlayerTimer(player);

        // Detach any stale/half-open previous socket so its close event won't drop this player.
        if (player.ws && player.ws !== ws) {
          const oldWs = player.ws;
          oldWs._roomCode = null;
          oldWs._playerToken = null;
          oldWs._isSpectator = false;
          try {
            if (typeof oldWs.terminate === 'function') {
              oldWs.terminate();
            } else if (typeof oldWs.close === 'function') {
              oldWs.close();
            }
          } catch {
            // Ignore close errors on stale sockets
          }
        }

        player.ws = ws;
        player.connected = true;
        ws._roomCode = room.code;
        ws._playerToken = player.token;
        ws._isSpectator = false;

        if (room.mode === 'comp' && room.started && msg.progress && typeof msg.progress === 'object') {
          applyCompProgress(room, player, msg.progress);
        }

        send(ws, {
          type: 'rejoin_ok',
          code: room.code,
          mode: room.mode,
          compFormat: room.compFormat,
          compAttacks: room.compAttacks,
          hardMode: Boolean(room.hardMode),
          seed: room.seed,
          endsAt: room.endsAt,
          slot: player.slot,
          started: room.started,
          reconnectToken: player.token,
          players: publicPlayers(room),
          gameState: room.gameState,
          turnIndex: room.turnIndex,
          spectatorCount: room.spectators.length,
        });

        // Flush any supernova disruptions or attacks queued while the player was disconnected.
        if (room.mode === 'comp' && !player.gameOver && player.pendingDisruptions.length > 0) {
          const queued = player.pendingDisruptions.splice(0);
          for (const fromName of queued) {
            send(ws, {
              type: 'comp_disruption',
              fromName,
            });
          }
        }
        if (room.mode === 'comp' && !player.gameOver && player.pendingAttacks.length > 0) {
          const queuedAttacks = player.pendingAttacks.splice(0);
          for (const item of queuedAttacks) {
            send(ws, {
              type: 'comp_attack',
              fromName: item.fromName,
              attack: item.attack,
            });
          }
        }

        broadcast(
          room,
          {
            type: 'peer_reconnected',
            slot: player.slot,
            name: player.name,
            players: publicPlayers(room),
          },
          ws,
        );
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
            constellations: result.constellations,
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

        applyCompProgress(room, player, msg);

        broadcast(room, {
          type: 'comp_state',
          players: publicPlayers(room),
        });
        return;
      }

      if (msg.type === 'comp_attack') {
        const code = ws._roomCode;
        const room = code ? rooms.get(code) : null;
        if (!room || room.mode !== 'comp' || !room.started) return;

        const player = room.players.find((p) => p.ws === ws);
        if (!player) return;

        const cleanAttack = sanitizeCompAttack(msg.attack, room.compAttacks);
        if (!cleanAttack) return;

        const opp = room.players.find((p) => p !== player);
        if (!opp || opp.gameOver) return;

        if (opp.connected && opp.ws && opp.ws.readyState === 1) {
          send(opp.ws, {
            type: 'comp_attack',
            fromName: player.name,
            attack: cleanAttack,
          });
        } else if (opp.pendingAttacks.length < MAX_QUEUED_ATTACKS) {
          opp.pendingAttacks.push({ fromName: player.name, attack: cleanAttack });
        }
        return;
      }

      if (msg.type === 'rematch') {
        const code = ws._roomCode;
        const room = code ? rooms.get(code) : null;
        if (!room || room.players.length < 2) return;
        if (room.players.some((p) => !p.connected)) {
          send(ws, {
            type: 'error',
            message: 'Aguarde o outro jogador reconectar para iniciar a revanche.',
          });
          return;
        }

        room.started = true;
        room.players.forEach((p) => {
          p.score = 0;
          p.supernovas = 0;
          p.moves = 0;
          p.gameOver = false;
          p.lastEvent = null;
          p.board = null;
          p.lockedCells = [];
          p.lastFx = null;
          p.pendingDisruptions = [];
          p.pendingAttacks = [];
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
            compAttacks: room.compAttacks,
            hardMode: Boolean(room.hardMode),
            seed: room.seed,
            endsAt: room.endsAt,
            slot: p.slot,
            reconnectToken: p.token,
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
            compAttacks: room.compAttacks,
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
        leaveRoomImmediate(ws);
      }
    });

    ws.on('close', () => {
      handleSocketDisconnect(ws);
    });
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

  function destroy() {
    for (const room of rooms.values()) {
      for (const player of room.players) {
        clearPlayerTimer(player);
      }
    }
    rooms.clear();
  }

  return {
    rooms,
    handleConnection,
    getLiveMetrics,
    destroy,
  };
}
