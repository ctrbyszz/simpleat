const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24;
const MODERATOR_USERNAME = process.env.MODERATOR_USERNAME || 'moderator';
const MODERATOR_PASSWORD = process.env.MODERATOR_PASSWORD || 'ChangeMe123!';
const dataPath = path.join(__dirname, '..', 'data', 'db.json');
const publicDir = path.join(__dirname, '..', 'public');

const sessions = new Map();

function readData() {
  if (!fs.existsSync(dataPath)) {
    return { users: [], servers: [], counters: { userId: 1, serverId: 1 } };
  }
  return JSON.parse(fs.readFileSync(dataPath, 'utf8'));
}

function writeData(data) {
  fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${digest}`;
}

function verifyPassword(password, encoded) {
  const [salt, originalDigest] = String(encoded).split(':');
  if (!salt || !originalDigest) return false;
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(originalDigest, 'hex'));
}

function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  return header.split(';').reduce((acc, pair) => {
    const [key, ...rest] = pair.trim().split('=');
    acc[key] = decodeURIComponent(rest.join('='));
    return acc;
  }, {});
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (!token || !sessions.has(token)) return null;
  const session = sessions.get(token);
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session.user;
}

function createSession(res, user) {
  const token = crypto.randomBytes(30).toString('hex');
  sessions.set(token, { user, expiresAt: Date.now() + SESSION_TTL_MS });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `session=${token}; HttpOnly; Path=/; Max-Age=86400; SameSite=Lax${secure}`);
}

function clearSession(req, res) {
  const token = parseCookies(req).session;
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function ensureModeratorAccount() {
  const data = readData();
  const existing = data.users.find((u) => u.username.toLowerCase() === MODERATOR_USERNAME.toLowerCase());
  if (existing) return;
  const user = {
    id: data.counters.userId++,
    username: MODERATOR_USERNAME,
    passwordHash: hashPassword(MODERATOR_PASSWORD),
    role: 'moderator',
    createdAt: new Date().toISOString(),
  };
  data.users.push(user);
  writeData(data);
  console.log(`Created moderator account: ${MODERATOR_USERNAME}`);
}

function sanitizeText(value) {
  return String(value || '').trim();
}

function validServerAddress(address) {
  return /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(address);
}

function serveStatic(req, res, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(publicDir, requested);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath);
  const typeMap = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
  };
  res.writeHead(200, { 'Content-Type': typeMap[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/api/servers') {
    const data = readData();
    const approved = data.servers.filter((s) => s.status === 'approved');
    return sendJson(res, 200, { servers: approved });
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    const user = getSessionUser(req);
    return sendJson(res, 200, { user });
  }

  if (req.method === 'POST' && pathname === '/api/register') {
    try {
      const body = await parseBody(req);
      const username = sanitizeText(body.username);
      const password = sanitizeText(body.password);
      if (username.length < 3 || password.length < 6) {
        return sendJson(res, 400, { error: 'Username must be 3+ chars and password 6+ chars.' });
      }

      const data = readData();
      if (data.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        return sendJson(res, 400, { error: 'Username already exists.' });
      }

      const user = {
        id: data.counters.userId++,
        username,
        passwordHash: hashPassword(password),
        role: 'user',
        createdAt: new Date().toISOString(),
      };
      data.users.push(user);
      writeData(data);
      createSession(res, { id: user.id, username: user.username, role: user.role });
      return sendJson(res, 201, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON body.' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    try {
      const body = await parseBody(req);
      const username = sanitizeText(body.username);
      const password = sanitizeText(body.password);
      const data = readData();
      const user = data.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid username or password.' });
      }
      createSession(res, { id: user.id, username: user.username, role: user.role });
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON body.' });
    }
  }

  if (req.method === 'POST' && pathname === '/api/logout') {
    clearSession(req, res);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/my-servers') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Login required.' });
    const data = readData();
    return sendJson(res, 200, { servers: data.servers.filter((s) => s.ownerId === user.id) });
  }

  if (req.method === 'POST' && pathname === '/api/servers') {
    const user = getSessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Login required.' });

    try {
      const body = await parseBody(req);
      const name = sanitizeText(body.serverName);
      const address = sanitizeText(body.serverAddress);
      const description = sanitizeText(body.description);
      if (name.length < 3 || description.length < 15 || !validServerAddress(address)) {
        return sendJson(res, 400, { error: 'Provide valid server details.' });
      }

      const data = readData();
      data.servers.push({
        id: data.counters.serverId++,
        ownerId: user.id,
        ownerName: user.username,
        serverName: name,
        serverAddress: address,
        description,
        status: 'pending',
        moderatorNote: '',
        createdAt: new Date().toISOString(),
        reviewedAt: null,
        reviewedBy: null,
      });
      writeData(data);
      return sendJson(res, 201, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON body.' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/mod/pending') {
    const user = getSessionUser(req);
    if (!user || user.role !== 'moderator') return sendJson(res, 403, { error: 'Moderator access required.' });
    const data = readData();
    return sendJson(res, 200, { pending: data.servers.filter((s) => s.status === 'pending') });
  }

  if (req.method === 'POST' && pathname === '/api/mod/review') {
    const user = getSessionUser(req);
    if (!user || user.role !== 'moderator') return sendJson(res, 403, { error: 'Moderator access required.' });

    try {
      const body = await parseBody(req);
      const serverId = Number(body.serverId);
      const decision = sanitizeText(body.decision);
      const note = sanitizeText(body.note);
      if (!serverId || !['approved', 'rejected'].includes(decision)) {
        return sendJson(res, 400, { error: 'Invalid moderation payload.' });
      }
      const data = readData();
      const target = data.servers.find((s) => s.id === serverId);
      if (!target || target.status !== 'pending') {
        return sendJson(res, 404, { error: 'Pending server not found.' });
      }
      target.status = decision;
      target.moderatorNote = note;
      target.reviewedAt = new Date().toISOString();
      target.reviewedBy = user.username;
      writeData(data);
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON body.' });
    }
  }

  if (req.method === 'GET') {
    return serveStatic(req, res, pathname);
  }

  return sendJson(res, 404, { error: 'Not found' });
});

ensureModeratorAccount();
server.listen(PORT, () => {
  console.log(`MineGate listening on http://localhost:${PORT}`);
});
