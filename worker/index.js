// 钻石账本 · Cloudflare Worker（API + 静态资源）
// 账号由自己的 D1 保存；密码使用 PBKDF2-SHA256 加盐哈希；会话使用 HttpOnly Cookie。

import {
  PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  charLength,
  cleanSingleLine,
  dateProblem,
  escapeLike,
  generateTemporaryPassword,
  hashPassword,
  methodProblem,
  nicknameProblem,
  normalizeMethod,
  parseCookies,
  passwordProblem,
  randomToken,
  sha256Hex,
  toNonNegativeInt,
  usernameProblem,
  verifyPassword,
} from './lib.js';

const SESSION_COOKIE = 'dt_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const PAGE_SIZE_ADMIN = 10;
const MAX_DIAMONDS = 1000000000;
const MAX_EXPENSE_CENTS = 100000000000;
const MAX_RATE100_CENTS = 1000000000;
const MAX_HISTORY_DIAMONDS = 100000000000;

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

function withSecurityHeaders(response, isHttps) {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isHttps) headers.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  const type = headers.get('Content-Type') || '';
  if (type.includes('text/html')) headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function readJsonBody(request) {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求必须为 JSON');
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE', '请求内容过大');
  let data;
  try {
    data = JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求 JSON 格式有误');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'INVALID_BODY', '请求内容格式有误');
  }
  return data;
}

function validationError(fields) {
  return new HttpError(400, 'VALIDATION_ERROR', Object.values(fields)[0] || '提交的信息有误', fields);
}

async function clientIpHash(request, env, bucket) {
  const raw =
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'local';
  return sha256Hex(`${bucket}:${raw}:${env.RATE_SALT || 'diamond-tracker-rate-v1'}`);
}

/** 固定窗口限流；超过返回 false。 */
async function allowRate(env, request, bucket, limit, windowMs) {
  const key = await clientIpHash(request, env, bucket);
  const now = Date.now();
  const row = await env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || row.reset_at <= now) {
    await env.DB.prepare(
      'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
    )
      .bind(key, now + windowMs)
      .run();
    return true;
  }
  if (row.count >= limit) return false;
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
  return true;
}

function sessionCookie(request, token, maxAgeSeconds) {
  const isHttps = new URL(request.url).protocol === 'https:';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${isHttps ? '; Secure' : ''}`;
}

function clearSessionCookie(request) {
  return sessionCookie(request, '', 0);
}

async function createSession(env, request, userId) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, now, now + SESSION_TTL_MS)
    .run();
  return { token, tokenHash, cookie: sessionCookie(request, token, Math.floor(SESSION_TTL_MS / 1000)) };
}

/** 返回当前登录用户（附带 token_hash）；未登录返回 null。 */
async function getAuth(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT s.token_hash, s.expires_at, u.id, u.username, u.nickname, u.role, u.status,
            u.must_change_password, u.created_at, u.last_login_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (row.expires_at <= Date.now() || row.status !== 'active') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return row;
}

function requireAuth(auth) {
  if (!auth) throw new HttpError(401, 'UNAUTHORIZED', '登录已过期，请重新登录');
  return auth;
}

function requireActive(auth) {
  requireAuth(auth);
  if (auth.must_change_password) {
    throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', '请先修改临时密码后再继续使用');
  }
  return auth;
}

async function requireAdmin(auth) {
  requireActive(auth);
  if (auth.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', '需要管理员权限');
  return auth;
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname || row.username,
    role: row.role,
    status: row.status,
    must_change_password: !!row.must_change_password,
    created_at: row.created_at,
    last_login_at: row.last_login_at ?? null,
  };
}

function publicSettings(row) {
  return {
    history_diamonds: Number(row?.history_diamonds || 0),
    rate100_cents: row?.rate100_cents === undefined ? 1000 : Number(row.rate100_cents),
  };
}

async function getSettings(env, userId) {
  const row = await env.DB.prepare('SELECT history_diamonds, rate100_cents FROM settings WHERE user_id = ?').bind(userId).first();
  return publicSettings(row);
}

function publicRecord(row) {
  return {
    id: row.id,
    date: row.record_date,
    method: row.method,
    diamonds: Number(row.diamonds),
    expense_cents: Number(row.expense_cents),
    note: row.note || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function loadRecords(env, userId) {
  const rows = await env.DB.prepare(
    `SELECT id, record_date, method, diamonds, expense_cents, note, created_at, updated_at
       FROM records WHERE user_id = ? ORDER BY record_date DESC, id DESC LIMIT 5000`,
  )
    .bind(userId)
    .all();
  return (rows.results || []).map(publicRecord);
}

// ---------------------------------------------------------------------------
// 认证
// ---------------------------------------------------------------------------

async function handleRegister(request, env) {
  if (!(await allowRate(env, request, 'register', 20, 60 * 60 * 1000))) {
    throw new HttpError(429, 'RATE_LIMITED', '注册操作过于频繁，请稍后再试');
  }
  const body = await readJsonBody(request);
  const username = String(body.username ?? '').trim();
  const password = typeof body.password === 'string' ? body.password : '';
  const rawNickname = cleanSingleLine(body.nickname ?? '');
  const fields = {};
  const uProblem = usernameProblem(username);
  if (uProblem) fields.username = uProblem;
  const pProblem = passwordProblem(password);
  if (pProblem) fields.password = pProblem;
  let nickname = rawNickname || username;
  if (rawNickname) {
    const nProblem = nicknameProblem(rawNickname);
    if (nProblem) fields.nickname = nProblem;
  }
  if (Object.keys(fields).length) throw validationError(fields);

  const existing = await env.DB.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').bind(username).first();
  if (existing) throw new HttpError(409, 'USERNAME_TAKEN', '该用户名已被注册，换一个试试');

  const now = Date.now();
  const hash = await hashPassword(password);
  let result;
  try {
    result = await env.DB.prepare(
      `INSERT INTO users (username, nickname, password_hash, role, status, created_at, updated_at, password_changed_at)
       VALUES (?, ?, ?, 'user', 'active', ?, ?, ?)`,
    )
      .bind(username, nickname, hash, now, now, now)
      .run();
  } catch (err) {
    if (String(err).includes('UNIQUE')) throw new HttpError(409, 'USERNAME_TAKEN', '该用户名已被注册，换一个试试');
    throw err;
  }
  let userId = result?.meta?.last_row_id;
  if (!userId) {
    const created = await env.DB.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').bind(username).first();
    userId = created?.id;
  }
  if (!userId) throw new Error('Failed to create user');
  await env.DB.prepare('INSERT INTO settings (user_id, updated_at) VALUES (?, ?)').bind(userId, now).run();
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
  const session = await createSession(env, request, userId);
  return json({ user: publicUser(user), settings: publicSettings(null) }, 201, { 'Set-Cookie': session.cookie });
}

async function handleLogin(request, env) {
  if (!(await allowRate(env, request, 'login', 60, 15 * 60 * 1000))) {
    throw new HttpError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
  }
  const body = await readJsonBody(request);
  const username = String(body.username ?? '').trim();
  const password = typeof body.password === 'string' ? body.password : '';
  const fields = {};
  if (!username) fields.username = '请输入用户名';
  if (!password) fields.password = '请输入密码';
  if (Object.keys(fields).length) throw validationError(fields);

  const user = await env.DB.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').bind(username).first();
  if (!user) {
    // 让不存在的用户名也消耗近似的时间，降低用户名枚举风险。
    await hashPassword(password);
    throw new HttpError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }
  const now = Date.now();
  if (user.locked_until && user.locked_until > now) {
    const minutes = Math.ceil((user.locked_until - now) / 60000);
    throw new HttpError(429, 'ACCOUNT_LOCKED', `登录失败次数过多，请 ${minutes} 分钟后再试，或联系管理员解锁`);
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    const attempts = user.locked_until && user.locked_until <= now ? 1 : Number(user.failed_attempts || 0) + 1;
    const lockedUntil = attempts >= 5 ? now + 15 * 60 * 1000 : null;
    await env.DB.prepare('UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?')
      .bind(attempts, lockedUntil, now, user.id)
      .run();
    if (lockedUntil) {
      throw new HttpError(429, 'ACCOUNT_LOCKED', '密码连续错误 5 次，账号已临时锁定 15 分钟；可联系管理员解锁');
    }
    throw new HttpError(401, 'INVALID_CREDENTIALS', `用户名或密码错误，还可尝试 ${Math.max(0, 5 - attempts)} 次`);
  }
  if (user.status !== 'active') throw new HttpError(403, 'ACCOUNT_DISABLED', '账号已被禁用，请联系管理员');
  await env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, user.id)
    .run();
  const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  const session = await createSession(env, request, user.id);
  const settings = await getSettings(env, user.id);
  return json({ user: publicUser(fresh), settings }, 200, { 'Set-Cookie': session.cookie });
}

async function handleLogout(request, env, auth) {
  if (auth) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(auth.token_hash).run();
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(request) });
}

async function handleChangePassword(request, env, auth) {
  const body = await readJsonBody(request);
  const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';
  const newPassword = typeof body.new_password === 'string' ? body.new_password : '';
  const fields = {};
  if (!currentPassword) fields.current_password = '请输入当前密码';
  const pProblem = passwordProblem(newPassword);
  if (pProblem) fields.new_password = pProblem;
  if (Object.keys(fields).length) throw validationError(fields);
  if (currentPassword === newPassword) {
    throw validationError({ new_password: '新密码不能与当前密码相同' });
  }
  if (!(await allowRate(env, request, 'password', 30, 15 * 60 * 1000))) {
    throw new HttpError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
  }
  const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(auth.id).first();
  if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
    throw new HttpError(400, 'INVALID_CURRENT_PASSWORD', '当前密码不正确');
  }
  const now = Date.now();
  const newHash = await hashPassword(newPassword);
  await env.DB.prepare(
    `UPDATE users SET password_hash = ?, must_change_password = 0, failed_attempts = 0, locked_until = NULL,
                      password_changed_at = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(newHash, now, now, auth.id)
    .run();
  // 修改密码后让该账号的所有旧会话失效，再给当前设备一个新会话。
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(auth.id).run();
  const session = await createSession(env, request, auth.id);
  const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.id).first();
  const settings = await getSettings(env, auth.id);
  return json({ user: publicUser(fresh), settings }, 200, { 'Set-Cookie': session.cookie });
}

async function handleGetMe(request, env, auth) {
  const settings = await getSettings(env, auth.id);
  return json({ user: publicUser(auth), settings });
}

async function handleUpdateMe(request, env, auth) {
  requireActive(auth);
  const body = await readJsonBody(request);
  const fields = {};
  const updates = {};
  if (Object.prototype.hasOwnProperty.call(body, 'nickname')) {
    const value = cleanSingleLine(body.nickname);
    const problem = nicknameProblem(value);
    if (problem) fields.nickname = problem;
    else updates.nickname = value;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'history_diamonds')) {
    const value = toNonNegativeInt(body.history_diamonds, MAX_HISTORY_DIAMONDS);
    if (value === null) fields.history_diamonds = '历史累计钻石需为 0 或正整数';
    else updates.history_diamonds = value;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'rate100_cents')) {
    const value = toNonNegativeInt(body.rate100_cents, MAX_RATE100_CENTS);
    if (value === null) fields.rate100_cents = '100 钻石的价值需为不小于 0 的金额';
    else updates.rate100_cents = value;
  }
  if (Object.keys(fields).length) throw validationError(fields);
  if (!Object.keys(updates).length) throw new HttpError(400, 'NO_CHANGES', '没有可保存的修改');

  const now = Date.now();
  const current = await getSettings(env, auth.id);
  const next = { ...current, ...updates };
  const statements = [];
  if (updates.nickname !== undefined) {
    statements.push(env.DB.prepare('UPDATE users SET nickname = ?, updated_at = ? WHERE id = ?').bind(updates.nickname, now, auth.id));
  }
  statements.push(
    env.DB.prepare(
      `INSERT INTO settings (user_id, history_diamonds, rate100_cents, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET history_diamonds = excluded.history_diamonds,
                                          rate100_cents = excluded.rate100_cents,
                                          updated_at = excluded.updated_at`,
    ).bind(auth.id, next.history_diamonds, next.rate100_cents, now),
  );
  await env.DB.batch(statements);
  const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.id).first();
  return json({ user: publicUser(fresh), settings: publicSettings(next) });
}

// ---------------------------------------------------------------------------
// 钻石记录（用户自己的数据）
// ---------------------------------------------------------------------------

function validateRecord(body) {
  const fields = {};
  const date = String(body.date ?? '').trim();
  const dProblem = dateProblem(date);
  if (dProblem) fields.date = dProblem;

  const method = normalizeMethod(body.method);
  const mProblem = methodProblem(method);
  if (mProblem) fields.method = mProblem;

  const diamonds = toNonNegativeInt(body.diamonds, MAX_DIAMONDS);
  if (diamonds === null) fields.diamonds = '新增钻石需为 0 或正整数';

  let expenseCents = 0;
  if (body.expense_cents !== undefined && body.expense_cents !== null) {
    const parsed = toNonNegativeInt(body.expense_cents, MAX_EXPENSE_CENTS);
    if (parsed === null) fields.expense_cents = '开支需为不小于 0 的金额';
    else expenseCents = parsed;
  }

  let note = '';
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') fields.note = '备注格式有误';
    else {
      note = body.note.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
      if (charLength(note) > 200) fields.note = '备注最多 200 个字';
    }
  }
  if (Object.keys(fields).length) return { fields };
  return { value: { date, method, diamonds, expense_cents: expenseCents, note } };
}

async function ownRecord(env, userId, id) {
  return env.DB.prepare('SELECT * FROM records WHERE id = ? AND user_id = ?').bind(id, userId).first();
}

async function handleCreateRecord(request, env, auth) {
  requireActive(auth);
  const body = await readJsonBody(request);
  const parsed = validateRecord(body);
  if (parsed.fields) throw validationError(parsed.fields);
  const v = parsed.value;
  const now = Date.now();
  const result = await env.DB.prepare(
    `INSERT INTO records (user_id, record_date, method, diamonds, expense_cents, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(auth.id, v.date, v.method, v.diamonds, v.expense_cents, v.note, now, now)
    .run();
  const id = result?.meta?.last_row_id;
  const row = await ownRecord(env, auth.id, id);
  return json({ record: publicRecord(row) }, 201);
}

async function handleUpdateRecord(request, env, auth, id) {
  requireActive(auth);
  const existing = await ownRecord(env, auth.id, id);
  if (!existing) throw new HttpError(404, 'RECORD_NOT_FOUND', '记录不存在或不属于你');
  const body = await readJsonBody(request);
  const parsed = validateRecord(body);
  if (parsed.fields) throw validationError(parsed.fields);
  const v = parsed.value;
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE records SET record_date = ?, method = ?, diamonds = ?, expense_cents = ?, note = ?, updated_at = ?
      WHERE id = ? AND user_id = ?`,
  )
    .bind(v.date, v.method, v.diamonds, v.expense_cents, v.note, now, id, auth.id)
    .run();
  const row = await ownRecord(env, auth.id, id);
  return json({ record: publicRecord(row) });
}

async function handleDeleteRecord(env, auth, id) {
  requireActive(auth);
  const existing = await ownRecord(env, auth.id, id);
  if (!existing) throw new HttpError(404, 'RECORD_NOT_FOUND', '记录不存在或不属于你');
  await env.DB.prepare('DELETE FROM records WHERE id = ? AND user_id = ?').bind(id, auth.id).run();
  return json({ ok: true, id });
}

async function handleRenameMethod(request, env, auth) {
  requireActive(auth);
  const body = await readJsonBody(request);
  const oldName = normalizeMethod(body.old_name);
  const newName = normalizeMethod(body.new_name);
  const fields = {};
  if (!oldName) fields.old_name = '请指定要重命名的跑法';
  const problem = methodProblem(newName);
  if (problem) fields.new_name = problem;
  if (Object.keys(fields).length) throw validationError(fields);
  if (oldName === newName) throw validationError({ new_name: '新名称与原来相同' });
  const oldCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND method = ?')
    .bind(auth.id, oldName)
    .first();
  if (!oldCount || !oldCount.n) throw new HttpError(404, 'METHOD_NOT_FOUND', '没有找到这个跑法的记录');
  const targetCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND method = ?')
    .bind(auth.id, newName)
    .first();
  const merged = !!(targetCount && targetCount.n > 0);
  const result = await env.DB.prepare('UPDATE records SET method = ?, updated_at = ? WHERE user_id = ? AND method = ?')
    .bind(newName, Date.now(), auth.id, oldName)
    .run();
  return json({ ok: true, updated: result?.meta?.changes ?? 0, merged, method: newName });
}

// ---------------------------------------------------------------------------
// 管理员后台
// ---------------------------------------------------------------------------

async function writeAudit(env, actor, action, target, detail = '') {
  await env.DB.prepare(
    `INSERT INTO audit_logs (actor_id, actor_username, action, target_user_id, target_username, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(actor.id, actor.username, action, target.id, target.username, detail, Date.now())
    .run();
}

function adminSummary(row) {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname || row.username,
    role: row.role,
    status: row.status,
    must_change_password: !!row.must_change_password,
    failed_attempts: Number(row.failed_attempts || 0),
    locked_until: row.locked_until ?? null,
    created_at: row.created_at,
    last_login_at: row.last_login_at ?? null,
    record_count: Number(row.record_count || 0),
    total_diamonds: Number(row.total_diamonds || 0),
    total_expense_cents: Number(row.total_expense_cents || 0),
    history_diamonds: Number(row.history_diamonds || 0),
  };
}

const ADMIN_SUMMARY_SELECT = `
  SELECT u.id, u.username, u.nickname, u.role, u.status, u.must_change_password,
         u.failed_attempts, u.locked_until, u.created_at, u.last_login_at,
         COALESCE(r.cnt, 0) AS record_count,
         COALESCE(r.diamonds, 0) AS total_diamonds,
         COALESCE(r.expense_cents, 0) AS total_expense_cents,
         COALESCE(st.history_diamonds, 0) AS history_diamonds
    FROM users u
    LEFT JOIN (
      SELECT user_id, COUNT(*) AS cnt, SUM(diamonds) AS diamonds, SUM(expense_cents) AS expense_cents
        FROM records GROUP BY user_id
    ) r ON r.user_id = u.id
    LEFT JOIN settings st ON st.user_id = u.id`;

async function getAdminSummary(env, id) {
  const row = await env.DB.prepare(`${ADMIN_SUMMARY_SELECT} WHERE u.id = ?`).bind(id).first();
  return row ? adminSummary(row) : null;
}

async function handleAdminOverview(request, env) {
  const now = Date.now();
  const u = await env.DB.prepare(
    `SELECT COUNT(*) AS total_users,
            COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active_users,
            COALESCE(SUM(CASE WHEN status = 'disabled' THEN 1 ELSE 0 END), 0) AS disabled_users,
            COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS admin_users,
            COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS new_users_7d
       FROM users`,
  )
    .bind(now - 7 * 24 * 60 * 60 * 1000)
    .first();
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS total_records, COALESCE(SUM(diamonds), 0) AS total_diamonds,
            COALESCE(SUM(expense_cents), 0) AS total_expense_cents FROM records`,
  ).first();
  const logs = await env.DB.prepare(
    `SELECT id, actor_username, action, target_username, detail, created_at
       FROM audit_logs ORDER BY id DESC LIMIT 20`,
  ).all();
  return json({
    overview: {
      total_users: Number(u?.total_users || 0),
      active_users: Number(u?.active_users || 0),
      disabled_users: Number(u?.disabled_users || 0),
      admin_users: Number(u?.admin_users || 0),
      new_users_7d: Number(u?.new_users_7d || 0),
      total_records: Number(r?.total_records || 0),
      total_diamonds: Number(r?.total_diamonds || 0),
      total_expense_cents: Number(r?.total_expense_cents || 0),
    },
    audit: (logs.results || []).map((x) => ({ ...x })),
  });
}

async function handleAdminUsers(request, env, url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const status = url.searchParams.get('status') || '';
  const role = url.searchParams.get('role') || '';
  const conditions = [];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    conditions.push("(u.username LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (status === 'active' || status === 'disabled') {
    conditions.push('u.status = ?');
    params.push(status);
  }
  if (role === 'user' || role === 'admin') {
    conditions.push('u.role = ?');
    params.push(role);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u${where}`).bind(...params).first();
  const total = Number(totalRow?.n || 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE_ADMIN));
  let page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  if (page > totalPages) page = totalPages;
  const offset = (page - 1) * PAGE_SIZE_ADMIN;
  const rows = await env.DB.prepare(
    `${ADMIN_SUMMARY_SELECT}${where} ORDER BY u.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, PAGE_SIZE_ADMIN, offset)
    .all();
  return json({
    users: (rows.results || []).map(adminSummary),
    total,
    page,
    page_size: PAGE_SIZE_ADMIN,
    total_pages: totalPages,
  });
}

async function handleAdminUserDetail(env, id) {
  const summary = await getAdminSummary(env, id);
  if (!summary) throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
  const stats = await env.DB.prepare(
    `SELECT COUNT(*) AS record_count, COALESCE(SUM(diamonds), 0) AS total_diamonds,
            COALESCE(SUM(expense_cents), 0) AS total_expense_cents,
            MIN(record_date) AS first_record_date, MAX(record_date) AS last_record_date
       FROM records WHERE user_id = ?`,
  )
    .bind(id)
    .first();
  const recent = await env.DB.prepare(
    `SELECT id, record_date, method, diamonds, expense_cents, note, created_at, updated_at
       FROM records WHERE user_id = ? ORDER BY record_date DESC, id DESC LIMIT 5`,
  )
    .bind(id)
    .all();
  return json({
    user: summary,
    stats: {
      record_count: Number(stats?.record_count || 0),
      total_diamonds: Number(stats?.total_diamonds || 0),
      total_expense_cents: Number(stats?.total_expense_cents || 0),
      first_record_date: stats?.first_record_date || null,
      last_record_date: stats?.last_record_date || null,
    },
    recent_records: (recent.results || []).map(publicRecord),
  });
}

async function handleAdminPatchUser(request, env, auth, id) {
  const target = await env.DB.prepare('SELECT id, username, role, status, must_change_password FROM users WHERE id = ?')
    .bind(id)
    .first();
  if (!target) throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
  const body = await readJsonBody(request);
  const hasStatus = Object.prototype.hasOwnProperty.call(body, 'status');
  const hasRole = Object.prototype.hasOwnProperty.call(body, 'role');
  if (!hasStatus && !hasRole) throw validationError({ status: '没有指定要修改的内容' });
  const fields = {};
  let nextStatus = target.status;
  let nextRole = target.role;
  if (hasStatus) {
    if (body.status !== 'active' && body.status !== 'disabled') fields.status = '状态值无效';
    else nextStatus = body.status;
  }
  if (hasRole) {
    if (body.role !== 'user' && body.role !== 'admin') fields.role = '角色值无效';
    else nextRole = body.role;
  }
  if (Object.keys(fields).length) throw validationError(fields);

  if (target.id === auth.id && nextStatus !== target.status) {
    throw new HttpError(400, 'SELF_ACTION', '不能禁用当前登录的管理员账号');
  }
  if (target.id === auth.id && nextRole !== target.role) {
    throw new HttpError(400, 'SELF_ROLE', '不能修改自己的管理员身份');
  }
  if (target.role === 'admin' && (nextStatus === 'disabled' || nextRole !== 'admin')) {
    const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?")
      .bind(target.id)
      .first();
    if (!others || !others.n) throw new HttpError(400, 'LAST_ADMIN', '至少需要保留一个可用的管理员账号');
  }

  const now = Date.now();
  const statements = [];
  const audits = [];
  if (nextStatus !== target.status) {
    statements.push(env.DB.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').bind(nextStatus, now, target.id));
    if (nextStatus === 'disabled') statements.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id));
    audits.push([nextStatus === 'disabled' ? 'user.disable' : 'user.enable', '']);
  }
  if (nextRole !== target.role) {
    statements.push(env.DB.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').bind(nextRole, now, target.id));
    audits.push([nextRole === 'admin' ? 'user.promote' : 'user.demote', '']);
  }
  if (!statements.length) return json({ user: await getAdminSummary(env, id) });
  await env.DB.batch(statements);
  for (const [action, detail] of audits) await writeAudit(env, auth, action, target, detail);
  return json({ user: await getAdminSummary(env, id) });
}

async function handleAdminResetPassword(env, auth, id) {
  const target = await env.DB.prepare('SELECT id, username FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
  if (target.id === auth.id) throw new HttpError(400, 'SELF_ACTION', '请在“我的”页面修改自己的密码');
  const temp = generateTemporaryPassword();
  const hash = await hashPassword(temp);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL,
                        password_changed_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(hash, now, now, id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
  ]);
  await writeAudit(env, auth, 'user.reset_password', target, '');
  return json({ ok: true, temporary_password: temp, user: { id: target.id, username: target.username } });
}

async function handleAdminUnlock(env, auth, id) {
  const target = await env.DB.prepare('SELECT id, username FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
  await env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?')
    .bind(Date.now(), id)
    .run();
  await writeAudit(env, auth, 'user.unlock', target, '');
  return json({ ok: true });
}

async function handleAdminDeleteUser(env, auth, id) {
  const target = await env.DB.prepare('SELECT id, username, role, status FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
  if (target.id === auth.id) throw new HttpError(400, 'SELF_ACTION', '不能删除当前登录的管理员账号');
  if (target.role === 'admin') {
    const others = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?",
    )
      .bind(target.id)
      .first();
    if (!others || !others.n) throw new HttpError(400, 'LAST_ADMIN', '至少需要保留一个可用的管理员账号');
  }
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM settings WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM records WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
    env.DB.prepare(
      `INSERT INTO audit_logs (actor_id, actor_username, action, target_user_id, target_username, detail, created_at)
       VALUES (?, ?, 'user.delete', ?, ?, '', ?)`,
    ).bind(auth.id, auth.username, target.id, target.username, now),
  ]);
  return json({ ok: true, id });
}

// ---------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------

async function handleApi(request, env) {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } }, 405);
  }

  if (!['GET', 'HEAD'].includes(method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) {
      throw new HttpError(403, 'BAD_ORIGIN', '请求来源不被允许');
    }
  }

  if (path === '/api/health' && method === 'GET') return json({ ok: true });

  // 公开认证接口
  if (path === '/api/auth/register' && method === 'POST') return handleRegister(request, env);
  if (path === '/api/auth/login' && method === 'POST') return handleLogin(request, env);
  if (path === '/api/auth/logout' && method === 'POST') return handleLogout(request, env, await getAuth(request, env));

  const auth = await getAuth(request, env);

  // 当前用户
  if (path === '/api/me') {
    requireAuth(auth);
    if (method === 'GET') return handleGetMe(request, env, auth);
    if (method === 'PATCH') return handleUpdateMe(request, env, auth);
    return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } }, 405);
  }
  if (path === '/api/account/password' && method === 'POST') {
    requireAuth(auth);
    return handleChangePassword(request, env, auth);
  }

  // 钻石记录
  if (path === '/api/records') {
    requireAuth(auth);
    if (method === 'GET') {
      requireActive(auth);
      return json({ records: await loadRecords(env, auth.id) });
    }
    if (method === 'POST') return handleCreateRecord(request, env, auth);
    return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } }, 405);
  }
  let match = path.match(/^\/api\/records\/(\d+)$/);
  if (match) {
    requireAuth(auth);
    const id = Number(match[1]);
    if (method === 'PATCH') return handleUpdateRecord(request, env, auth, id);
    if (method === 'DELETE') return handleDeleteRecord(env, auth, id);
    return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } }, 405);
  }
  if (path === '/api/methods/rename' && method === 'POST') {
    requireAuth(auth);
    return handleRenameMethod(request, env, auth);
  }

  // 管理员后台
  if (path.startsWith('/api/admin/')) {
    const admin = await requireAdmin(auth);
    if (path === '/api/admin/overview' && method === 'GET') return handleAdminOverview(request, env);
    if (path === '/api/admin/users' && method === 'GET') return handleAdminUsers(request, env, url);
    let m = path.match(/^\/api\/admin\/users\/(\d+)$/);
    if (m) {
      const id = Number(m[1]);
      if (method === 'GET') return handleAdminUserDetail(env, id);
      if (method === 'PATCH') return handleAdminPatchUser(request, env, admin, id);
      if (method === 'DELETE') return handleAdminDeleteUser(env, admin, id);
      return json({ error: { code: 'METHOD_NOT_ALLOWED', message: '不支持的请求方法' } }, 405);
    }
    m = path.match(/^\/api\/admin\/users\/(\d+)\/(reset-password|unlock)$/);
    if (m && method === 'POST') {
      const id = Number(m[1]);
      if (m[2] === 'reset-password') return handleAdminResetPassword(env, admin, id);
      return handleAdminUnlock(env, admin, id);
    }
    throw new HttpError(404, 'NOT_FOUND', '接口不存在');
  }

  throw new HttpError(404, 'NOT_FOUND', '接口不存在');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isHttps = url.protocol === 'https:';
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    if (isApi) {
      let response;
      try {
        response = await handleApi(request, env);
      } catch (error) {
        if (error instanceof HttpError) {
          const payload = { error: { code: error.code, message: error.message } };
          if (error.fields) payload.error.fields = error.fields;
          response = json(payload, error.status);
        } else {
          console.error('Unhandled API error:', error && error.stack ? error.stack : error);
          response = json({ error: { code: 'INTERNAL_ERROR', message: '服务器开小差了，请稍后再试' } }, 500);
        }
      }
      return withSecurityHeaders(response, isHttps);
    }
    try {
      const response = await env.ASSETS.fetch(request);
      return withSecurityHeaders(response, isHttps);
    } catch (error) {
      console.error('Asset error:', error && error.stack ? error.stack : error);
      return withSecurityHeaders(new Response('服务暂时不可用', { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }), isHttps);
    }
  },
};
