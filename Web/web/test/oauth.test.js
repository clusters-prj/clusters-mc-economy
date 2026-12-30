// Google / Discord ログイン(oauth.js)。偽の認証サーバーを立て、実際の server.js を起動して一通り確かめる。
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const { resetDatabase, createPool, serverEnv } = require('./helpers');

const WEB = path.join(__dirname, '..');
const PORT = 3298, FAKE = 3297;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https' };

describe('Google / Discord ログイン(実サーバー+偽の認証サーバー)', () => {
    let proc, fake, pool;
    // 偽の認証サーバーが「このコードの持ち主」として返す情報
    const people = {};
    const tokenCalls = [];

    const startServer = async (extra = {}) => {
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv({
            PORT: String(PORT), APP_BASE_URL: BASE, ADMIN_EMAILS: 'boss@example.com',
            GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
            DISCORD_CLIENT_ID: 'did', DISCORD_CLIENT_SECRET: 'dsecret',
            GOOGLE_TOKEN_URL: `http://127.0.0.1:${FAKE}/google/token`, GOOGLE_USER_URL: `http://127.0.0.1:${FAKE}/google/user`,
            DISCORD_TOKEN_URL: `http://127.0.0.1:${FAKE}/discord/token`, DISCORD_USER_URL: `http://127.0.0.1:${FAKE}/discord/user`,
            ...extra,
        }) });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on); proc.stderr.on('data', on);
        });
    };
    const stopServer = () => new Promise((r) => { if (!proc) return r(); proc.once('exit', r); proc.kill(); proc = null; });

    before(async () => {
        await resetDatabase();
        pool = createPool();
        fake = http.createServer((req, res) => {
            let body = '';
            req.on('data', (c) => { body += c; });
            req.on('end', () => {
                const [, prov, kind] = req.url.split('/');
                res.setHeader('Content-Type', 'application/json');
                if (kind === 'token') {
                    const p = new URLSearchParams(body);
                    tokenCalls.push(Object.fromEntries(p));
                    if (!people[p.get('code')]) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
                    return res.end(JSON.stringify({ access_token: 'tok-' + p.get('code') }));
                }
                const who = people[String(req.headers.authorization || '').replace('Bearer tok-', '')];
                if (!who) { res.statusCode = 401; return res.end('{}'); }
                res.end(JSON.stringify(prov === 'google'
                    ? { sub: who.id, email: who.email, email_verified: who.verified }
                    : { id: who.id, email: who.email, verified: who.verified }));
            });
        });
        await new Promise((r) => fake.listen(FAKE, '127.0.0.1', r));
        await startServer();
    });
    after(async () => {
        await stopServer();
        await new Promise((r) => fake.close(r));
        await pool.end();
    });

    // start → (各社の画面) → callback まで通す。ログイン後の Cookie と、最終的な移動先を返す
    async function oauthLogin(provider, code, { stateOverride, cookieOverride } = {}) {
        const s = await fetch(`${BASE}/api/auth/oauth/${provider}/start`, { redirect: 'manual', headers: H });
        assert.equal(s.status, 302);
        const auth = new URL(s.headers.get('location'));
        const cookie = cookieOverride ?? s.headers.getSetCookie()[0].split(';')[0];
        await new Promise((r) => setTimeout(r, 300)); // セッションファイルの書き込み待ち
        const cb = await fetch(`${BASE}/api/auth/oauth/${provider}/callback?code=${code}&state=${stateOverride ?? auth.searchParams.get('state')}`,
            { redirect: 'manual', headers: { ...H, Cookie: cookie } });
        const newCookie = (cb.headers.getSetCookie()[0] || '').split(';')[0] || cookie;
        await new Promise((r) => setTimeout(r, 300));
        return { auth, location: cb.headers.get('location'), cookie: newCookie };
    }
    const me = (cookie) => fetch(`${BASE}/api/user/me`, { headers: { ...H, Cookie: cookie } }).then(async (r) => ({ s: r.status, j: await r.json() }));

    it('使える方法の一覧に、設定した2社が出る(メールも設定済み)', async () => {
        const j = await (await fetch(`${BASE}/api/auth/providers`)).json();
        assert.deepEqual(j.providers.map((p) => p.id).sort(), ['discord', 'google']);
        assert.equal(j.mail, true);
        assert.equal(j.baseUrl, BASE); // 画面が、開いているURLとの食い違いを案内するのに使う
    });

    it('start は同意画面へ飛ばし、client_id・redirect_uri・state を付ける', async () => {
        const s = await fetch(`${BASE}/api/auth/oauth/discord/start`, { redirect: 'manual', headers: H });
        const u = new URL(s.headers.get('location'));
        assert.equal(u.origin + u.pathname, 'https://discord.com/oauth2/authorize');
        assert.equal(u.searchParams.get('client_id'), 'did');
        assert.equal(u.searchParams.get('redirect_uri'), `${BASE}/api/auth/oauth/discord/callback`);
        assert.equal(u.searchParams.get('scope'), 'identify email');
        assert.match(u.searchParams.get('state'), /^[0-9a-f]{48}$/);
    });

    it('Google: 初回はアカウントが作られてログインでき、2回目は同じアカウント', async () => {
        people.c1 = { id: 'g-100', email: 'player@example.com', verified: true };
        const r1 = await oauthLogin('google', 'c1');
        assert.equal(r1.location, '/main');
        const m1 = await me(r1.cookie);
        assert.equal(m1.s, 200);
        assert.equal(m1.j.email, 'player@example.com');
        assert.equal(m1.j.is_admin, false);
        const r2 = await oauthLogin('google', 'c1');
        assert.equal((await me(r2.cookie)).j.id, m1.j.id);
        const [{ n }] = await pool.query("SELECT COUNT(*) n FROM web_users WHERE email = 'player@example.com'");
        assert.equal(Number(n), 1);
        // トークン交換には、秘密とリダイレクト先が正しく送られている
        const call = tokenCalls.find((c) => c.code === 'c1');
        assert.equal(call.client_secret, 'gsecret');
        assert.equal(call.redirect_uri, `${BASE}/api/auth/oauth/google/callback`);
        assert.equal(call.grant_type, 'authorization_code');
    });

    it('ADMIN_EMAILS と同じメールなら管理者になる(最初の管理者)', async () => {
        people.boss = { id: 'g-1', email: 'boss@example.com', verified: true };
        const r = await oauthLogin('google', 'boss');
        const m = await me(r.cookie);
        assert.equal(m.j.is_admin, true);
        const adm = await fetch(`${BASE}/api/admin/settings`, { headers: { ...H, Cookie: r.cookie } });
        assert.equal(adm.status, 200);
    });

    it('Discord: 同じメールの既存アカウントに結びつき、discord_id が入る', async () => {
        people.d1 = { id: '555111', email: 'player@example.com', verified: true };
        const r = await oauthLogin('discord', 'd1');
        assert.equal(r.location, '/main');
        const m = await me(r.cookie);
        assert.equal(m.j.email, 'player@example.com');
        assert.equal(m.j.discord_id, '555111');
        const [{ n }] = await pool.query("SELECT COUNT(*) n FROM web_users WHERE email = 'player@example.com'");
        assert.equal(Number(n), 1);
    });

    it('メールが確認済みでない場合は、ログインさせない(他人のメールを名乗れないように)', async () => {
        people.bad = { id: 'g-666', email: 'boss2@example.com', verified: false };
        const r = await oauthLogin('google', 'bad');
        assert.equal(r.location, '/login?oauth_error=unverified');
        assert.equal((await pool.query("SELECT id FROM web_users WHERE email = 'boss2@example.com'")).length, 0);
        assert.equal((await me(r.cookie)).s, 401);
    });

    it('メールを共有しない場合は no_email', async () => {
        people.noem = { id: 'g-777', email: '', verified: true };
        assert.equal((await oauthLogin('google', 'noem')).location, '/login?oauth_error=no_email');
    });

    it('state が違う(なりすまし・使い回し)と拒否する', async () => {
        people.ok = { id: 'g-888', email: 'x@example.com', verified: true };
        assert.equal((await oauthLogin('google', 'ok', { stateOverride: 'deadbeef' })).location, '/login?oauth_error=state');
        // セッションなし(start を踏んでいない)の callback
        const r = await fetch(`${BASE}/api/auth/oauth/google/callback?code=ok&state=abc`, { redirect: 'manual', headers: H });
        assert.equal(r.headers.get('location'), '/login?oauth_error=state');
        assert.equal((await pool.query("SELECT id FROM web_users WHERE email = 'x@example.com'")).length, 0);
    });

    it('同意画面でキャンセル / 認証サーバーが拒否 / 未設定の方法は、それぞれ案内つきで戻る', async () => {
        const s = await fetch(`${BASE}/api/auth/oauth/google/start`, { redirect: 'manual', headers: H });
        const cookie = s.headers.getSetCookie()[0].split(';')[0];
        await new Promise((r) => setTimeout(r, 300));
        const c = await fetch(`${BASE}/api/auth/oauth/google/callback?error=access_denied`, { redirect: 'manual', headers: { ...H, Cookie: cookie } });
        assert.equal(c.headers.get('location'), '/login?oauth_error=denied');
        assert.equal((await oauthLogin('google', 'unknown-code')).location, '/login?oauth_error=provider');
        const n = await fetch(`${BASE}/api/auth/oauth/github/start`, { redirect: 'manual', headers: H });
        assert.equal(n.headers.get('location'), '/login?oauth_error=not_enabled');
    });

    it('メール送信が使えないとき、登録は分かりやすいエラーを返す(内部の詳細は出さない)', async () => {
        await stopServer();
        await startServer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: '1' }); // 繋がらない
        const r = await fetch(`${BASE}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H },
            body: JSON.stringify({ email: 'new@example.com', password: 'pw123456' }) });
        const j = await r.json();
        assert.equal(r.status, 503);
        assert.match(j.error, /メールを送信できませんでした/);
        assert.doesNotMatch(JSON.stringify(j), /ECONNREFUSED|127\.0\.0\.1/);
        assert.equal((await pool.query("SELECT 1 FROM email_verifications WHERE email = 'new@example.com'")).length, 0, '送れなかった仮登録は残さない');
    });

    it('SMTP 未設定なら /api/auth/providers の mail が false', async () => {
        await stopServer();
        await startServer({ SMTP_HOST: '' });
        assert.equal((await (await fetch(`${BASE}/api/auth/providers`)).json()).mail, false);
    });

    it('クライアントIDが未設定なら、その方法は一覧に出ない', async () => {
        await stopServer();
        await startServer({ DISCORD_CLIENT_ID: '' });
        const j = await (await fetch(`${BASE}/api/auth/providers`)).json();
        assert.deepEqual(j.providers.map((p) => p.id), ['google']);
    });

    it('退会: 外部ログインでの本人確認。別のアカウントでは通らず、同じアカウントなら退会でき、再登録は新しいアカウントになる', async () => {
        await stopServer();
        await startServer();
        people.d1 = { id: 'g-del', email: 'leaver@example.com', verified: true };
        people.d2 = { id: 'g-other', email: 'other@example.com', verified: true };
        await oauthLogin('google', 'd2');
        const { cookie } = await oauthLogin('google', 'd1');
        const reauth = async (code) => {
            const s = await fetch(`${BASE}/api/auth/oauth/google/start?reauth=1`, { redirect: 'manual', headers: { ...H, Cookie: cookie } });
            await new Promise((r) => setTimeout(r, 300));
            const state = new URL(s.headers.get('location')).searchParams.get('state');
            const cb = await fetch(`${BASE}/api/auth/oauth/google/callback?code=${code}&state=${state}`, { redirect: 'manual', headers: { ...H, Cookie: cookie } });
            await new Promise((r) => setTimeout(r, 300));
            return cb.headers.get('location');
        };
        const del = () => fetch(`${BASE}/api/auth/delete-account`, { method: 'POST', headers: { ...H, Cookie: cookie } }).then((r) => r.status);
        assert.deepEqual((await me(cookie)).j.login_providers, ['google']);
        assert.equal(await del(), 400, '本人確認なしでは退会できない');
        assert.equal(await reauth('d2'), '/settings?reauth=mismatch');
        assert.equal(await del(), 400);
        assert.equal((await me(cookie)).j.email, 'leaver@example.com', '別のアカウントに切り替わらない');
        assert.equal(await reauth('d1'), '/settings?reauth=ok');
        assert.equal(await del(), 200);
        assert.equal((await me(cookie)).s, 401);
        const again = await oauthLogin('google', 'd1');
        assert.deepEqual((await me(again.cookie)).j.accounts, []);
        assert.equal(Number((await pool.query("SELECT COUNT(*) n FROM web_users WHERE email = 'leaver@example.com'"))[0].n), 1);
    });

    it('create-admin.js: メール確認なしでアカウントを作り、そのパスワードでログインできる', async () => {
        const { spawnSync } = require('node:child_process');
        const run = (...args) => spawnSync('node', ['create-admin.js', ...args], { cwd: WEB, env: serverEnv({ ADMIN_EMAILS: 'boss@example.com' }), encoding: 'utf8' });
        const r = run('root@example.com', 'longenough1');
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /アカウントを作成しました/);
        assert.match(r.stdout, /ADMIN_EMAILS に入っていない/); // 管理者にするための案内が出る
        assert.equal(run('root@example.com', 'short').status, 1);
        const gen = run('boss@example.com'); // パスワード省略 → 生成して表示
        assert.match(gen.stdout, /パスワード: \S{10,}/);
        const pw = gen.stdout.match(/パスワード: (\S+)/)[1];
        const l = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify({ email: 'boss@example.com', password: pw }) });
        assert.equal(l.status, 200);
    });
});
