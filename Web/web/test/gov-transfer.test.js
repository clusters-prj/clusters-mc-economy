// 政府口座への個人からの送金は、国庫の収入として台帳(TRANSFER_IN)に残り、政府画面の収入に数えられる。
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { resetDatabase, createPool, serverEnv, GOV } = require('./helpers');

const WEB = path.join(__dirname, '..');
const PORT = 3294;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json' };
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222';

describe('政府への送金は収入になる(Web)', () => {
    let proc, pool, admin, user;
    const call = (cookie, p, body) => fetch(BASE + p, { method: body ? 'POST' : 'GET', headers: { ...H, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined })
        .then(async (r) => ({ s: r.status, j: await r.json() }));
    const login = async (email) => {
        const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: 'pw12345' }) });
        await new Promise((res) => setTimeout(res, 300));
        return r.headers.getSetCookie()[0].split(';')[0];
    };

    before(async () => {
        await resetDatabase();
        pool = createPool();
        const hash = await bcrypt.hash('pw12345', 10);
        await pool.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', ?), ('user@example.com', ?)", [hash, hash]);
        await pool.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES (?, 'GOVERNMENT', 1000), (?, 'Taro', 5000), (?, 'Hanako', 3000)", [GOV, U1, U2]);
        await pool.query('INSERT INTO account_links (web_user_id, minecraft_uuid) VALUES (1, ?), (2, ?)', [U1, U2]);
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv({ PORT: String(PORT), APP_BASE_URL: BASE }) });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
        admin = await login('admin@example.com');
        user = await login('user@example.com');
    });
    after(async () => { await new Promise((r) => { proc.once('exit', r); proc.kill(); }); await pool.end(); });

    it('政府へ送金すると、残高が動き、台帳に TRANSFER_IN が残る', async () => {
        const r = await call(user, '/api/wallet/send', { to_player: 'GOVERNMENT', amount: 300 });
        assert.equal(r.s, 200, JSON.stringify(r.j));
        const gov = await pool.query('SELECT balance FROM mce_balances WHERE uuid = ?', [GOV]);
        assert.equal(Number(gov[0].balance), 1300);
        const led = await pool.query("SELECT type, amount, description FROM mce_government_ledger");
        assert.equal(led.length, 1);
        assert.equal(led[0].type, 'TRANSFER_IN');
        assert.equal(Number(led[0].amount), 300);
        assert.match(led[0].description, /Hanako/);
    });

    it('政府画面の収入に数えられ、種類は「個人からの送金」', async () => {
        const ov = (await call(admin, '/api/admin/government/overview')).j;
        assert.equal(String(ov.income_30d), '300');
        const s = (await call(admin, '/api/admin/government/ledger/search?type=TRANSFER_IN')).j;
        assert.equal(s.rows.length, 1);
        assert.deepEqual([s.rows[0].label, s.rows[0].direction], ['個人からの送金', 'in']);
        assert.equal(String(s.income), '300');
    });

    it('ふつうの送金(政府以外)は、台帳に残さない', async () => {
        const r = await call(admin, '/api/wallet/send', { to_player: 'Hanako', amount: 100 });
        assert.equal(r.s, 200, JSON.stringify(r.j));
        assert.equal((await pool.query('SELECT 1 FROM mce_government_ledger')).length, 1);
    });

    it('政府へ送って失敗(残高不足)したときは、台帳にも残らない', async () => {
        const r = await call(user, '/api/wallet/send', { to_player: 'GOVERNMENT', amount: 999999 });
        assert.equal(r.s, 400);
        assert.equal((await pool.query('SELECT 1 FROM mce_government_ledger')).length, 1);
    });
});
