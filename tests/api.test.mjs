// API integration smoke tests against the real Worker handler + SQLite D1 shim.
// Run: node --test tests/api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { createTestServer, seedAdmin } from './app-server.mjs';

class Browser {
  constructor(base) {
    this.base = base;
    this.cookie = '';
  }
  async raw(method, pathname, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(this.base + pathname, { method, headers, body: payload });
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      if (pair.startsWith('dt_session=')) {
        this.cookie = pair === 'dt_session=' ? '' : pair;
      }
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  get(pathname) { return this.raw('GET', pathname); }
  post(pathname, body = {}) { return this.raw('POST', pathname, body); }
  patch(pathname, body = {}) { return this.raw('PATCH', pathname, body); }
  del(pathname) { return this.raw('DELETE', pathname); }
}

function ok(response, status = 200) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  return response.data;
}

test('Diamond Tracker API end-to-end', async (t) => {
  const app = await createTestServer({ dbFile: path.join(import.meta.dirname, '.tmp', 'api.sqlite') });
  try {
    const adminId = await seedAdmin(app.db);
    const guest = new Browser(app.url);

    await t.test('health, static assets, security headers', async () => {
      assert.deepEqual(ok(await guest.get('/api/health')), { ok: true });
      const page = await guest.get('/');
      assert.equal(page.status, 200);
      assert.match(String(page.data), /<!DOCTYPE html>/i);
      assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
      assert.equal(page.headers.get('x-frame-options'), 'DENY');
      assert.match(page.headers.get('cache-control'), /no-cache|no-store/);
      const js = await guest.get('/app.js');
      assert.equal(js.status, 200);
      assert.match(js.headers.get('content-type'), /javascript/);
      assert.equal((await guest.get('/api/me')).status, 401);
      assert.equal((await guest.get('/api/nope')).status, 404);
    });

    await t.test('registration validation and duplicate protection', async () => {
      const validate = ok(await guest.post('/api/auth/register', { username: 'a', password: 'short' }), 400);
      assert.equal(validate.error.code, 'VALIDATION_ERROR');
      assert.ok(validate.error.fields.username);
      assert.ok(validate.error.fields.password);

      const alice = new Browser(app.url);
      const created = ok(await alice.post('/api/auth/register', { username: 'Alice_01', nickname: '小艾', password: 'Passw0rd!' }), 201);
      assert.equal(created.user.username, 'Alice_01');
      assert.equal(created.user.role, 'user');
      assert.equal(created.user.must_change_password, false);
      assert.deepEqual(created.settings, { history_diamonds: 0, rate100_cents: 1000 });
      assert.ok(alice.cookie);

      const me = ok(await alice.get('/api/me'));
      assert.equal(me.user.id, created.user.id);

      const dup = new Browser(app.url);
      const taken = ok(await dup.post('/api/auth/register', { username: 'alice_01', password: 'Passw0rd!' }), 409);
      assert.equal(taken.error.code, 'USERNAME_TAKEN');
      // Registering does not log in the browser that got a 409.
      assert.equal(dup.cookie, '');

      ok(await alice.post('/api/auth/logout'));
      assert.equal((await alice.get('/api/me')).status, 401);

      const badLogin = ok(await alice.post('/api/auth/login', { username: 'Alice_01', password: 'WrongPass1' }), 401);
      assert.equal(badLogin.error.code, 'INVALID_CREDENTIALS');
      assert.match(badLogin.error.message, /还可尝试 4 次/);

      const login = ok(await alice.post('/api/auth/login', { username: 'alice_01', password: 'Passw0rd!' }));
      assert.equal(login.user.username, 'Alice_01');
      assert.ok(alice.cookie);
    });

    const alice = new Browser(app.url);
    const bobby = new Browser(app.url);
    let aliceId;
    let bobId;
    let rec1;
    let rec2;
    let rec3;

    await t.test('profile settings and money validation', async () => {
      ok(await alice.post('/api/auth/login', { username: 'Alice_01', password: 'Passw0rd!' }));
      aliceId = ok(await alice.get('/api/me')).user.id;

      const updated = ok(await alice.patch('/api/me', { nickname: '艾琳', history_diamonds: 1200, rate100_cents: 1234 }));
      assert.equal(updated.user.nickname, '艾琳');
      assert.deepEqual(updated.settings, { history_diamonds: 1200, rate100_cents: 1234 });
      assert.equal(Object.hasOwn(updated.settings, 'user_id'), false);

      const invalid = ok(await alice.patch('/api/me', { history_diamonds: -1, rate100_cents: 1.5 }), 400);
      assert.ok(invalid.error.fields.history_diamonds);
      assert.ok(invalid.error.fields.rate100_cents);

      const empty = ok(await alice.patch('/api/me', {}), 400);
      assert.equal(empty.error.code, 'NO_CHANGES');
    });

    await t.test('record create/list/update/delete and validation', async () => {
      const invalid = ok(await alice.post('/api/records', { date: '2026-02-30', method: '', diamonds: -3, expense_cents: -1 }), 400);
      assert.ok(invalid.error.fields.date);
      assert.ok(invalid.error.fields.method);
      assert.ok(invalid.error.fields.diamonds);
      assert.ok(invalid.error.fields.expense_cents);

      rec1 = ok(await alice.post('/api/records', { date: '2026-12-01', method: '  快手  跑法  ', diamonds: 100, expense_cents: 550, note: ' 首笔\r\n记录 ' }), 201).record;
      assert.equal(rec1.method, '快手 跑法');
      assert.equal(rec1.expense_cents, 550);
      assert.equal(rec1.note, '首笔\n记录');
      rec2 = ok(await alice.post('/api/records', { date: '2026-12-02', method: '慢速跑法', diamonds: 50 }), 201).record;
      rec3 = ok(await alice.post('/api/records', { date: '2026-12-02', method: '快手 跑法', diamonds: 75, expense_cents: 120, note: '第三笔' }), 201).record;
      assert.equal(rec2.expense_cents, 0);
      assert.notEqual(rec1.id, rec2.id);

      let list = ok(await alice.get('/api/records')).records;
      assert.deepEqual(list.map((r) => r.id), [rec3.id, rec2.id, rec1.id]);
      assert.equal(list.length, 3);

      const updated = ok(await alice.patch(`/api/records/${rec1.id}`, { date: '2026-11-30', method: '慢速跑法', diamonds: 110, expense_cents: 600, note: '改过了' })).record;
      assert.equal(updated.date, '2026-11-30');
      assert.equal(updated.method, '慢速跑法');
      assert.equal(updated.diamonds, 110);
      assert.equal(updated.expense_cents, 600);
      assert.equal(updated.note, '改过了');
      assert.ok(updated.updated_at >= rec1.updated_at);

      list = ok(await alice.get('/api/records')).records;
      assert.deepEqual(list.map((r) => r.id), [rec3.id, rec2.id, rec1.id]);

      // Another user cannot read or modify Alice's records.
      bobId = ok(await bobby.post('/api/auth/register', { username: 'bob_02', nickname: '小博', password: 'BobPass123' }), 201).user.id;
      assert.deepEqual(ok(await bobby.get('/api/records')).records, []);
      assert.equal((await bobby.patch(`/api/records/${rec1.id}`, { date: '2026-11-30', method: '偷改', diamonds: 1 })).status, 404);
      assert.equal((await bobby.del(`/api/records/${rec1.id}`)).status, 404);
      // Bob must also specify the method when editing.
      const invalidEdit = ok(await bobby.post('/api/records', { date: '2026-12-05', method: 'B', diamonds: 5 }), 201).record;
      assert.ok(invalidEdit.id);
      assert.equal((await bobby.patch(`/api/records/${invalidEdit.id}`, { date: '2026-12-05', diamonds: 9 })).status, 400);
      ok(await bobby.del(`/api/records/${invalidEdit.id}`));
    });

    await t.test('method rename merges history and rejects invalid targets', async () => {
      ok(await bobby.post('/api/records', { date: '2026-12-03', method: '旧跑法', diamonds: 20 }), 201);
      ok(await bobby.post('/api/records', { date: '2026-12-04', method: '旧跑法', diamonds: 30 }), 201);
      ok(await bobby.post('/api/records', { date: '2026-12-05', method: '新跑法', diamonds: 40 }), 201);

      const same = ok(await bobby.post('/api/methods/rename', { old_name: '旧跑法', new_name: '旧跑法' }), 400);
      assert.ok(same.error.fields.new_name);
      const missing = ok(await bobby.post('/api/methods/rename', { old_name: '不存在', new_name: '新跑法' }), 404);
      assert.equal(missing.error.code, 'METHOD_NOT_FOUND');

      const merged = ok(await bobby.post('/api/methods/rename', { old_name: '旧跑法', new_name: '新跑法' }));
      assert.equal(merged.ok, true);
      assert.equal(merged.updated, 2);
      assert.equal(merged.merged, true);
      assert.equal(merged.method, '新跑法');
      const after = ok(await bobby.get('/api/records')).records;
      assert.equal(after.length, 3);
      assert.ok(after.every((r) => r.method === '新跑法'));
      assert.deepEqual(after.map((r) => r.diamonds), [40, 30, 20]);

      const renamed = ok(await bobby.post('/api/methods/rename', { old_name: '新跑法', new_name: '统一跑法' }));
      assert.equal(renamed.updated, 3);
      assert.equal(renamed.merged, false);
      assert.ok(ok(await bobby.get('/api/records')).records.every((r) => r.method === '统一跑法'));
      const badName = ok(await bobby.post('/api/methods/rename', { old_name: '统一跑法', new_name: '   ' }), 400);
      assert.ok(badName.error.fields.new_name);
    });

    await t.test('password change rotates sessions', async () => {
      const wrong = ok(await alice.post('/api/account/password', { current_password: 'Nope12345', new_password: 'NewPass456' }), 400);
      assert.equal(wrong.error.code, 'INVALID_CURRENT_PASSWORD');
      const changed = ok(await alice.post('/api/account/password', { current_password: 'Passw0rd!', new_password: 'NewPass456' }));
      assert.equal(changed.user.must_change_password, false);
      assert.ok(alice.cookie);
      ok(await alice.get('/api/me'));
      const old = new Browser(app.url);
      assert.equal((await old.post('/api/auth/login', { username: 'Alice_01', password: 'Passw0rd!' })).status, 401);
      ok(await old.post('/api/auth/login', { username: 'Alice_01', password: 'NewPass456' }));
    });

    await t.test('non-admin denied; admin overview, search, detail, audit', async () => {
      assert.equal((await alice.get('/api/admin/overview')).status, 403);
      const admin = new Browser(app.url);
      const login = ok(await admin.post('/api/auth/login', { username: 'admin', password: 'AdminPass123' }));
      assert.equal(login.user.role, 'admin');

      const overview = ok(await admin.get('/api/admin/overview'));
      assert.equal(overview.overview.total_users, 3);
      assert.equal(overview.overview.admin_users, 1);
      assert.equal(overview.overview.total_records, 6);
      assert.equal(overview.overview.total_diamonds, 110 + 50 + 75 + 20 + 30 + 40);
      assert.equal(overview.overview.total_expense_cents, 600 + 120);

      const all = ok(await admin.get('/api/admin/users'));
      assert.equal(all.total, 3);
      assert.equal(all.page, 1);
      assert.equal(all.total_pages, 1);
      assert.equal(all.users.length, 3);
      assert.ok(all.users.some((u) => u.role === 'admin' && u.record_count === 0));

      const search = ok(await admin.get('/api/admin/users?q=' + encodeURIComponent('小博')));
      assert.equal(search.total, 1);
      assert.equal(search.users[0].username, 'bob_02');
      assert.equal(search.users[0].record_count, 3);
      assert.equal(search.users[0].total_diamonds, 90);
      assert.equal(ok(await admin.get('/api/admin/users?status=disabled')).total, 0);
      assert.equal(ok(await admin.get('/api/admin/users?role=admin')).total, 1);

      const detail = ok(await admin.get(`/api/admin/users/${bobId}`));
      assert.equal(detail.user.id, bobId);
      assert.equal(detail.stats.record_count, 3);
      assert.equal(detail.recent_records.length, 3);
      assert.equal(detail.stats.first_record_date, '2026-12-03');

      // Admin-owned self-protection.
      const selfDisable = ok(await admin.patch(`/api/admin/users/${adminId}`, { status: 'disabled' }), 400);
      assert.equal(selfDisable.error.code, 'SELF_ACTION');
      assert.equal(ok(await admin.patch(`/api/admin/users/${adminId}`, { role: 'user' }), 400).error.code, 'SELF_ROLE');
      assert.equal(ok(await admin.del(`/api/admin/users/${adminId}`), 400).error.code, 'SELF_ACTION');
      assert.equal((await admin.post(`/api/admin/users/${adminId}/reset-password`)).status, 400);
      assert.equal(ok(await admin.get('/api/admin/users/99999'), 404).error.code, 'USER_NOT_FOUND');

      const audit = ok(await admin.get('/api/admin/overview')).audit;
      assert.ok(Array.isArray(audit));
    });

    await t.test('admin reset password forces change, disable/enable, unlock, promote/demote/delete', async () => {
      const admin = new Browser(app.url);
      ok(await admin.post('/api/auth/login', { username: 'admin', password: 'AdminPass123' }));

      // Wrong passwords lock Bob, which also proves the lock response.
      const freshBob = new Browser(app.url);
      for (let i = 0; i < 4; i++) {
        assert.equal((await freshBob.post('/api/auth/login', { username: 'bob_02', password: 'WrongPass123' })).status, 401);
      }
      const locked = ok(await freshBob.post('/api/auth/login', { username: 'bob_02', password: 'WrongPass123' }), 429);
      assert.equal(locked.error.code, 'ACCOUNT_LOCKED');
      assert.equal((await bobby.get('/api/me')).status, 200, 'existing session is not revoked merely by failed logins');
      ok(await admin.post(`/api/admin/users/${bobId}/unlock`));
      assert.equal((await bobby.get('/api/me')).status, 200);

      const reset = ok(await admin.post(`/api/admin/users/${bobId}/reset-password`));
      assert.match(reset.temporary_password, /\S/);
      assert.ok(reset.temporary_password.length >= 10);
      assert.equal((await bobby.get('/api/me')).status, 401, 'reset must revoke old sessions');
      const tempLogin = await freshBob.post('/api/auth/login', { username: 'bob_02', password: reset.temporary_password });
      const forced = ok(tempLogin);
      assert.equal(forced.user.must_change_password, true);
      const blocked = ok(await freshBob.post('/api/records', { date: '2026-12-06', method: 'X', diamonds: 1 }), 403);
      assert.equal(blocked.error.code, 'PASSWORD_CHANGE_REQUIRED');
      assert.equal((await freshBob.get('/api/records')).status, 403);
      const changed = ok(await freshBob.post('/api/account/password', { current_password: reset.temporary_password, new_password: 'FreshBob456' }));
      assert.equal(changed.user.must_change_password, false);
      ok(await freshBob.post('/api/records', { date: '2026-12-06', method: '复出跑法', diamonds: 12 }), 201);

      const disabled = ok(await admin.patch(`/api/admin/users/${bobId}`, { status: 'disabled' }));
      assert.equal(disabled.user.status, 'disabled');
      assert.equal((await freshBob.get('/api/me')).status, 401);
      const disabledLogin = ok(await new Browser(app.url).post('/api/auth/login', { username: 'bob_02', password: 'FreshBob456' }), 403);
      assert.equal(disabledLogin.error.code, 'ACCOUNT_DISABLED');
      assert.equal(ok(await admin.get('/api/admin/users?status=disabled')).total, 1);

      ok(await admin.patch(`/api/admin/users/${bobId}`, { status: 'active' }));
      const enabled = ok(await freshBob.post('/api/auth/login', { username: 'bob_02', password: 'FreshBob456' }));
      assert.equal(enabled.user.status, 'active');

      const promoted = ok(await admin.patch(`/api/admin/users/${bobId}`, { role: 'admin' }));
      assert.equal(promoted.user.role, 'admin');
      assert.equal(ok(await freshBob.get('/api/admin/overview')).overview.admin_users, 2);
      // Now Bob (admin) cannot be disabled by demoting alone? Demoting is allowed while another admin exists.
      const demoted = ok(await admin.patch(`/api/admin/users/${bobId}`, { role: 'user' }));
      assert.equal(demoted.user.role, 'user');
      assert.equal((await freshBob.get('/api/admin/overview')).status, 403);

      ok(await admin.del(`/api/admin/users/${bobId}`));
      assert.equal((await admin.get(`/api/admin/users/${bobId}`)).status, 404);
      assert.equal(ok(await admin.get('/api/admin/users')).total, 2);
      assert.equal(ok(await freshBob.get('/api/me'), 401).error.code, 'UNAUTHORIZED');

      const audit = ok(await admin.get('/api/admin/overview')).audit.map((x) => x.action);
      for (const action of ['user.unlock', 'user.reset_password', 'user.disable', 'user.enable', 'user.promote', 'user.demote', 'user.delete']) {
        assert.ok(audit.includes(action), `missing audit ${action}: ${audit.join(',')}`);
      }
    });

    await t.test('CSRF origin check and bad JSON handling', async () => {
      const admin = new Browser(app.url);
      ok(await admin.post('/api/auth/login', { username: 'admin', password: 'AdminPass123' }));
      const badOrigin = await admin.raw('PATCH', '/api/me', { nickname: 'x' }, { Origin: 'https://evil.example' });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.data.error.code, 'BAD_ORIGIN');
      const badJson = await fetch(app.url + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
      assert.equal(badJson.status, 400);
      assert.equal((await badJson.json()).error.code, 'INVALID_JSON');
    });
  } finally {
    await app.close();
  }
});
