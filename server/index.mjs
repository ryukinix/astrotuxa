import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStatsStore } from './stats.mjs';
import { createRoomManager, sanitizeName } from './rooms.mjs';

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
const STATS_DATA_FILE =
  process.env.STATS_DATA_FILE ||
  path.join(path.dirname(DAILY_LEADERBOARD_FILE), 'usage-stats.json');
const statsStore = createStatsStore(STATS_DATA_FILE);
const MAX_DAILY_ENTRIES = 10;
const MAX_DAILY_DAYS = 30;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** @type {Record<string, Array<{ name: string; score: number; supernovas: number; moves: number; updatedAt: number; clientId?: string }>>} */
let dailyLeaderboards = {};
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;

function toPublicDailyEntries(entries) {
  return (entries || []).map((e) => ({
    name: e.name,
    score: e.score,
    supernovas: e.supernovas,
    moves: e.moves,
    updatedAt: e.updatedAt,
  }));
}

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
    const entries = toPublicDailyEntries(dailyLeaderboards[dateKey] || []);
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
        const previousName =
          typeof parsed.previousName === 'string' && parsed.previousName.trim()
            ? sanitizeName(parsed.previousName, '')
            : '';
        const rawClientId = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : '';
        const clientId = CLIENT_ID_RE.test(rawClientId) ? rawClientId : '';
        const score = Math.max(0, Math.min(9_999_999, Math.floor(Number(parsed.score) || 0)));
        const supernovas = Math.max(0, Math.min(999, Math.floor(Number(parsed.supernovas) || 0)));
        const moves = Math.max(0, Math.min(9999, Math.floor(Number(parsed.moves) || 0)));

        const list = Array.isArray(dailyLeaderboards[dateKey])
          ? dailyLeaderboards[dateKey].slice()
          : [];
        const normalized = name.toLocaleLowerCase('pt-BR');
        const prevNormalized = previousName ? previousName.toLocaleLowerCase('pt-BR') : '';

        let existingIdx = -1;
        if (clientId) {
          existingIdx = list.findIndex((e) => e.clientId && e.clientId === clientId);
        }
        if (existingIdx < 0 && prevNormalized) {
          existingIdx = list.findIndex(
            (e) =>
              (!e.clientId || e.clientId === clientId) &&
              e.name.toLocaleLowerCase('pt-BR') === prevNormalized,
          );
        }
        if (existingIdx < 0) {
          existingIdx = list.findIndex(
            (e) =>
              (!e.clientId || !clientId || e.clientId === clientId) &&
              e.name.toLocaleLowerCase('pt-BR') === normalized,
          );
        }

        if (score <= 0 && existingIdx < 0) {
          sendJson(res, 200, { dateKey, entries: toPublicDailyEntries(list) }, true);
          return;
        }

        if (existingIdx >= 0) {
          const prev = list[existingIdx];
          const bestScore = Math.max(prev.score, score);
          const improved = score > prev.score;
          list[existingIdx] = {
            name,
            score: bestScore,
            supernovas: improved ? supernovas : Math.max(prev.supernovas, supernovas),
            moves: improved ? moves : prev.moves,
            updatedAt: improved ? Date.now() : prev.updatedAt,
            ...(clientId ? { clientId } : prev.clientId ? { clientId: prev.clientId } : {}),
          };
        } else {
          list.push({
            name,
            score,
            supernovas,
            moves,
            updatedAt: Date.now(),
            ...(clientId ? { clientId } : {}),
          });
        }

        list.sort((a, b) => b.score - a.score || b.supernovas - a.supernovas || a.updatedAt - b.updatedAt);
        dailyLeaderboards[dateKey] = list.slice(0, MAX_DAILY_ENTRIES);
        saveDailyLeaderboards();

        sendJson(
          res,
          200,
          { dateKey, entries: toPublicDailyEntries(dailyLeaderboards[dateKey]) },
          true,
        );
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON payload.' }, true);
      }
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
