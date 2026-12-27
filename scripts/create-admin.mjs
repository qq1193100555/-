#!/usr/bin/env node
// 创建（或重置）管理员账号。必须在 D1 迁移完成后运行。
// 用法：
//   npm run create-admin                       # 默认用户名 admin，随机临时密码
//   npm run create-admin -- --username admin --nickname 站长
//   npm run create-admin -- --username admin --reset   # 重置已有管理员
// 部署脚本可用环境变量 WRANGLER_CLI 指定 wrangler 的 bin/wrangler.js 路径。

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateTemporaryPassword,
  hashPassword,
  nicknameProblem,
  passwordProblem,
  usernameProblem,
} from '../worker/lib.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--reset') out.reset = true;
    else if (['--username', '--nickname', '--password'].includes(a)) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`缺少 ${a} 的值`);
      out[a.slice(2)] = value;
    } else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return out;
}

function usage() {
  console.log('用法：npm run create-admin -- [--username admin] [--nickname 站长] [--password 自定义临时密码] [--reset]');
  console.log('不传 --password 时会生成随机临时密码；首次登录会被要求修改密码。');
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  usage();
  process.exit(1);
}
if (args.help) {
  usage();
  process.exit(0);
}

const username = (args.username || 'admin').trim();
const uProblem = usernameProblem(username);
if (uProblem) {
  console.error('用户名无效：' + uProblem);
  process.exit(1);
}
const nickname = (args.nickname || '站长').trim();
const nProblem = nicknameProblem(nickname);
if (nProblem) {
  console.error('昵称无效：' + nProblem);
  process.exit(1);
}
let password = args.password;
if (password !== undefined) {
  const pProblem = passwordProblem(password);
  if (pProblem) {
    console.error('临时密码不符合规则：' + pProblem);
    process.exit(1);
  }
} else {
  password = generateTemporaryPassword();
}

const cliEnv = process.env.WRANGLER_CLI;
let command;
let prefix;
if (cliEnv) {
  if (/\.(?:c|m)?js$/i.test(cliEnv)) {
    command = process.execPath;
    prefix = [cliEnv];
  } else if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(cliEnv)) {
    command = cliEnv;
    prefix = [];
  } else {
    command = cliEnv;
    prefix = [];
  }
} else {
  command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  prefix = ['--yes', 'wrangler'];
}

function d1(sql) {
  const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
  const result = spawnSync(command, [...prefix, 'd1', 'execute', 'DB', '--remote', '--json', '--command', sql], {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, CI: '1', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false' },
    shell: useShell,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`wrangler 执行失败（退出码 ${result.status}）：\n${result.stderr || ''}\n${result.stdout || ''}`);
  }
  const text = (result.stdout || '').trim();
  try {
    // --json 正常输出为纯 JSON；兼容 wrangler 在前面打印提示行的情况。
    const start = Math.min(...[text.indexOf('['), text.indexOf('{')].filter((x) => x >= 0));
    return JSON.parse(text.slice(start));
  } catch {
    throw new Error(`无法解析 wrangler 输出：\n${text}\n${result.stderr || ''}`);
  }
}

function firstRow(result) {
  const arr = Array.isArray(result) ? result : [result];
  for (const item of arr) {
    if (item && Array.isArray(item.results) && item.results.length) return item.results[0];
    if (item && item.results && typeof item.results === 'object' && !Array.isArray(item.results)) return item.results;
  }
  return null;
}

function quote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

try {
  console.log(`正在通过 Wrangler 连接远程 D1，为 ${username} ${args.reset ? '重置' : '创建'}管理员账号...`);
  const existing = firstRow(d1(`SELECT id, username, role FROM users WHERE username = ${quote(username)} COLLATE NOCASE LIMIT 1`));
  const now = Date.now();
  const hash = await hashPassword(password);
  const sqlHash = quote(hash);
  let userId;
  if (existing && existing.id) {
    if (!args.reset) {
      console.error(`用户 ${username} 已存在。如需把它重置为管理员并生成新的临时密码，请加 --reset。`);
      process.exit(1);
    }
    userId = existing.id;
    d1(`UPDATE users SET nickname = ${quote(nickname)}, password_hash = ${sqlHash}, role = 'admin', status = 'active', must_change_password = 1, failed_attempts = 0, locked_until = NULL, password_changed_at = ${now}, updated_at = ${now} WHERE id = ${Number(userId)}`);
    d1(`DELETE FROM sessions WHERE user_id = ${Number(userId)}`);
    d1(`INSERT INTO settings (user_id, history_diamonds, rate100_cents, updated_at) VALUES (${Number(userId)}, 0, 1000, ${now}) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at`);
  } else {
    d1(`INSERT INTO users (username, nickname, password_hash, role, status, must_change_password, created_at, updated_at, password_changed_at) VALUES (${quote(username)}, ${quote(nickname)}, ${sqlHash}, 'admin', 'active', 1, ${now}, ${now}, ${now})`);
    const row = firstRow(d1(`SELECT id FROM users WHERE username = ${quote(username)} COLLATE NOCASE LIMIT 1`));
    if (!row || !row.id) throw new Error('创建用户后未能查询到用户 ID');
    userId = row.id;
    d1(`INSERT INTO settings (user_id, history_diamonds, rate100_cents, updated_at) VALUES (${Number(userId)}, 0, 1000, ${now}) ON CONFLICT(user_id) DO UPDATE SET updated_at = excluded.updated_at`);
  }
  d1(`INSERT INTO audit_logs (actor_id, actor_username, action, target_user_id, target_username, detail, created_at) VALUES (NULL, 'system', 'admin.bootstrap', ${Number(userId)}, ${quote(username)}, ${args.reset ? "'reset'" : "'create'"}, ${now})`);

  console.log('');
  console.log('==================================================');
  console.log('  管理员账号已就绪（仅本次显示临时密码，请立即保存）');
  console.log('==================================================');
  console.log(`  登录地址：部署完成后 Workers 的访问地址`);
  console.log(`  用户名：  ${username}`);
  console.log(`  临时密码：${password}`);
  console.log('--------------------------------------------------');
  console.log('  首次登录会强制要求修改密码。');
  console.log('  如果要把此账号改成普通用户，可在后台的“用户管理”中操作。');
  console.log('==================================================');
} catch (err) {
  console.error('创建管理员失败：' + (err && err.message ? err.message : err));
  process.exit(1);
}
