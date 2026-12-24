import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStatsStore } from './stats.mjs';
import { createRoomManager } from './rooms.mjs';
import {
  createLeaderboardStore,
  DATE_KEY_RE,
  SOLO_BOARDS,
  STAGE_ID_RE,
} from './leaderboards.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 8764);
const HOST = '0.0.0.0';
const WS_HEARTBEAT_INTERVAL_MS = 25_000;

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

const roomManager = createRoomManager();

const DAILY_LEADERBOARD_FILE =
  process.env.DAILY_DATA_FILE || path.join(os.tmpdir(), 'astrotuxa-daily-leaderboard.json');
const LEADERBOARDS_DATA_FILE =
  process.env.LEADERBOARDS_DATA_FILE ||
  path.join(path.dirname(DAILY_LEADERBOARD_FILE), 'leaderboards.json');
const STATS_DATA_FILE =
  process.env.STATS_DATA_FILE ||
  path.join(path.dirname(DAILY_LEADERBOARD_FILE), 'usage-stats.json');
const statsStore = createStatsStore(STATS_DATA_FILE);
const leaderboardStore = createLeaderboardStore({
  dailyFile: DAILY_LEADERBOARD_FILE,
  boardsFile: LEADERBOARDS_DATA_FILE,
});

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

function sendCorsNoContent(res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end();
}

function readJsonBody(req, res, onParsed) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 4096) req.destroy();
  });
  req.on('end', () => {
    try {
      const parsed = JSON.parse(body || '{}');
      onParsed(parsed && typeof parsed === 'object' ? parsed : {});
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON payload.' }, true);
    }
  });
}

function handleDailyApi(req, res, dateKey, urlObj) {
  if (req.method === 'OPTIONS') {
    sendCorsNoContent(res);
    return;
  }

  if (!DATE_KEY_RE.test(dateKey)) {
    sendJson(res, 400, { error: 'Invalid date key.' }, true);
    return;
  }

  if (req.method === 'GET') {
    const view = leaderboardStore.getDailyBoardView(dateKey, {
      clientId: urlObj.searchParams.get('clientId') || '',
      name: urlObj.searchParams.get('name') || '',
    });
    sendJson(res, 200, { dateKey, ...view }, true);
    return;
  }

  if (req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const view = leaderboardStore.submitDailyView(dateKey, parsed);
      sendJson(res, 200, { dateKey, ...view }, true);
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function handleSoloLeaderboardApi(req, res, boardId, urlObj) {
  if (req.method === 'OPTIONS') {
    sendCorsNoContent(res);
    return;
  }
  if (!SOLO_BOARDS.has(boardId)) {
    sendJson(res, 404, { error: 'Unknown leaderboard.' }, true);
    return;
  }
  if (req.method === 'GET') {
    const view = leaderboardStore.getScoreBoardView(boardId, {
      clientId: urlObj.searchParams.get('clientId') || '',
      name: urlObj.searchParams.get('name') || '',
    });
    sendJson(res, 200, { board: boardId, ...view }, true);
    return;
  }
  if (req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const view = leaderboardStore.submitScoreView(boardId, parsed);
      sendJson(res, 200, { board: boardId, ...view }, true);
    });
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function handleAdventureOverallApi(req, res, urlObj) {
  if (req.method === 'OPTIONS') {
    sendCorsNoContent(res);
    return;
  }
  if (req.method === 'GET') {
    const view = leaderboardStore.getAdventureOverallView({
      clientId: urlObj.searchParams.get('clientId') || '',
      name: urlObj.searchParams.get('name') || '',
    });
    sendJson(res, 200, { board: 'adventure-overall', ...view }, true);
    return;
  }
  if (req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const view = leaderboardStore.submitAdventureOverallView(parsed);
      sendJson(res, 200, { board: 'adventure-overall', ...view }, true);
    });
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function handleAdventureLeaderboardApi(req, res, stageId, urlObj) {
  if (req.method === 'OPTIONS') {
    sendCorsNoContent(res);
    return;
  }
  if (!STAGE_ID_RE.test(stageId)) {
    sendJson(res, 400, { error: 'Invalid stage ID.' }, true);
    return;
  }
  if (req.method === 'GET') {
    const view = leaderboardStore.getAdventureBoardView(stageId, {
      clientId: urlObj.searchParams.get('clientId') || '',
      name: urlObj.searchParams.get('name') || '',
    });
    sendJson(res, 200, { board: 'adventure', stageId, ...view }, true);
    return;
  }
  if (req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const view = leaderboardStore.submitAdventureView(stageId, parsed);
      sendJson(res, 200, { board: 'adventure', stageId, ...view }, true);
    });
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function handleLeaderboardRenameApi(req, res) {
  if (req.method === 'OPTIONS') {
    sendCorsNoContent(res);
    return;
  }
  if (req.method === 'POST') {
    readJsonBody(req, res, (parsed) => {
      const result = leaderboardStore.renamePlayer(parsed);
      sendJson(res, 200, { ok: true, updated: result.updated }, true);
    });
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed.' }, true);
}

function getLiveMetrics() {
  return roomManager.getLiveMetrics();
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

const DEFAULT_ASSETLINKS_FINGERPRINTS = [
  '12:83:75:BA:DC:E5:C5:37:67:9C:E5:80:E5:EC:71:9D:42:86:AA:F2:C5:45:81:6B:77:D5:37:2E:47:71:63:5A',
  '81:5A:1A:42:5E:59:07:6A:99:97:D6:63:9E:9F:07:BD:A9:E1:C4:0D:14:6A:24:93:CB:F2:82:CF:71:45:35:9C',
  'BC:C8:82:EC:FA:2B:B4:C8:4A:68:D1:2E:81:26:78:C3:DC:14:3E:84:C9:97:BB:1E:C6:E1:26:07:55:97:95:27',
  '36:C5:35:91:19:DD:DD:60:DC:EF:07:F6:72:49:B5:4F:C0:F3:CD:2B:BE:FC:62:DB:DE:CA:00:1F:4D:86:8C:80',
];

function getAssetLinksPayload() {
  const extra = String(process.env.ASSETLINKS_SHA256 || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const fingerprints = Array.from(new Set([...DEFAULT_ASSETLINKS_FINGERPRINTS, ...extra]));
  return [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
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
    res.end(JSON.stringify({ ok: true, rooms: roomManager.rooms.size }));
    return;
  }

  if (urlObj.pathname === '/api/stats' || urlObj.pathname === '/api/stats/event') {
    handleStatsApi(req, res, urlObj.pathname);
    return;
  }

  const dailyMatch = urlObj.pathname.match(/^\/api\/daily\/([^/]+)$/);
  if (dailyMatch) {
    handleDailyApi(req, res, decodeURIComponent(dailyMatch[1]), urlObj);
    return;
  }

  if (urlObj.pathname === '/api/leaderboard/rename') {
    handleLeaderboardRenameApi(req, res);
    return;
  }

  const soloBoardMatch = urlObj.pathname.match(/^\/api\/leaderboard\/(solo|solo-hard)$/);
  if (soloBoardMatch) {
    handleSoloLeaderboardApi(req, res, soloBoardMatch[1], urlObj);
    return;
  }

  if (urlObj.pathname === '/api/leaderboard/adventure/overall') {
    handleAdventureOverallApi(req, res, urlObj);
    return;
  }

  const advBoardMatch = urlObj.pathname.match(/^\/api\/leaderboard\/adventure\/([^/]+)$/);
  if (advBoardMatch) {
    handleAdventureLeaderboardApi(req, res, decodeURIComponent(advBoardMatch[1]), urlObj);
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
  roomManager.handleConnection(ws);
});

const heartbeatTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, WS_HEARTBEAT_INTERVAL_MS);

wss.on('close', () => {
  clearInterval(heartbeatTimer);
});

server.listen(PORT, HOST, () => {
  console.log(`AstroTuxa server listening on http://${HOST}:${PORT}`);
});

function handleShutdown() {
  clearInterval(heartbeatTimer);
  roomManager.destroy();
  statsStore.flush();
  process.exit(0);
}

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
