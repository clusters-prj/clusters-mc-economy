// Web 側が持つ Java 側テーブルの定義(java-schema.js)が、Java のソースとズレていないか。
// また、Web だけを空のDBに対して起動しても、画面が使えるか(プラグイン未起動の状態)。
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { emptyDatabase, createPool, serverEnv, javaDdl, GOV } = require('./helpers');
const { JAVA_TABLES } = require('../java-schema');

const WEB = path.join(__dirname, '..');
const PORT = 3296;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https' };
const norm = (s) => s.replace(/\s+/g, ' ').trim();

describe('java-schema.js', () => {
    it('Java 側(DatabaseManager#createTables)と同じ定義', () => {
        assert.deepEqual(JAVA_TABLES.map(norm), javaDdl().map(norm),
            'Java 側の定義が変わっています。Web/web/java-schema.js も同じに直してください');
    });
});

describe('プラグイン未起動(空のDB)でも Web だけで使える', () => {
    let proc, pool;
    before(async () => {
        await emptyDatabase();
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv({ PORT: String(PORT), APP_BASE_URL: BASE }) });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
        pool = createPool();
    });
    after(async () => {
        await new Promise((r) => { proc.once('exit', r); proc.kill(); });
        await pool.end();
    });

    it('Minecraft 側のテーブルと政府の口座が作られる', async () => {
        const rows = await pool.query("SHOW TABLES");
        const names = rows.map((r) => Object.values(r)[0]);
        for (const t of ['mce_balances', 'mce_shops', 'mce_transactions', 'mce_government_ledger', 'mce_arena_events', 'mce_active_skins', 'web_users']) {
            assert.ok(names.includes(t), `${t} がある`);
        }
        const gov = await pool.query('SELECT player_name, balance FROM mce_balances WHERE uuid = ?', [GOV]);
        assert.equal(gov.length, 1);
        assert.equal(gov[0].player_name, 'GOVERNMENT');
    });

    it('ログインして /api/user/me が 200 で返る(以前は mce_balances が無くて 500 だった)', async () => {
        await pool.query("INSERT INTO web_users (email, password_hash) VALUES ('a@example.com', ?)", [await bcrypt.hash('pw123456', 10)]);
        const l = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify({ email: 'a@example.com', password: 'pw123456' }) });
        assert.equal(l.status, 200);
        await new Promise((r) => setTimeout(r, 300));
        const cookie = l.headers.getSetCookie()[0].split(';')[0];
        const me = await fetch(`${BASE}/api/user/me`, { headers: { ...H, Cookie: cookie } });
        assert.equal(me.status, 200);
        assert.equal((await me.json()).email, 'a@example.com');
    });

    it('2回目の起動でも壊れない(IF NOT EXISTS)', async () => {
        await new Promise((r) => { proc.once('exit', r); proc.kill(); });
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv({ PORT: String(PORT), APP_BASE_URL: BASE }) });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('2回目の起動に失敗:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } if (/起動エラー/.test(log)) { clearTimeout(timer); reject(new Error(log)); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
    });
});
