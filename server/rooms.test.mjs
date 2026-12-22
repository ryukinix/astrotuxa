import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomManager } from './rooms.mjs';

function createFakeWs() {
  const ws = new EventEmitter();
  ws.readyState = 1;
  ws.sent = [];
  ws.send = (raw) => {
    ws.sent.push(JSON.parse(raw));
  };
  ws.close = () => {
    if (ws.readyState === 3) return;
    ws.readyState = 3;
    ws.emit('close');
  };
  ws.terminate = () => {
    ws.close();
  };
  ws.receive = (payload) => {
    ws.emit('message', JSON.stringify(payload));
  };
  return ws;
}

describe('Multiplayer room manager & reconnection (server/rooms.mjs)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows competitive player to disconnect, reconnect, sync updated score/board, and receive queued disruptions', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 60_000 });
    const ws1 = createFakeWs();
    const ws2 = createFakeWs();
    manager.handleConnection(ws1);
    manager.handleConnection(ws2);

    ws1.receive({ type: 'create_room', mode: 'comp', compFormat: 'survival', name: 'Sirius' });
    const created = ws1.sent.at(-1);
    expect(created.type).toBe('room_created');
    expect(created.reconnectToken).toBeTruthy();

    ws2.receive({ type: 'join_room', code: created.code, name: 'Vega' });
    const start1 = ws1.sent.find((m) => m.type === 'game_start');
    const start2 = ws2.sent.find((m) => m.type === 'game_start');
    expect(start1).toBeTruthy();
    expect(start2).toBeTruthy();
    expect(start2.reconnectToken).toBeTruthy();

    // Player 2 minimizes the app and their socket drops unexpectedly.
    ws2.close();

    // Room must remain alive and Player 1 receives peer_disconnected (not peer_left).
    expect(manager.rooms.has(created.code)).toBe(true);
    const disconnMsg = ws1.sent.at(-1);
    expect(disconnMsg.type).toBe('peer_disconnected');
    expect(disconnMsg.name).toBe('Vega');
    expect(disconnMsg.players.find((p) => p.name === 'Vega').connected).toBe(false);

    // Meanwhile Player 1 keeps playing and triggers a Supernova disruption.
    ws1.receive({
      type: 'comp_progress',
      score: 450,
      supernovas: 1,
      moves: 12,
      gameOver: false,
      lastEvent: 'Supernova!',
    });

    // Player 2 comes back on a new WebSocket with updated local score & board.
    const ws2Reconnected = createFakeWs();
    manager.handleConnection(ws2Reconnected);
    const boardSnap = Array.from({ length: 6 }, () => Array(6).fill(null));
    boardSnap[0][0] = 3;
    ws2Reconnected.receive({
      type: 'rejoin_room',
      code: created.code,
      token: start2.reconnectToken,
      progress: {
        score: 320,
        supernovas: 0,
        moves: 9,
        gameOver: false,
        lastEvent: null,
        board: boardSnap,
      },
    });

    const rejoinOk = ws2Reconnected.sent.find((m) => m.type === 'rejoin_ok');
    expect(rejoinOk).toBeTruthy();
    expect(rejoinOk.started).toBe(true);
    expect(rejoinOk.slot).toBe(1);
    expect(rejoinOk.players.find((p) => p.name === 'Sirius').score).toBe(450);
    expect(rejoinOk.players.find((p) => p.name === 'Vega').score).toBe(320);
    expect(rejoinOk.players.find((p) => p.name === 'Vega').connected).toBe(true);

    // Queued Supernova disruption from while Player 2 was minimized is delivered on rejoin.
    const disruption = ws2Reconnected.sent.find((m) => m.type === 'comp_disruption');
    expect(disruption).toBeTruthy();
    expect(disruption.fromName).toBe('Sirius');

    // Player 1 receives peer_reconnected with Player 2's unfrozen score & board.
    const peerReconn = ws1.sent.at(-1);
    expect(peerReconn.type).toBe('peer_reconnected');
    expect(peerReconn.players.find((p) => p.name === 'Vega').score).toBe(320);
    expect(peerReconn.players.find((p) => p.name === 'Vega').board[0][0]).toBe(3);

    // Subsequent moves from Player 2 continue syncing normally.
    ws2Reconnected.receive({
      type: 'comp_progress',
      score: 510,
      supernovas: 0,
      moves: 13,
      gameOver: false,
    });
    const compState = ws1.sent.at(-1);
    expect(compState.type).toBe('comp_state');
    expect(compState.players.find((p) => p.name === 'Vega').score).toBe(510);

    manager.destroy();
  });

  it('restores authoritative gameState and turnIndex on co-op reconnect', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 60_000 });
    const ws1 = createFakeWs();
    const ws2 = createFakeWs();
    manager.handleConnection(ws1);
    manager.handleConnection(ws2);

    ws1.receive({ type: 'create_room', mode: 'coop', name: 'Orion' });
    const created = ws1.sent.at(-1);
    ws2.receive({ type: 'join_room', code: created.code, name: 'Lyra' });

    const start1 = ws1.sent.find((m) => m.type === 'game_start');
    const start2 = ws2.sent.find((m) => m.type === 'game_start');
    expect(start1.gameState).toBeTruthy();

    // Player 2 drops before Player 1 makes a move.
    ws2.close();
    ws1.receive({ type: 'coop_place', row: 0, col: 0 });

    const ws2Back = createFakeWs();
    manager.handleConnection(ws2Back);
    ws2Back.receive({
      type: 'rejoin_room',
      code: created.code,
      token: start2.reconnectToken,
    });

    const rejoinOk = ws2Back.sent.find((m) => m.type === 'rejoin_ok');
    expect(rejoinOk).toBeTruthy();
    expect(rejoinOk.mode).toBe('coop');
    expect(rejoinOk.turnIndex).toBe(1);
    expect(rejoinOk.gameState.moves).toBe(1);

    manager.destroy();
  });

  it('keeps room alive when host briefly minimizes while waiting for peer', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 60_000 });
    const ws1 = createFakeWs();
    manager.handleConnection(ws1);

    ws1.receive({ type: 'create_room', mode: 'comp', name: 'Altair' });
    const created = ws1.sent.at(-1);

    // Host switches to WhatsApp to share the invite link and socket drops.
    ws1.close();
    expect(manager.rooms.has(created.code)).toBe(true);

    const ws1Back = createFakeWs();
    manager.handleConnection(ws1Back);
    ws1Back.receive({
      type: 'rejoin_room',
      code: created.code,
      token: created.reconnectToken,
    });
    const rejoinOk = ws1Back.sent.find((m) => m.type === 'rejoin_ok');
    expect(rejoinOk).toBeTruthy();
    expect(rejoinOk.started).toBe(false);

    // 2nd player joins and starts the game normally.
    const ws2 = createFakeWs();
    manager.handleConnection(ws2);
    ws2.receive({ type: 'join_room', code: created.code, name: 'Rigel' });
    expect(ws1Back.sent.some((m) => m.type === 'game_start')).toBe(true);
    expect(ws2.sent.some((m) => m.type === 'game_start')).toBe(true);

    manager.destroy();
  });

  it('removes player after grace period expires and rejects late rejoin', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 10_000 });
    const ws1 = createFakeWs();
    const ws2 = createFakeWs();
    manager.handleConnection(ws1);
    manager.handleConnection(ws2);

    ws1.receive({ type: 'create_room', mode: 'comp', name: 'Polaris' });
    const created = ws1.sent.at(-1);
    ws2.receive({ type: 'join_room', code: created.code, name: 'Deneb' });
    const start2 = ws2.sent.find((m) => m.type === 'game_start');

    ws2.close();
    vi.advanceTimersByTime(10_000);

    const leftMsg = ws1.sent.at(-1);
    expect(leftMsg.type).toBe('peer_left');
    expect(leftMsg.name).toBe('Deneb');

    const lateWs = createFakeWs();
    manager.handleConnection(lateWs);
    lateWs.receive({
      type: 'rejoin_room',
      code: created.code,
      token: start2.reconnectToken,
    });
    expect(lateWs.sent.at(-1).type).toBe('rejoin_failed');

    manager.destroy();
  });

  it('removes player immediately on explicit leave_room and responds to ping with pong', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 60_000 });
    const ws1 = createFakeWs();
    const ws2 = createFakeWs();
    manager.handleConnection(ws1);
    manager.handleConnection(ws2);

    ws1.receive({ type: 'ping' });
    expect(ws1.sent.at(-1).type).toBe('pong');

    ws1.receive({ type: 'create_room', mode: 'comp', name: 'Antares' });
    const created = ws1.sent.at(-1);
    ws2.receive({ type: 'join_room', code: created.code, name: 'Spica' });

    ws2.receive({ type: 'leave_room' });
    expect(ws1.sent.at(-1).type).toBe('peer_left');

    manager.destroy();
  });

  it('enforces room compAttacks options and queues enabled comp_attack events during disconnect', () => {
    vi.useFakeTimers();
    const manager = createRoomManager({ graceMs: 60_000 });
    const ws1 = createFakeWs();
    const ws2 = createFakeWs();
    manager.handleConnection(ws1);
    manager.handleConnection(ws2);

    ws1.receive({
      type: 'create_room',
      mode: 'comp',
      name: 'Nova',
      compAttacks: {
        supernovaDebris: true,
        constellationLock: true,
        hypernovaGravity: false,
        overdriveOrbitLock: false,
      },
    });
    const created = ws1.sent.at(-1);
    expect(created.compAttacks).toEqual({
      supernovaDebris: true,
      constellationLock: true,
      hypernovaGravity: false,
      overdriveOrbitLock: false,
    });

    ws2.receive({ type: 'join_room', code: created.code, name: 'Quasar' });
    const start2 = ws2.sent.find((m) => m.type === 'game_start');
    expect(start2.compAttacks.hypernovaGravity).toBe(false);

    // Disabled attack (gravity) must NOT be forwarded.
    ws1.receive({ type: 'comp_attack', attack: { kind: 'gravity', debrisCount: 2 } });
    expect(ws2.sent.some((m) => m.type === 'comp_attack')).toBe(false);

    // Enabled attack (constellation lock) is forwarded immediately.
    ws1.receive({
      type: 'comp_attack',
      attack: {
        kind: 'lock',
        cells: [
          { row: 1, col: 1 },
          { row: 1, col: 2 },
          { row: 1, col: 3 },
          { row: 2, col: 2 },
        ],
        turns: 2,
      },
    });
    const lockMsg = ws2.sent.at(-1);
    expect(lockMsg.type).toBe('comp_attack');
    expect(lockMsg.attack.kind).toBe('lock');
    expect(lockMsg.attack.cells).toHaveLength(4);
    expect(lockMsg.attack.turns).toBe(2);

    // Enabled attack sent while opponent is disconnected is queued and delivered on rejoin.
    ws2.close();
    ws1.receive({ type: 'comp_attack', attack: { kind: 'debris', count: 1 } });

    const ws2Back = createFakeWs();
    manager.handleConnection(ws2Back);
    ws2Back.receive({
      type: 'rejoin_room',
      code: created.code,
      token: start2.reconnectToken,
    });
    const queued = ws2Back.sent.find((m) => m.type === 'comp_attack');
    expect(queued).toBeTruthy();
    expect(queued.attack).toEqual({ kind: 'debris', count: 1 });

    manager.destroy();
  });
});
