// 钻石账本 · 可被 Worker 与 Node 测试共用的纯工具函数（仅使用 Web Crypto / 标准 API）

export const PBKDF2_ITERATIONS = 100000;

const encoder = new TextEncoder();

export function bytesToBase64(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
  return btoa(binary);
}

export function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function toBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function randomToken(byteLength = 32) {
  return toBase64Url(randomBytes(byteLength));
}

/** 12 位临时密码：含大小写字母与数字，避开 0/O/1/l/I 等易混字符。 */
export function generateTemporaryPassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const pick = (set) => {
    const limit = 256 - (256 % set.length);
    const buf = new Uint8Array(1);
    for (;;) {
      crypto.getRandomValues(buf);
      if (buf[0] < limit) return set[buf[0] % set.length];
    }
  };
  let out = 'Dm' + pick(digits);
  for (let i = 0; i < 9; i++) out += pick(all);
  return out;
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password, iterations = PBKDF2_ITERATIONS) {
  const salt = randomBytes(16);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, 256);
  return `pbkdf2_sha256$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(bits)}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || typeof password !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1000000) return false;
  let salt;
  let expected;
  try {
    salt = base64ToBytes(parts[2]);
    expected = base64ToBytes(parts[3]);
  } catch {
    return false;
  }
  try {
    const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, expected.length * 8),
    );
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export function charLength(value) {
  return Array.from(value).length;
}

/** 清理单行文本：全半角统一、去掉控制/零宽字符、合并空白并去掉首尾空格。 */
export function cleanSingleLine(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function usernameProblem(username) {
  if (typeof username !== 'string' || !username) return '请输入用户名';
  const len = charLength(username);
  if (len < 3 || len > 20) return '用户名需为 3–20 个字符';
  if (!/^[A-Za-z0-9_\u4e00-\u9fff]+$/.test(username)) return '用户名只能包含中英文、数字和下划线';
  return null;
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || !password) return '请输入密码';
  const len = charLength(password);
  if (len < 8 || len > 72) return '密码需为 8–72 个字符';
  if (/\s/.test(password)) return '密码不能包含空格或换行';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return '密码需同时包含字母和数字';
  return null;
}

export function normalizeMethod(value) {
  return cleanSingleLine(value);
}

export function methodProblem(method) {
  if (typeof method !== 'string' || !method) return '请填写脚本跑法名称';
  if (charLength(method) > 30) return '跑法名称最多 30 个字';
  return null;
}

export function nicknameProblem(nickname) {
  if (typeof nickname !== 'string' || !nickname) return '请输入昵称';
  if (charLength(nickname) > 30) return '昵称最多 30 个字';
  return null;
}

export function dateProblem(date) {
  if (typeof date !== 'string' || !date) return '请选择日期';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '日期格式应为 YYYY-MM-DD';
  const [y, m, d] = date.split('-').map(Number);
  if (y < 2000 || y > 2100) return '日期超出可记录范围（2000–2100 年）';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '请输入真实存在的日期';
  return null;
}

/** 接受非负整数（数字或纯数字字符串）；最多允许到 max；其它返回 null。 */
export function toNonNegativeInt(value, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || value > max) return null;
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 0 || n > max) return null;
    return n;
  }
  return null;
}

export function parseCookies(request) {
  const header = request.headers.get('cookie') || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

/** 用于 SQLite LIKE ... ESCAPE '\' 的字面量匹配。 */
export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => '\\' + ch);
}
