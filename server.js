import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  decodeBufferToText,
  groupMT5DealsToTrades,
  parseAndConvertMT5Report,
} from './src/utils/mt5Core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
const DIST_DIR = path.resolve(__dirname, 'dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const MT5_CONNECTIONS_PATH = path.join(DATA_DIR, 'mt5_connections.json');
const MT5_DOWNLOADS_DIR = path.resolve(__dirname, 'integrations', 'mt5');
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_SSE_CLIENTS = 100;
const API_AUTH_TOKEN = typeof process.env.API_AUTH_TOKEN === 'string' ? process.env.API_AUTH_TOKEN : '';
const IS_CLOUD_RUN = Boolean(process.env.K_SERVICE);

const ALLOWED_CURRENCIES = new Set(['USD', 'INR', 'EUR', 'GBP']);

const MT5_ALLOWED_DOWNLOADS = new Map([
  ['TradeZellaBridge.mq5', 'text/plain; charset=utf-8'],
  ['mt5_local_sync.py', 'text/x-python; charset=utf-8'],
  ['README.md', 'text/markdown; charset=utf-8'],
]);

const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const extraAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.mq5': 'text/plain; charset=utf-8',
};

/* ---------- Input Coercion & Validation Helpers ---------- */
function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toNonNegativeFinite(val) {
  const n = toFiniteNumber(val);
  return n !== null && n >= 0 ? n : null;
}

function normalizeStringField(val, maxLen) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function normalizeLogin(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    val = String(Math.trunc(val));
  } else if (typeof val !== 'string') {
    return '';
  }
  const s = val.trim().slice(0, 40);
  if (!s || s === '0') return '';
  return s;
}

function normalizeCurrency(val) {
  if (typeof val !== 'string') return '';
  const upper = val.trim().toUpperCase().slice(0, 3);
  return ALLOWED_CURRENCIES.has(upper) ? upper : '';
}

function parseBreakevenThreshold(val, fallback = 15) {
  const n = toNonNegativeFinite(val);
  return n !== null ? n : fallback;
}

function formatByteLimit(bytes) {
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)}MB`;
  }
  if (bytes >= 1024 && bytes % 1024 === 0) {
    return `${bytes / 1024}KB`;
  }
  return `${bytes} bytes`;
}

/* ---------- SSE Real-Time Broadcast Hub ---------- */
const sseClients = new Set();

function pruneDeadSseClients() {
  for (const res of sseClients) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
    }
  }
}

function broadcastSSE(eventName, payload) {
  if (sseClients.size === 0) return;
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    if (res.writableEnded || res.destroyed) {
      sseClients.delete(res);
      continue;
    }
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
      try {
        res.destroy();
      } catch {
        // Ignore
      }
    }
  }
}

const sseHeartbeat = setInterval(() => {
  broadcastSSE('heartbeat', { ts: new Date().toISOString() });
}, 25000);
sseHeartbeat.unref();

/* ---------- HTTP / Security / JSON Helpers ---------- */
function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
  );
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (LOCAL_ORIGIN_RE.test(origin) || extraAllowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-MT5-Key');
    res.setHeader('Access-Control-Max-Age', '600');
    return true;
  }
  return false;
}

function checkApiAuth(req, res) {
  if (API_AUTH_TOKEN) {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !/^Bearer\s+/i.test(authHeader)) {
      sendJson(res, 401, { error: 'Unauthorized: Bearer token required' });
      return false;
    }
    const provided = authHeader.replace(/^Bearer\s+/i, '').trim();
    const expectedHash = crypto.createHash('sha256').update(API_AUTH_TOKEN, 'utf8').digest();
    const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
    if (!provided || !crypto.timingSafeEqual(expectedHash, providedHash)) {
      sendJson(res, 401, { error: 'Unauthorized: Invalid bearer token' });
      return false;
    }
    return true;
  }
  if (IS_CLOUD_RUN) {
    sendJson(res, 503, { error: 'Server authentication is not configured (API_AUTH_TOKEN missing).' });
    return false;
  }
  return true;
}

function hasJsonContentType(req) {
  const ct = req.headers['content-type'];
  if (typeof ct !== 'string') return false;
  return /^application\/json\b/i.test(ct.trim());
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendJsonError(req, res, err, fallbackMessage = 'Bad request', extraFields = {}) {
  const code = err && typeof err.statusCode === 'number' ? err.statusCode : 400;
  if (code >= 500) console.error('[server] Request error:', err);
  const payload = { ...extraFields, error: err instanceof Error ? err.message : fallbackMessage };
  if (code === 413) {
    res.once('finish', () => {
      if (!req.destroyed) req.destroy();
    });
    res.once('close', () => {
      if (!req.destroyed) req.destroy();
    });
    sendJson(res, 413, payload, { Connection: 'close' });
    return;
  }
  sendJson(res, code, payload);
}

function sendText(res, statusCode, text, contentType = 'text/plain; charset=utf-8') {
  if (res.headersSent) return;
  const buf = Buffer.from(text, 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Content-Length': buf.byteLength,
  });
  res.end(buf);
}

function readJsonBody(req, limitBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req.headers['content-length'];
    const declaredLength =
      contentLengthHeader !== undefined ? Number(contentLengthHeader) : NaN;
    const hasDeclaredBody =
      (Number.isFinite(declaredLength) && declaredLength > 0) ||
      Boolean(req.headers['transfer-encoding']);

    if (Number.isFinite(declaredLength) && declaredLength > limitBytes) {
      req.pause();
      const err = new Error(`Payload exceeds ${formatByteLimit(limitBytes)} limit`);
      err.statusCode = 413;
      reject(err);
      return;
    }

    if (hasDeclaredBody && !hasJsonContentType(req)) {
      req.pause();
      const err = new Error('Content-Type must be application/json');
      err.statusCode = 415;
      reject(err);
      return;
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > limitBytes) {
        req.pause();
        const err = new Error(`Payload exceeds ${formatByteLimit(limitBytes)} limit`);
        err.statusCode = 413;
        fail(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw.trim()) {
          const err = new Error('Empty JSON body');
          err.statusCode = 400;
          fail(err);
          return;
        }
        if (!hasJsonContentType(req)) {
          const err = new Error('Content-Type must be application/json');
          err.statusCode = 415;
          fail(err);
          return;
        }
        settled = true;
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON body');
        err.statusCode = 400;
        fail(err);
      }
    });

    req.on('aborted', () => {
      const err = new Error('Request aborted');
      err.statusCode = 400;
      fail(err);
    });

    req.on('error', (err) => {
      fail(err);
    });
  });
}

function sanitizeJsonValue(value, depth = 0) {
  if (depth > 32) {
    const err = new Error('JSON nesting depth limit exceeded');
    err.statusCode = 400;
    throw err;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      if (val === undefined) continue;
      clean[key] = sanitizeJsonValue(val, depth + 1);
    }
    return clean;
  }
  return null;
}

/* ---------- Atomic File Persistence ---------- */
let writeChain = Promise.resolve();
function enqueueWrite(task) {
  const next = writeChain.then(task, task);
  writeChain = next.catch(() => {});
  return next;
}

async function writeFileAtomically(filePath, payload) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const serialized = JSON.stringify(payload);
  const base = path.basename(filePath, '.json');
  const tmpName = `${base}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = path.join(DATA_DIR, tmpName);
  try {
    await fs.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    try {
      await fs.unlink(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
    throw err;
  }
  return Buffer.byteLength(serialized, 'utf8');
}

async function snapshotFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return { exists: true, content };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false, content: '' };
    throw err;
  }
}

async function restoreFile(filePath, snapshot) {
  if (!snapshot.exists) {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore if already absent
    }
    return;
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  const base = path.basename(filePath, '.json');
  const tmpName = `${base}.rollback.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const tmpPath = path.join(DATA_DIR, tmpName);
  try {
    await fs.writeFile(tmpPath, snapshot.content, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    try {
      await fs.unlink(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
    console.error(`[server] Rollback failed for ${filePath}:`, err);
  }
}

async function writeDualFilesWithRollback(firstPath, firstPayload, secondPath, secondPayload) {
  const firstSnapshot = await snapshotFile(firstPath);
  const bytes = await writeFileAtomically(firstPath, firstPayload);
  try {
    await writeFileAtomically(secondPath, secondPayload);
  } catch (err) {
    await restoreFile(firstPath, firstSnapshot);
    throw err;
  }
  return bytes;
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return fallback;
    throw err;
  }
}

async function readStoreRaw() {
  return readJsonFile(STORE_PATH, null);
}

function makeEmptyStore() {
  return {
    version: 1,
    mt5SyncSeq: 0,
    lastUpdatedAt: new Date().toISOString(),
    trades: [],
    accounts: [],
    settings: {
      currency: 'USD',
      breakevenThreshold: 15,
      defaultViewMode: 'dollars',
      theme: 'light',
      privacyMode: false,
      commissionPerContract: 2.1,
    },
  };
}

async function readConnections() {
  const data = await readJsonFile(MT5_CONNECTIONS_PATH, { connections: [] });
  return Array.isArray(data?.connections) ? data.connections : [];
}

async function saveConnections(connections) {
  await writeFileAtomically(MT5_CONNECTIONS_PATH, {
    connections,
    updatedAt: new Date().toISOString(),
  });
}

/* ---------- MT5 API Key Crypto Helpers ---------- */
function generateApiKey() {
  const plain = `tz_mt5_${crypto.randomBytes(24).toString('base64url')}`;
  return {
    plain,
    hash: hashApiKey(plain),
    preview: `${plain.slice(0, 11)}...${plain.slice(-4)}`,
  };
}

function hashApiKey(plain) {
  return crypto.createHash('sha256').update(String(plain), 'utf8').digest('hex');
}

function extractRequestApiKey(req) {
  const headerKey = req.headers['x-mt5-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

function findConnectionByKey(connections, plainKey) {
  if (!plainKey) return null;
  const candidateBuf = Buffer.from(hashApiKey(plainKey), 'hex');
  for (const conn of connections) {
    if (!conn?.apiKeyHash) continue;
    let storedBuf;
    try {
      storedBuf = Buffer.from(conn.apiKeyHash, 'hex');
    } catch {
      continue;
    }
    if (storedBuf.length !== candidateBuf.length) continue;
    if (crypto.timingSafeEqual(storedBuf, candidateBuf)) {
      return conn;
    }
  }
  return null;
}

function toSafeConnection(conn) {
  const lastHb = conn.lastHeartbeatAt ? Date.parse(conn.lastHeartbeatAt) : 0;
  const alive = lastHb > 0 && Date.now() - lastHb < 5 * 60 * 1000;
  const derivedStatus = conn.lastError
    ? 'error'
    : conn.lastSyncAt
      ? alive
        ? 'connected'
        : 'idle'
      : 'waiting';
  return {
    id: conn.id,
    accountId: conn.accountId,
    name: conn.name,
    broker: conn.broker,
    server: conn.server || '',
    login: conn.login || '',
    currency: conn.currency || 'USD',
    apiKeyPreview: conn.apiKeyPreview || '',
    syncStatus: conn.syncStatus || derivedStatus,
    liveState: derivedStatus,
    lastSyncAt: conn.lastSyncAt || null,
    lastHeartbeatAt: conn.lastHeartbeatAt || null,
    lastError: conn.lastError || null,
    syncedTrades: Number(conn.syncedTrades) || 0,
    openPositions: Number(conn.openPositions) || 0,
    balance: Number(conn.balance) || 0,
    equity: Number(conn.equity) || 0,
    leverage: conn.leverage || null,
    tradeMode: conn.tradeMode || null,
    source: conn.source || 'ea',
    createdAt: conn.createdAt,
    updatedAt: conn.updatedAt,
  };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function mergeConvertedTradesIntoStore(store, converted, accountId, accountMeta = {}) {
  if (!Array.isArray(store.trades)) store.trades = [];
  if (!Array.isArray(store.accounts)) store.accounts = [];

  const newTrades = Array.isArray(converted?.newTrades) ? converted.newTrades : [];
  const updatedTrades = Array.isArray(converted?.updatedTrades) ? converted.updatedTrades : [];

  const byId = new Map();
  const byPosId = new Map();
  const indexTrade = (t, idx) => {
    if (!t) return;
    const acct = t.accountId || accountId;
    if (t.id) byId.set(`${acct}::${t.id}`, idx);
    if (t.mt5PositionId) byPosId.set(`${acct}::${t.mt5PositionId}`, idx);
  };
  store.trades.forEach((t, idx) => indexTrade(t, idx));

  for (const ut of updatedTrades) {
    if (!ut) continue;
    let idx = ut.id !== undefined ? byId.get(`${accountId}::${ut.id}`) : undefined;
    if (idx === undefined && ut.mt5PositionId) {
      idx = byPosId.get(`${accountId}::${ut.mt5PositionId}`);
    }
    if (idx !== undefined) {
      const mergedTrade = { ...store.trades[idx], ...ut, accountId, isReal: true };
      store.trades[idx] = mergedTrade;
      indexTrade(mergedTrade, idx);
    } else {
      const inserted = { ...ut, accountId, isReal: true };
      const newIdx = store.trades.push(inserted) - 1;
      indexTrade(inserted, newIdx);
    }
  }

  for (const nt of newTrades) {
    if (!nt) continue;
    const idKey = nt.id ? `${accountId}::${nt.id}` : null;
    const posKey = nt.mt5PositionId ? `${accountId}::${nt.mt5PositionId}` : null;
    if ((idKey && byId.has(idKey)) || (posKey && byPosId.has(posKey))) {
      continue;
    }
    const inserted = { ...nt, accountId, isReal: true };
    const newIdx = store.trades.push(inserted) - 1;
    indexTrade(inserted, newIdx);
  }

  // Upsert target TradingAccount
  const patch = converted?.accountPatch || {};
  let acct = store.accounts.find((a) => a.id === accountId);
  const nowIso = new Date().toISOString();

  const explicitInitBal = toNonNegativeFinite(patch.initialBalance) ?? toNonNegativeFinite(accountMeta.initialBalance);
  const explicitBal = toFiniteNumber(patch.balance) ?? toFiniteNumber(accountMeta.balance);
  const resolvedCurrency = normalizeCurrency(patch.currency) || normalizeCurrency(accountMeta.currency);
  const explicitBroker = normalizeStringField(patch.broker, 80) || normalizeStringField(accountMeta.broker, 80);
  const resolvedLogin = normalizeLogin(accountMeta.login) || normalizeLogin(patch.mt5Login) || normalizeLogin(patch.accountNumber);
  const tradeModeStr = normalizeStringField(accountMeta.tradeMode, 20) || normalizeStringField(patch.tradeMode, 20);
  const name =
    normalizeStringField(accountMeta.name, 80) ||
    acct?.name ||
    (resolvedLogin ? `MT5 #${resolvedLogin}` : 'MT5 Live Account');

  if (!acct) {
    const initialBal = explicitInitBal ?? (explicitBal !== null && explicitBal >= 0 ? explicitBal : 0);
    const bal = explicitBal ?? initialBal;
    acct = {
      id: accountId,
      name,
      broker: explicitBroker || 'MetaTrader 5',
      type: tradeModeStr.toLowerCase().includes('demo') ? 'Demo' : 'Live',
      balance: round2(bal),
      initialBalance: round2(initialBal),
      currency: resolvedCurrency || 'USD',
      archived: false,
      color: '#10B981',
      accountNumber: resolvedLogin || undefined,
      lastSyncedAt: nowIso,
      isReal: true,
    };
    store.accounts.push(acct);
  } else {
    if (explicitBroker) acct.broker = explicitBroker;
    if (explicitBal !== null) acct.balance = round2(explicitBal);
    if (explicitInitBal !== null) acct.initialBalance = round2(explicitInitBal);
    if (resolvedLogin) acct.accountNumber = resolvedLogin;
    if (resolvedCurrency) acct.currency = resolvedCurrency;
    acct.lastSyncedAt = nowIso;
    acct.isReal = true;
  }

  const realCount = store.trades.filter((t) => t.accountId === accountId && t.isReal).length;
  const openCount = store.trades.filter((t) => t.accountId === accountId && t.isReal && t.status === 'Open').length;

  store.mt5SyncSeq = (Number(store.mt5SyncSeq) || 0) + 1;
  store.lastUpdatedAt = nowIso;
  store.updatedAt = nowIso;

  return {
    account: acct,
    realCount,
    openCount,
    imported: Number(converted?.summary?.imported ?? newTrades.length),
    updated: Number(converted?.summary?.updated ?? updatedTrades.length),
    skipped: Number(converted?.summary?.skipped ?? converted?.skippedCount ?? 0),
  };
}

function clearDemoDataFromStore(store, protectedAccountIds = new Set()) {
  const prevTrades = Array.isArray(store.trades) ? store.trades : [];
  const prevAccounts = Array.isArray(store.accounts) ? store.accounts : [];

  const realTrades = prevTrades.filter((t) => Boolean(t?.isReal));
  const usedByRealTrades = new Set(realTrades.map((t) => t.accountId));
  const keptAccounts = prevAccounts.filter(
    (a) => Boolean(a?.isReal) || usedByRealTrades.has(a.id) || protectedAccountIds.has(a.id)
  );
  const keptAcctIds = new Set(keptAccounts.map((a) => a.id));

  store.trades = realTrades;
  store.accounts = keptAccounts;
  if (store.filters && Array.isArray(store.filters.accountIds)) {
    store.filters.accountIds = store.filters.accountIds.filter((id) => keptAcctIds.has(id));
  }
  store.mt5SyncSeq = (Number(store.mt5SyncSeq) || 0) + 1;
  const nowIso = new Date().toISOString();
  store.lastUpdatedAt = nowIso;
  store.updatedAt = nowIso;

  return {
    removedTrades: prevTrades.length - realTrades.length,
    keptRealTrades: realTrades.length,
    removedAccounts: prevAccounts.length - keptAccounts.length,
    keptAccounts: keptAccounts.length,
  };
}

/* ---------- API Router ---------- */
async function handleApi(req, res, pathname, url) {
  if (req.method === 'OPTIONS') {
    const allowed = applyCors(req, res);
    res.writeHead(allowed ? 204 : 403);
    res.end();
    return;
  }

  if (!applyCors(req, res)) {
    sendJson(res, 403, { error: 'Origin not allowed' });
    return;
  }

  // Core Health
  if (pathname === '/api/health' && req.method === 'GET') {
    let hasPersistedState = false;
    let stateUpdatedAt = null;
    try {
      const stat = await fs.stat(STORE_PATH);
      hasPersistedState = stat.isFile() && stat.size > 0;
      stateUpdatedAt = stat.mtime.toISOString();
    } catch {
      hasPersistedState = false;
    }
    const connections = await readConnections().catch(() => []);
    sendJson(res, 200, {
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      hasPersistedState,
      stateUpdatedAt,
      storage: 'json-file',
      mt5Connections: connections.length,
    });
    return;
  }

  // Allowlisted Bridge Downloads (public static assets)
  if (pathname.startsWith('/api/mt5/downloads/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const fileName = pathname.slice('/api/mt5/downloads/'.length);
    if (!MT5_ALLOWED_DOWNLOADS.has(fileName)) {
      sendJson(res, 404, { error: 'Download file not allowed or not found' });
      return;
    }
    const target = path.resolve(MT5_DOWNLOADS_DIR, fileName);
    if (!target.startsWith(MT5_DOWNLOADS_DIR + path.sep)) {
      sendJson(res, 403, { error: 'Forbidden' });
      return;
    }
    try {
      const data = await fs.readFile(target);
      res.writeHead(200, {
        'Content-Type': MT5_ALLOWED_DOWNLOADS.get(fileName),
        'Content-Length': data.byteLength,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      sendJson(res, 404, { error: `File ${fileName} is not available yet.` });
    }
    return;
  }

  // Enforce API Bearer auth on all protected routes (excluding /api/mt5/sync which uses per-connection X-MT5-Key)
  const isMt5Webhook = pathname === '/api/mt5/sync' && req.method === 'POST';
  if (!isMt5Webhook && !checkApiAuth(req, res)) {
    return;
  }

  // Core State GET
  if (pathname === '/api/state' && req.method === 'GET') {
    try {
      const parsed = await readStoreRaw();
      if (!parsed) {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      sendJson(res, 200, parsed);
    } catch (err) {
      console.error('[server] Failed to read state store:', err);
      sendJson(res, 500, { error: 'Failed to read persisted state' });
    }
    return;
  }

  // Core State PUT (guarded against stale overwrite of server-synced real MT5 trades & accounts)
  if (pathname === '/api/state' && req.method === 'PUT') {
    try {
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'State payload must be a JSON object' });
        return;
      }
      const sanitized = sanitizeJsonValue(body);
      const result = await enqueueWrite(async () => {
        const existing = await readStoreRaw();
        const existingSeq = Number(existing?.mt5SyncSeq) || 0;
        const incomingSeq =
          typeof sanitized.mt5SyncSeq === 'number' && Number.isFinite(sanitized.mt5SyncSeq)
            ? sanitized.mt5SyncSeq
            : null;

        if (incomingSeq !== null && existingSeq > incomingSeq) {
          return { conflict: true, mt5SyncSeq: existingSeq };
        }

        // Extra safety: if server has real MT5 trades/accounts and incoming omitted mt5SyncSeq completely
        if (incomingSeq === null && existing) {
          if (Array.isArray(existing.trades)) {
            const serverReal = existing.trades.filter((t) => Boolean(t?.isReal));
            const incomingTrades = Array.isArray(sanitized.trades) ? sanitized.trades : [];
            const incomingIds = new Set(incomingTrades.map((t) => t?.id));
            const missingReal = serverReal.filter((t) => t?.id && !incomingIds.has(t.id));
            if (missingReal.length > 0) {
              sanitized.trades = [...missingReal, ...incomingTrades];
            }
          }
          if (Array.isArray(existing.accounts)) {
            const serverRealAccounts = existing.accounts.filter((a) => Boolean(a?.isReal));
            const incomingAccounts = Array.isArray(sanitized.accounts) ? sanitized.accounts : [];
            const incomingAcctIds = new Set(incomingAccounts.map((a) => a?.id));
            const missingRealAccounts = serverRealAccounts.filter(
              (a) => a?.id && !incomingAcctIds.has(a.id)
            );
            if (missingRealAccounts.length > 0) {
              sanitized.accounts = [...missingRealAccounts, ...incomingAccounts];
            }
          }
        }

        const updatedAt = new Date().toISOString();
        const envelope = {
          ...sanitized,
          // Never let the client inflate mt5SyncSeq
          mt5SyncSeq: existingSeq,
          updatedAt,
        };
        const bytes = await writeFileAtomically(STORE_PATH, envelope);
        return { conflict: false, updatedAt, bytes, mt5SyncSeq: envelope.mt5SyncSeq };
      });

      if (result.conflict) {
        sendJson(res, 409, {
          ok: false,
          error: 'State is behind latest MT5 sync; please refresh state.',
          mt5SyncSeq: result.mt5SyncSeq,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        updatedAt: result.updatedAt,
        bytes: result.bytes,
        mt5SyncSeq: result.mt5SyncSeq,
      });
    } catch (err) {
      sendJsonError(req, res, err, 'Failed to save state');
    }
    return;
  }

  // Optional AI Query helper
  if (pathname === '/api/ai/query' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 64 * 1024);
      const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 1200) : '';
      if (!query) {
        sendJson(res, 400, { error: 'Query text is required' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        mode: 'client-analytics',
        query,
        message:
          'Use the built-in TradeZella analytics engine for live grounded answers computed from the active filtered trade dataset.',
        receivedAt: new Date().toISOString(),
      });
    } catch (err) {
      sendJsonError(req, res, err, 'Bad request');
    }
    return;
  }

  /* ---------------- MT5 Real-Time Bridge API ---------------- */

  // SSE Stream
  if (pathname === '/api/mt5/stream' && req.method === 'GET') {
    pruneDeadSseClients();
    if (sseClients.size >= MAX_SSE_CLIENTS) {
      sendJson(res, 503, { error: 'Too many active event stream connections' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\n: connected\n\n');
    sseClients.add(res);
    const cleanup = () => sseClients.delete(res);
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    return;
  }

  // List MT5 connections (masked keys only)
  if (pathname === '/api/mt5/connections' && req.method === 'GET') {
    try {
      const connections = await readConnections();
      sendJson(res, 200, {
        ok: true,
        connections: connections.map(toSafeConnection),
      });
    } catch (err) {
      console.error('[mt5] Failed to list connections:', err);
      sendJson(res, 500, { error: 'Failed to load MT5 connections' });
    }
    return;
  }

  // Create MT5 connection + one-time plaintext sync key
  if (pathname === '/api/mt5/connections' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req, 64 * 1024);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'Request body must be a JSON object' });
        return;
      }

      const name =
        normalizeStringField(body.name, 80) ||
        normalizeStringField(body.accountName, 80) ||
        'MT5 Live Account';
      const broker = normalizeStringField(body.broker, 80) || 'MetaTrader 5';
      const server = normalizeStringField(body.server, 120);
      const login = normalizeLogin(body.login);
      const currency = normalizeCurrency(body.currency) || 'USD';

      const rawInit = body.initialBalance !== undefined ? body.initialBalance : body.accountSize;
      let initialBalance = 10000;
      if (rawInit !== undefined) {
        const parsedInit = toNonNegativeFinite(rawInit);
        if (parsedInit === null) {
          sendJson(res, 400, { error: 'initialBalance must be a finite number >= 0' });
          return;
        }
        initialBalance = parsedInit;
      }

      const source = body.source === 'python' ? 'python' : 'ea';

      const key = generateApiKey();
      const nowIso = new Date().toISOString();
      const connId = `mt5-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
      const accountId =
        normalizeStringField(body.accountId, 80) || `acct-${connId}`;

      const result = await enqueueWrite(async () => {
        const connections = await readConnections();
        const store = (await readStoreRaw()) || makeEmptyStore();
        if (!Array.isArray(store.accounts)) store.accounts = [];

        let acct = store.accounts.find((a) => a.id === accountId);
        if (!acct) {
          acct = {
            id: accountId,
            name,
            broker,
            type: 'Live',
            balance: round2(initialBalance),
            initialBalance: round2(initialBalance),
            currency,
            archived: false,
            color: '#10B981',
            accountNumber: login || undefined,
            isReal: true,
          };
          store.accounts.push(acct);
          store.mt5SyncSeq = (Number(store.mt5SyncSeq) || 0) + 1;
          store.lastUpdatedAt = nowIso;
          store.updatedAt = nowIso;
        } else {
          acct.isReal = true;
        }

        const acctBal = toFiniteNumber(acct.balance);
        const connBalance = round2(acctBal !== null ? acctBal : initialBalance);

        const newConn = {
          id: connId,
          accountId,
          name,
          broker,
          server,
          login,
          currency,
          apiKeyHash: key.hash,
          apiKeyPreview: key.preview,
          syncStatus: 'waiting',
          lastSyncAt: null,
          lastHeartbeatAt: null,
          lastError: null,
          syncedTrades: 0,
          openPositions: 0,
          balance: connBalance,
          equity: connBalance,
          leverage: null,
          tradeMode: null,
          source,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        connections.unshift(newConn);
        await writeDualFilesWithRollback(STORE_PATH, store, MT5_CONNECTIONS_PATH, {
          connections,
          updatedAt: nowIso,
        });
        return newConn;
      });

      broadcastSSE('mt5_sync', {
        type: 'connection_created',
        connectionId: result.id,
        accountId: result.accountId,
        imported: 0,
        updated: 0,
      });

      sendJson(res, 201, {
        ok: true,
        connection: toSafeConnection(result),
        apiKey: key.plain,
      });
    } catch (err) {
      sendJsonError(req, res, err, 'Failed to create MT5 connection');
    }
    return;
  }

  // Rotate API key for a connection
  const rotateMatch = pathname.match(/^\/api\/mt5\/connections\/([^/]+)\/rotate-key$/);
  if (rotateMatch && req.method === 'POST') {
    let connId;
    try {
      connId = decodeURIComponent(rotateMatch[1]);
    } catch {
      sendJson(res, 400, { error: 'Invalid connection ID encoding' });
      return;
    }
    try {
      const key = generateApiKey();
      const updated = await enqueueWrite(async () => {
        const connections = await readConnections();
        const conn = connections.find((c) => c.id === connId);
        if (!conn) return null;
        conn.apiKeyHash = key.hash;
        conn.apiKeyPreview = key.preview;
        conn.updatedAt = new Date().toISOString();
        await saveConnections(connections);
        return conn;
      });
      if (!updated) {
        sendJson(res, 404, { error: 'MT5 connection not found' });
        return;
      }
      broadcastSSE('mt5_sync', {
        type: 'key_rotated',
        connectionId: updated.id,
        accountId: updated.accountId,
      });
      sendJson(res, 200, {
        ok: true,
        connection: toSafeConnection(updated),
        apiKey: key.plain,
      });
    } catch (err) {
      console.error('[mt5] Rotate key error:', err);
      sendJson(res, 500, { error: 'Failed to rotate sync key' });
    }
    return;
  }

  // Delete connection
  const deleteMatch = pathname.match(/^\/api\/mt5\/connections\/([^/]+)$/);
  if (deleteMatch && req.method === 'DELETE') {
    let connId;
    try {
      connId = decodeURIComponent(deleteMatch[1]);
    } catch {
      sendJson(res, 400, { error: 'Invalid connection ID encoding' });
      return;
    }
    const removeTrades = url.searchParams.get('removeTrades') === 'true';
    try {
      const result = await enqueueWrite(async () => {
        const connections = await readConnections();
        const idx = connections.findIndex((c) => c.id === connId);
        if (idx < 0) return null;
        const [removed] = connections.splice(idx, 1);
        const nowIso = new Date().toISOString();

        let removedTrades = 0;
        let removedAccount = false;
        if (removeTrades) {
          const store = await readStoreRaw();
          if (store && Array.isArray(store.trades)) {
            const before = store.trades.length;
            store.trades = store.trades.filter(
              (t) => !(t.accountId === removed.accountId && t.isReal)
            );
            removedTrades = before - store.trades.length;

            const hasOtherConn = connections.some((c) => c.accountId === removed.accountId);
            const hasRemainingTrades = store.trades.some((t) => t.accountId === removed.accountId);
            if (!hasOtherConn && !hasRemainingTrades) {
              const beforeAccts = Array.isArray(store.accounts) ? store.accounts.length : 0;
              store.accounts = (store.accounts || []).filter((a) => a.id !== removed.accountId);
              removedAccount = store.accounts.length < beforeAccts;
              if (store.filters && Array.isArray(store.filters.accountIds)) {
                store.filters.accountIds = store.filters.accountIds.filter(
                  (id) => id !== removed.accountId
                );
              }
            }

            store.mt5SyncSeq = (Number(store.mt5SyncSeq) || 0) + 1;
            store.lastUpdatedAt = nowIso;
            store.updatedAt = nowIso;
            await writeDualFilesWithRollback(
              MT5_CONNECTIONS_PATH,
              { connections, updatedAt: nowIso },
              STORE_PATH,
              store
            );
          } else {
            await saveConnections(connections);
          }
        } else {
          await saveConnections(connections);
        }
        return { deletedId: connId, accountId: removed.accountId, removedTrades, removedAccount };
      });
      if (!result) {
        sendJson(res, 404, { error: 'MT5 connection not found' });
        return;
      }
      broadcastSSE('mt5_sync', { type: 'connection_deleted', ...result });
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      console.error('[mt5] Delete connection error:', err);
      sendJson(res, 500, { error: 'Failed to delete MT5 connection' });
    }
    return;
  }

  // Real-time MT5 EA / Python Bridge Sync Webhook
  if (pathname === '/api/mt5/sync' && req.method === 'POST') {
    const plainKey = extractRequestApiKey(req);
    if (!plainKey) {
      req.pause();
      sendJson(res, 401, { ok: false, error: 'Missing X-MT5-Key header' }, { Connection: 'close' });
      return;
    }

    // Authenticate X-MT5-Key BEFORE buffering the full 15MB request body
    try {
      const preConnections = await readConnections();
      const preConn = findConnectionByKey(preConnections, plainKey);
      if (!preConn) {
        req.pause();
        sendJson(
          res,
          401,
          { ok: false, error: 'Invalid MT5 Sync API Key' },
          { Connection: 'close' }
        );
        return;
      }
    } catch (err) {
      console.error('[mt5] Pre-auth connection read error:', err);
      sendJson(res, 500, { ok: false, error: 'Failed to verify MT5 Sync API Key' });
      return;
    }

    let sanitized;
    try {
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { ok: false, error: 'Sync payload must be a JSON object' });
        return;
      }
      sanitized = sanitizeJsonValue(body);
    } catch (err) {
      sendJsonError(req, res, err, 'Invalid JSON payload', { ok: false });
      return;
    }

    try {
      const result = await enqueueWrite(async () => {
        const connections = await readConnections();
        const conn = findConnectionByKey(connections, plainKey);
        if (!conn) {
          return { unauthorized: true };
        }

        const store = (await readStoreRaw()) || makeEmptyStore();
        const existingTrades = Array.isArray(store.trades) ? store.trades : [];
        const acctMeta =
          sanitized?.account && typeof sanitized.account === 'object' && !Array.isArray(sanitized.account)
            ? sanitized.account
            : {};
        const deals = Array.isArray(sanitized?.deals) ? sanitized.deals : [];
        const positions = Array.isArray(sanitized?.positions) ? sanitized.positions : [];

        const cleanLogin = normalizeLogin(acctMeta.login);
        const cleanServer = normalizeStringField(acctMeta.server, 120);
        const cleanBroker = normalizeStringField(acctMeta.company, 80);
        const cleanCurrency = normalizeCurrency(acctMeta.currency);
        const cleanTradeMode = normalizeStringField(acctMeta.tradeMode, 20);
        const incomingLeverage = toNonNegativeFinite(acctMeta.leverage);
        const incomingBalance = toFiniteNumber(acctMeta.balance);
        const incomingEquity = toFiniteNumber(acctMeta.equity);

        const payload = {
          source: sanitized?.source === 'python' ? 'python' : 'ea',
          isFinalBatch: sanitized?.isFinalBatch !== false,
          account: {
            ...acctMeta,
            ...(cleanLogin ? { login: cleanLogin } : { login: undefined }),
            ...(cleanServer ? { server: cleanServer } : {}),
            ...(cleanBroker ? { company: cleanBroker } : {}),
            ...(cleanCurrency ? { currency: cleanCurrency } : {}),
            ...(cleanTradeMode ? { tradeMode: cleanTradeMode } : {}),
            ...(incomingLeverage !== null ? { leverage: incomingLeverage } : {}),
            ...(incomingBalance !== null ? { balance: incomingBalance } : {}),
            ...(incomingEquity !== null ? { equity: incomingEquity } : {}),
          },
          deals,
          positions,
        };

        const converted = groupMT5DealsToTrades(payload, existingTrades, conn.accountId, {
          breakevenThreshold: parseBreakevenThreshold(store.settings?.breakevenThreshold, 15),
          source: payload.source,
        });

        const merged = mergeConvertedTradesIntoStore(store, converted, conn.accountId, {
          name: conn.name,
          broker: cleanBroker || undefined,
          login: cleanLogin || conn.login || undefined,
          currency: cleanCurrency || conn.currency || undefined,
          balance: incomingBalance !== null ? incomingBalance : converted?.accountPatch?.balance,
          tradeMode: cleanTradeMode || undefined,
        });

        const nowIso = new Date().toISOString();
        conn.lastSyncAt = nowIso;
        conn.lastHeartbeatAt = nowIso;
        conn.lastError = null;
        conn.syncStatus = 'connected';
        conn.source = payload.source;
        if (cleanLogin) conn.login = cleanLogin;
        if (cleanServer) conn.server = cleanServer;
        if (cleanBroker) conn.broker = cleanBroker;
        if (cleanCurrency) conn.currency = cleanCurrency;
        if (incomingLeverage !== null && incomingLeverage > 0) conn.leverage = incomingLeverage;
        if (cleanTradeMode) conn.tradeMode = cleanTradeMode;

        const mergedBal = toFiniteNumber(merged.account?.balance);
        if (incomingBalance !== null) {
          conn.balance = round2(incomingBalance);
        } else if (mergedBal !== null) {
          conn.balance = round2(mergedBal);
        }
        if (incomingEquity !== null) {
          conn.equity = round2(incomingEquity);
        } else {
          conn.equity = conn.balance;
        }
        conn.syncedTrades = merged.realCount;
        conn.openPositions = merged.openCount;
        conn.updatedAt = nowIso;

        await writeDualFilesWithRollback(STORE_PATH, store, MT5_CONNECTIONS_PATH, {
          connections,
          updatedAt: nowIso,
        });

        return {
          unauthorized: false,
          connectionId: conn.id,
          accountId: conn.accountId,
          imported: merged.imported,
          updated: merged.updated,
          skipped: merged.skipped,
          openPositions: merged.openCount,
          balance: conn.balance,
          equity: conn.equity,
          syncTime: nowIso,
          mt5SyncSeq: store.mt5SyncSeq,
        };
      });

      if (result.unauthorized) {
        sendJson(res, 401, { ok: false, error: 'Invalid MT5 Sync API Key' });
        return;
      }

      broadcastSSE('mt5_sync', {
        type: 'sync',
        connectionId: result.connectionId,
        accountId: result.accountId,
        imported: result.imported,
        updated: result.updated,
        skipped: result.skipped,
        openPositions: result.openPositions,
        mt5SyncSeq: result.mt5SyncSeq,
        syncTime: result.syncTime,
      });

      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      console.error('[mt5] Sync error:', err);
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'MT5 sync failed' });
    }
    return;
  }

  // Upload & Parse Real MT5 Report (.htm / .html / .csv / .tsv, supports UTF-16 LE!)
  if (pathname === '/api/mt5/import-report' && req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJsonError(req, res, err, 'Invalid JSON body', { ok: false });
      return;
    }

    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { ok: false, error: 'Request body must be a JSON object' });
        return;
      }

      let input;
      if (typeof body.contentBase64 === 'string' && body.contentBase64.length > 0) {
        input = Buffer.from(body.contentBase64, 'base64');
      } else if (typeof body.contentText === 'string' && body.contentText.length > 0) {
        input = body.contentText;
      } else {
        sendJson(res, 400, { ok: false, error: 'Report content (contentBase64 or contentText) is required' });
        return;
      }

      let explicitBreakevenThreshold = null;
      if (body.breakevenThreshold !== undefined) {
        explicitBreakevenThreshold = toNonNegativeFinite(body.breakevenThreshold);
        if (explicitBreakevenThreshold === null) {
          sendJson(res, 400, { ok: false, error: 'breakevenThreshold must be a finite number >= 0' });
          return;
        }
      }

      const hideDemoTrades = Boolean(body.hideDemoTrades);
      const requestedAccountId = normalizeStringField(body.accountId, 80) || null;
      const requestedName = normalizeStringField(body.accountName, 80) || null;
      const requestedBroker = normalizeStringField(body.broker, 80) || null;
      const connectionId = normalizeStringField(body.connectionId, 80) || null;

      // Validate decode works cleanly (handles UTF-16 LE/BE BOM!)
      const decodedPreview = typeof input === 'string' ? input : decodeBufferToText(input);
      if (!decodedPreview || !decodedPreview.trim()) {
        sendJson(res, 400, { ok: false, error: 'Uploaded report file is empty' });
        return;
      }

      const result = await enqueueWrite(async () => {
        const store = (await readStoreRaw()) || makeEmptyStore();
        const connections = await readConnections();

        const conn = connectionId ? connections.find((c) => c.id === connectionId) : null;
        const targetAccountId =
          requestedAccountId ||
          conn?.accountId ||
          `acct-mt5-report-${crypto.createHash('sha1').update(requestedName || 'mt5').digest('hex').slice(0, 8)}`;

        const existingForParse = hideDemoTrades
          ? (Array.isArray(store.trades) ? store.trades : []).filter((t) => Boolean(t?.isReal))
          : Array.isArray(store.trades)
            ? store.trades
            : [];

        const breakevenThreshold =
          explicitBreakevenThreshold !== null
            ? explicitBreakevenThreshold
            : parseBreakevenThreshold(store.settings?.breakevenThreshold, 15);

        // Parse & validate report BEFORE calling clearDemoDataFromStore
        const converted = parseAndConvertMT5Report(input, existingForParse, targetAccountId, {
          breakevenThreshold,
        });

        let demoCleared = 0;
        if (hideDemoTrades) {
          const protectedIds = new Set(connections.map((c) => c.accountId));
          if (requestedAccountId) protectedIds.add(requestedAccountId);
          protectedIds.add(targetAccountId);
          const cleared = clearDemoDataFromStore(store, protectedIds);
          demoCleared = cleared.removedTrades;
        }

        const acctInfo = converted?.account || {};
        const acctPatch = converted?.accountPatch || {};
        const resolvedLogin =
          normalizeLogin(acctPatch.mt5Login) ||
          normalizeLogin(acctPatch.accountNumber) ||
          normalizeLogin(acctInfo.login);
        const explicitReportBroker =
          normalizeStringField(acctPatch.broker, 80) ||
          normalizeStringField(acctInfo.company, 80);
        const brokerForUpdate = requestedBroker || explicitReportBroker || '';
        const resolvedServer =
          normalizeStringField(acctPatch.mt5Server, 120) ||
          normalizeStringField(acctInfo.server, 120);
        const resolvedCurrency =
          normalizeCurrency(acctPatch.currency) ||
          normalizeCurrency(acctInfo.currency);
        const resolvedBalance =
          toFiniteNumber(acctPatch.balance) ?? toFiniteNumber(acctInfo.balance);
        const resolvedInitBalance =
          toNonNegativeFinite(acctPatch.initialBalance) ?? toNonNegativeFinite(acctInfo.initialDeposit);
        const resolvedEquity =
          toFiniteNumber(acctPatch.equity) ?? toFiniteNumber(acctInfo.equity);
        const resolvedTradeMode =
          normalizeStringField(acctPatch.tradeMode, 20) ||
          normalizeStringField(acctInfo.tradeMode, 20);

        const merged = mergeConvertedTradesIntoStore(store, converted, targetAccountId, {
          name: requestedName || (resolvedLogin ? `MT5 #${resolvedLogin}` : 'MT5 Real Account'),
          broker: brokerForUpdate || undefined,
          login: resolvedLogin || undefined,
          currency: resolvedCurrency || undefined,
          balance: resolvedBalance !== null ? resolvedBalance : undefined,
          initialBalance: resolvedInitBalance !== null ? resolvedInitBalance : undefined,
          tradeMode: resolvedTradeMode || undefined,
        });

        if (conn) {
          const nowIso = new Date().toISOString();
          conn.lastSyncAt = nowIso;
          conn.syncStatus = 'connected';
          conn.syncedTrades = merged.realCount;
          conn.openPositions = merged.openCount;
          const mergedBal = toFiniteNumber(merged.account?.balance);
          if (mergedBal !== null) {
            conn.balance = round2(mergedBal);
          }
          if (resolvedEquity !== null) {
            conn.equity = round2(resolvedEquity);
          } else {
            conn.equity = round2(toFiniteNumber(conn.balance) ?? 0);
          }
          if (resolvedLogin) conn.login = resolvedLogin;
          if (brokerForUpdate) conn.broker = brokerForUpdate;
          if (resolvedServer) conn.server = resolvedServer;
          conn.updatedAt = nowIso;
          await writeDualFilesWithRollback(STORE_PATH, store, MT5_CONNECTIONS_PATH, {
            connections,
            updatedAt: nowIso,
          });
        } else {
          await writeFileAtomically(STORE_PATH, store);
        }

        return {
          accountId: targetAccountId,
          summary: converted?.summary || {},
          newTradesCount: Array.isArray(converted?.newTrades) ? converted.newTrades.length : merged.imported,
          updatedTradesCount: Array.isArray(converted?.updatedTrades) ? converted.updatedTrades.length : merged.updated,
          openPositionsCount: Number(converted?.openPositionsCount ?? merged.openCount),
          skippedCount: merged.skipped,
          demoCleared,
          account: merged.account,
          mt5SyncSeq: store.mt5SyncSeq,
        };
      });

      broadcastSSE('mt5_sync', {
        type: 'report_import',
        accountId: result.accountId,
        imported: result.newTradesCount,
        updated: result.updatedTradesCount,
        skipped: result.skippedCount,
        openPositions: result.openPositionsCount,
        mt5SyncSeq: result.mt5SyncSeq,
        syncTime: new Date().toISOString(),
      });

      sendJson(res, 200, {
        ok: true,
        accountId: result.accountId,
        ...result.summary,
        imported: result.newTradesCount,
        updated: result.updatedTradesCount,
        skipped: result.skippedCount,
        newTradesCount: result.newTradesCount,
        updatedTradesCount: result.updatedTradesCount,
        openPositionsCount: result.openPositionsCount,
        demoCleared: result.demoCleared,
        account: result.account,
      });
    } catch (err) {
      console.error('[mt5] Import report error:', err);
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Failed to parse MT5 report' });
    }
    return;
  }

  // Clear Demo Trades/Accounts while preserving all Real MT5 Trades & Connections
  if (pathname === '/api/mt5/clear-demo' && req.method === 'POST') {
    try {
      const result = await enqueueWrite(async () => {
        const connections = await readConnections();
        const store = (await readStoreRaw()) || makeEmptyStore();
        const protectedIds = new Set(connections.map((c) => c.accountId));
        const cleared = clearDemoDataFromStore(store, protectedIds);
        await writeFileAtomically(STORE_PATH, store);
        return { ...cleared, mt5SyncSeq: store.mt5SyncSeq };
      });
      broadcastSSE('state_reset', { type: 'clear_demo', ...result });
      sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      console.error('[mt5] Clear demo error:', err);
      sendJson(res, 500, { error: 'Failed to clear demo data' });
    }
    return;
  }

  sendJson(res, 404, { error: 'API route not found' });
}

/* ---------- Static File Server ---------- */
async function serveFile(res, filePath, isHead, isHtmlFallback = false) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheControl =
      ext === '.html' || ext === '.js' || ext === '.css' || isHtmlFallback
        ? 'no-cache'
        : 'public, max-age=3600';

    const content = isHead ? null : await fs.readFile(filePath);
    const length = content ? content.byteLength : stat.size;

    const headers = {
      'Content-Type': contentType,
      'Content-Length': length,
      'Cache-Control': cacheControl,
      ETag: `"${length.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`,
    };

    if (res.headersSent) return true;
    res.writeHead(200, headers);
    if (isHead) {
      res.end();
    } else {
      res.end(content);
    }
    return true;
  } catch {
    return false;
  }
}

async function handleStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }
  const isHead = req.method === 'HEAD';

  let decoded = '/';
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (decoded.includes('\0')) {
    sendText(res, 400, 'Bad Request');
    return;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, relativePath);
  const insideDist = candidate === DIST_DIR || candidate.startsWith(DIST_DIR + path.sep);

  if (insideDist && path.extname(candidate)) {
    const served = await serveFile(res, candidate, isHead, false);
    if (served) return;
    sendText(res, 404, 'Not Found');
    return;
  }

  if (insideDist && (await serveFile(res, candidate, isHead, candidate === INDEX_HTML))) {
    return;
  }

  if (!existsSync(INDEX_HTML)) {
    sendText(
      res,
      503,
      'Frontend build not found in dist/. Run `npm run build` (node build.mjs) first.'
    );
    return;
  }

  await serveFile(res, INDEX_HTML, isHead, true);
}

const server = http.createServer((req, res) => {
  setSecurityHeaders(res);
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  const pathname = url.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    handleApi(req, res, pathname, url).catch((err) => {
      console.error('[server] Unhandled API error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Internal Server Error' });
    });
    return;
  }

  handleStatic(req, res, pathname).catch((err) => {
    console.error('[server] Unhandled static error:', err);
    if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
  });
});

server.listen(PORT, HOST, () => {
  console.log(`TradeZella server listening at http://localhost:${PORT}`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] Received ${signal}, shutting down gracefully...`);
  clearInterval(sseHeartbeat);
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // Ignore
    }
  }
  sseClients.clear();
  const forceTimer = setTimeout(() => {
    server.closeAllConnections?.();
    process.exit(1);
  }, 5000);
  forceTimer.unref();
  server.close(() => {
    clearTimeout(forceTimer);
    process.exit(0);
  });
  server.closeIdleConnections?.();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
