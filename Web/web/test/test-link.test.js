// テスト連携(開発用): Minecraft サーバーなしで、アカウント連携の流れを試す。
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { resetDatabase, createPool, serverEnv } = require('./helpers');

const WEB = path.join(__dirname, '..');
const PORT = 3295;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json' };

describe('テスト連携', () => {
    let proc, pool;
    const start = async (extra) => {
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv({ PORT: String(PORT), APP_BASE_URL: BASE, ...extra }) });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
    };
    const stop = () => new Promise((r) => { if (!proc) return r(); proc.once('exit', r); proc.kill(); proc = null; });
    const login = async (email) => {
        const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: 'pw12345' }) });
        assert.equal(r.status, 200);
        await new Promise((res) => setTimeout(res, 300));
        return r.headers.getSetCookie()[0].split(';')[0];
    };
    const call = (cookie, p, body) => fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...H, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined })
        .then(async (r) => ({ s: r.status, j: await r.json() }));

    before(async () => {
        await resetDatabase();
        pool = createPool();
        const hash = await bcrypt.hash('pw12345', 10);
        await pool.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', ?), ('user@example.com', ?)", [hash, hash]);
        await start({ ENABLE_TEST_LINK: 'true' });
    });
    after(async () => { await stop(); await pool.end(); });

    it('管理者だけに test_link が見え、ふつうのユーザーは使えない', async () => {
        const admin = await login('admin@example.com'), user = await login('user@example.com');
        assert.equal((await call(admin, '/api/user/me')).j.test_link, true);
        assert.equal((await call(user, '/api/user/me')).j.test_link, false);
        assert.equal((await call(user, '/api/admin/test-link', { type: 'java' })).s, 403);
    });

    it('Java版: コードを発行 → 本物の連携APIで連携でき、残高が見える', async () => {
        const admin = await login('admin@example.com');
        const t = await call(admin, '/api/admin/test-link', { type: 'java' });
        assert.equal(t.s, 200);
        assert.match(t.j.code, /^\d{6}$/);
        assert.equal(t.j.type, 'Java');
        assert.equal(t.j.balance, '10000');
        const l = await call(admin, '/api/auth/link', { code: t.j.code });
        assert.equal(l.j.success, true, JSON.stringify(l.j));
        const me = (await call(admin, '/api/user/me')).j;
        assert.equal(me.accounts.length, 1);
        assert.equal(me.accounts[0].player_name, t.j.player_name);
        assert.equal(me.accounts[0].type, 'Java');
        assert.equal(String(me.accounts[0].balance), '10000');
        // 同じコードは1回きり
        const again = await call(admin, '/api/auth/link', { code: t.j.code });
        assert.ok(!again.j.success && again.j.error, '使用済みのコードは、エラーになる');
    });

    it('統合版: Bedrockとして連携される(Java版と別枠で1つ)', async () => {
        const admin = await login('admin@example.com');
        const t = await call(admin, '/api/admin/test-link', { type: 'bedrock', balance: 500 });
        assert.equal(t.j.type, 'Bedrock');
        assert.ok(t.j.player_name.startsWith('.'));
        assert.equal(t.j.balance, '500');
        assert.equal((await call(admin, '/api/auth/link', { code: t.j.code })).j.success, true);
        const me = (await call(admin, '/api/user/me')).j;
        assert.deepEqual(me.accounts.map((a) => a.type).sort(), ['Bedrock', 'Java']);
    });

    it('初期残高が範囲外・不正なら 400', async () => {
        const admin = await login('admin@example.com');
        for (const balance of [-1, 1000001, 'abc', 1.5]) assert.equal((await call(admin, '/api/admin/test-link', { type: 'java', balance })).s, 400, String(balance));
    });

    it('ENABLE_TEST_LINK が無効なら、管理者でも使えず、画面にも出ない', async () => {
        await stop();
        await start({ ENABLE_TEST_LINK: 'false' });
        const admin = await login('admin@example.com');
        assert.equal((await call(admin, '/api/user/me')).j.test_link, false);
        assert.equal((await call(admin, '/api/admin/test-link', { type: 'java' })).s, 404);
    });
});
