// 実際の server.js で、残高の整合性(同時実行)・データの公開範囲・認証まわりを確かめる。
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { resetDatabase, createPool, serverEnv, GOV } = require('./helpers');

const PORT = 3296, BASE = `http://127.0.0.1:${PORT}`;
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', DEAD = '55555555-5555-5555-5555-555555555555';
const KEY = 'mcp_test';

describe('残高の整合性・公開範囲・認証(実サーバー)', () => {
    let proc, pool, admin, user, exited;
    const call = async (method, p, { cookie, body, headers } = {}) => {
        const res = await fetch(BASE + p, { method, redirect: 'manual',
            headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
            body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { json = null; }
        return { status: res.status, json, text, headers: res.headers };
    };
    // 試行回数の制限に当たらないよう、接続元を変える(手前にプロキシが1段ある前提の設定)
    let ip = 0;
    const login = async (email, password, cookie) => {
        const r = await call('POST', '/api/auth/login', { cookie, body: { email, password }, headers: { 'X-Forwarded-For': `10.9.0.${++ip}` } });
        return { status: r.status, cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
    };
    const balance = async (u) => Number((await pool.query('SELECT balance FROM mce_balances WHERE uuid = ?', [u]))[0].balance);
    const count = (rs, status) => rs.filter((r) => r.status === status).length;

    before(async () => {
        await resetDatabase();
        pool = createPool();
        const hash = await bcrypt.hash('password-1', 4);
        await pool.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', ?), ('user@example.com', ?)", [hash, hash]);
        await pool.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES (?, 'GOVERNMENT', 0), (?, 'Taro', 0), (?, 'Hanako', 0), (?, 'DeadCorp', 0)", [GOV, U1, U2, DEAD]);
        await pool.query('INSERT INTO account_links (web_user_id, minecraft_uuid) VALUES (1, ?), (2, ?)', [U1, U2]);
        await pool.query("INSERT INTO corporate_accounts (minecraft_uuid, owner_web_user_id, name, deleted_at) VALUES (?, 1, 'DeadCorp', NOW())", [DEAD]);
        proc = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: serverEnv({ PORT: String(PORT), APP_BASE_URL: BASE }) });
        exited = new Promise((r) => proc.on('exit', (code) => r(code)));
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
        await pool.query('INSERT INTO mce_api_keys (minecraft_uuid, key_name, key_hash, key_hint) VALUES (?, ?, ?, ?)',
            [U2, 'test', crypto.createHash('sha256').update(KEY).digest('hex'), 'test']);
        admin = (await login('admin@example.com', 'password-1')).cookie;
        user = (await login('user@example.com', 'password-1')).cookie;
    });
    after(async () => { proc.kill('SIGTERM'); await exited; await pool.end(); });
    beforeEach(async () => {
        await pool.query('UPDATE mce_balances SET balance = 0');
        await pool.query('UPDATE mce_balances SET balance = 100 WHERE uuid IN (?, ?)', [U1, U2]);
    });

    describe('同時に実行しても、お金が増えたり残高がマイナスになったりしない', () => {
        it('Webの送金', async () => {
            const rs = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/api/wallet/send', { cookie: user, body: { to_player: 'Taro', amount: 100 } })));
            assert.equal(count(rs, 200), 1);
            assert.deepEqual([await balance(U2), await balance(U1)], [0, 200]);
        });
        it('APIキーでの送金。削除済みの法人口座には送れない', async () => {
            const send = (to) => call('POST', '/api/v1/wallet/send', { headers: { Authorization: `Bearer ${KEY}` }, body: { to_player: to, amount: 100 } });
            assert.equal((await send('DeadCorp')).status, 400);
            const rs = await Promise.all(Array.from({ length: 10 }, () => send('Taro')));
            assert.equal(count(rs, 200), 1);
            assert.deepEqual([await balance(U2), await balance(U1)], [0, 200]);
        });
        it('互いに送り合ってもデッドロックせず、合計が変わらない', async () => {
            const rs = await Promise.all(Array.from({ length: 20 }, (_, i) =>
                call('POST', '/api/wallet/send', { cookie: i % 2 ? user : admin, body: { to_player: i % 2 ? 'Taro' : 'Hanako', amount: 1 } })));
            assert.equal(count(rs, 200), 20);
            assert.equal((await balance(U1)) + (await balance(U2)), 200);
        });
        it('マーケットプレイスの購入', async () => {
            const r = await pool.query(`INSERT INTO marketplace_listings (seller_web_user_id, seller_uuid, item_type, title, price, edition_type, file_path, file_original_name, file_size, file_mime)
                VALUES (1, ?, 'media', 't', 100, 'unlimited', 'x', 'x', 1, 'image/png')`, [U1]);
            const rs = await Promise.all(Array.from({ length: 8 }, () => call('POST', `/api/marketplace/listings/${r.insertId}/purchase`, { cookie: user, body: {} })));
            assert.equal(count(rs, 200), 1);
            assert.deepEqual([await balance(U2), await balance(U1), await balance(GOV)], [0, 190, 10]);
        });
        it('アリーナ: ベットは残高まで。同時にキャンセルしても払い戻しは1回', async () => {
            const ev = await call('POST', '/api/admin/arena/events', { cookie: admin, body: { name: 'a', world: 'w', x: 0, y: 0, z: 0, radius: 5, participants: [U1, U2] } });
            const id = ev.json.event_id;
            const bets = await Promise.all(Array.from({ length: 8 }, () => call('POST', `/api/arena/events/${id}/bet`, { cookie: user, body: { predicted_uuid: U1, amount: 100 } })));
            assert.equal(count(bets, 200), 1);
            assert.equal(await balance(U2), 0);
            const cancels = await Promise.all(Array.from({ length: 6 }, () => call('POST', `/api/admin/arena/events/${id}/cancel`, { cookie: admin })));
            assert.equal(count(cancels, 200), 1);
            assert.equal(await balance(U2), 100);
        });
        it('記録できない大きさの金額は、理由を伝えて断る', async () => {
            const r = await call('POST', '/api/wallet/send', { cookie: user, body: { to_player: 'Taro', amount: '2147483648' } });
            assert.equal(r.status, 400);
            assert.match(r.json.error, /2147483647/);
        });
    });

    describe('残高・取引の公開範囲', () => {
        const all = ['/api/economy/ranking', '/api/transactions'];
        const own = (u) => [`/api/economy/balance/${u}`, `/api/transactions/player/${u}`, `/api/analytics/shop/${u}`];
        it('既定: 未ログインは401、他人の分は403、自分の分は本人、全部は管理者', async () => {
            for (const p of [...all, ...own(U2)]) assert.equal((await call('GET', p)).status, 401, p);
            for (const p of [...all, ...own(U1)]) assert.equal((await call('GET', p, { cookie: user })).status, 403, p);
            for (const p of own(U2)) assert.equal((await call('GET', p, { cookie: user })).status, 200, p);
            for (const p of [...all, ...own(U2)]) assert.equal((await call('GET', p, { cookie: admin })).status, 200, p);
        });
        it('設定をオンにすると、誰でも見られる', async () => {
            const put = (v) => call('PUT', '/api/admin/settings', { cookie: admin, body: { values: { 'web.public_economy_api': v } } });
            assert.equal((await put('true')).status, 200);
            for (const p of [...all, ...own(U2)]) assert.equal((await call('GET', p)).status, 200, p);
            assert.equal((await put('false')).status, 200);
            assert.equal((await call('GET', all[0])).status, 401);
        });
    });

    describe('認証と、不正なリクエスト', () => {
        it('ログインのたびにセッションIDが変わる', async () => {
            const again = await login('user@example.com', 'password-1', user);
            assert.equal(again.status, 200);
            assert.notEqual(again.cookie, user);
            user = again.cookie;
        });
        it('パスワードを再設定すると、その人のログイン済みの端末だけがログアウトする', async () => {
            await pool.query("INSERT INTO password_resets (email, token, expires_at) VALUES ('user@example.com', 'tok', DATE_ADD(NOW(), INTERVAL 5 MINUTE))");
            const other = (await login('user@example.com', 'password-1')).cookie;
            assert.equal((await call('POST', '/api/auth/reset-password', { body: { token: 'tok', password: 'password-2' } })).status, 200);
            for (const c of [user, other]) assert.equal((await call('GET', '/api/user/me', { cookie: c })).status, 401);
            assert.equal((await call('GET', '/api/user/me', { cookie: admin })).status, 200);
            user = (await login('user@example.com', 'password-2')).cookie;
            assert.equal((await call('GET', '/api/user/me', { cookie: user })).status, 200);
        });
        it('短いパスワードでは登録できない', async () => {
            const r = await call('POST', '/api/auth/register', { body: { email: 'n@example.com', password: 'short' } });
            assert.equal(r.status, 400);
            assert.match(r.json.error, /8文字以上/);
        });
        it('本文なし・壊れたJSON・想定外の型でも、500や内部情報を返さない', async () => {
            const rs = [
                await call('POST', '/api/wallet/send', { cookie: user }),
                await call('POST', '/api/wallet/send', { cookie: user, body: '{"broken' }),
                await call('POST', '/api/auth/login', { body: { email: { a: 1 }, password: ['x'] }, headers: { 'X-Forwarded-For': '10.9.1.1' } }),
                await call('POST', '/api/auth/link', { cookie: user, body: { code: ['1', '2', '3', '4', '5', '6'] } }),
            ];
            for (const r of rs) { assert.equal(r.status, 400, r.text); assert.doesNotMatch(r.text, /node_modules|SELECT|at .*\.js/); }
        });
        it('他サイトへの埋め込みを禁止するヘッダーが付く', async () => {
            assert.match((await call('GET', '/login')).headers.get('content-security-policy'), /frame-ancestors 'self'/);
        });
    });

    it('SIGTERM で正常終了する', async () => {
        proc.kill('SIGTERM');
        assert.equal(await exited, 0);
    });
});
