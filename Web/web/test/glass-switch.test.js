// 実際の server.js を起動して、Liquid Glass 版の切り替え(web.glass_ui)とルーティングを確かめる。
// ブラウザは使わない。ガラス版のビルド結果(glass-dist/)が無ければ、中身が空のスタブを一時的に置く。
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { resetDatabase, createPool, serverEnv } = require('./helpers');

const WEB = path.join(__dirname, '..');
const GLASS_DIR = path.join(WEB, 'glass-dist');
const PORT = 3299;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https' }; // 本番はプロキシ(HTTPS)の背後。Cookie の secure のため

// server.js の GLASS_PAGES と同じ(増やしたら両方に足す)
const PAGES = ['/main', '/login', '/reset-password', '/history', '/settings', '/marketplace', '/marketplace-item', '/marketplace-sell', '/my-collection',
    '/marketplace-certificate', '/marketplace-verify', '/pet-shop', '/arena', '/shops', '/admin', '/admin/government', '/admin/shops', '/admin/settings', '/arena-admin', '/build-admin', '/tool-admin'];

describe('Liquid Glass 版の切り替え(実サーバー)', () => {
    let proc, pool, stubbed = false, admin, user;

    const get = async (p, cookie) => {
        const r = await fetch(BASE + p, { redirect: 'manual', headers: { ...H, ...(cookie ? { Cookie: cookie } : {}) } });
        return { s: r.status, loc: r.headers.get('location'), setCookie: r.headers.getSetCookie(), text: await r.text() };
    };
    // ガラス版の index.html が参照している JS のパス。実ビルドでもスタブでも動くように、HTMLから取り出す
    // (オンの間は /glass/ 自体が / に転送されるので、オフの間に取っておく)
    let asset = '';
    const isGlass = (r) => r.s === 200 && r.text.includes('id="root"') && r.text.includes('/glass/assets/');
    const isIndexRedirect = (r) => r.s === 200 && r.text.includes("window.location.replace('/login')");
    const login = async (email) => {
        const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify({ email, password: 'pw12345' }) });
        assert.equal(r.status, 200, `${email} でログインできる`);
        await new Promise((res) => setTimeout(res, 300)); // セッションファイルの書き込み待ち
        return r.headers.getSetCookie()[0].split(';')[0];
    };
    const setGlass = async (value) => (await fetch(BASE + '/api/admin/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: admin }, body: JSON.stringify({ values: { 'web.glass_ui': value } }),
    })).status;

    before(async () => {
        await resetDatabase();
        pool = createPool();
        const hash = await bcrypt.hash('pw12345', 10);
        await pool.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', ?), ('user@example.com', ?)", [hash, hash]);

        if (!fs.existsSync(path.join(GLASS_DIR, 'index.html'))) {
            stubbed = true;
            fs.mkdirSync(path.join(GLASS_DIR, 'assets'), { recursive: true });
            fs.writeFileSync(path.join(GLASS_DIR, 'index.html'), '<!doctype html><div id="root"></div><script type="module" src="/glass/assets/app.js"></script>');
            fs.writeFileSync(path.join(GLASS_DIR, 'assets', 'app.js'), '// stub');
        }
        proc = spawn('node', ['server.js'], { cwd: WEB, env: serverEnv() });
        let log = '';
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
            const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
            proc.stdout.on('data', on);
            proc.stderr.on('data', on);
            proc.on('exit', (c) => reject(new Error(`server.js が終了しました(${c}):\n${log}`)));
        });
        admin = await login('admin@example.com');
        user = await login('user@example.com');
    });

    after(async () => {
        if (proc) proc.kill();
        if (pool) await pool.end();
        if (stubbed) fs.rmSync(GLASS_DIR, { recursive: true, force: true });
        fs.rmSync(path.join(WEB, 'sessions'), { recursive: true, force: true });
    });

    it('/api/user/me の is_admin(管理リンクの出し分け用)', async () => {
        assert.equal(JSON.parse((await get('/api/user/me', admin)).text).is_admin, true);
        assert.equal(JSON.parse((await get('/api/user/me', user)).text).is_admin, false);
    });

    it('オフ(既定): 従来どおり。/glass/ は管理者だけ', async () => {
        assert.ok(isIndexRedirect(await get('/')));
        for (const p of ['/main', '/login', '/history']) assert.ok(!isGlass(await get(p, user)), p);
        assert.equal((await get('/main', user)).text.includes('お金を送る'), true);
        const asUser = await get('/glass/', user);
        assert.deepEqual([asUser.s, asUser.loc], [302, '/main']);
        assert.ok(isGlass(await get('/glass/', admin)), '管理者は確認用に開ける');
        asset = (await get('/glass/', admin)).text.match(/\/glass\/assets\/[^"']+/)[0];
        assert.equal((await get(asset, user)).s, 302, 'ファイルも一般には出さない');
        assert.equal((await get(asset, admin)).s, 200);
    });

    it('設定の変更は管理者だけ', async () => {
        const r = await fetch(BASE + '/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: user }, body: JSON.stringify({ values: { 'web.glass_ui': 'true' } }) });
        assert.equal(r.status, 403);
        const list = JSON.parse((await get('/api/admin/settings', admin)).text);
        const item = list.groups.flatMap((g) => g.items).find((i) => i.key === 'web.glass_ui');
        assert.deepEqual([item.type, item.value], ['bool', 'false']);
    });

    it('オン: / と全ページが、転送せずにガラス版(SPA)を返す', async () => {
        assert.equal(await setGlass('true'), 200);
        assert.ok(isGlass(await get('/', user)));
        assert.equal((await get('/', user)).s, 200);
        for (const p of PAGES) assert.ok(isGlass(await get(p, admin)), `${p} がガラス版を返す`); // 管理者はどのページも開ける
        assert.equal((await get('/main', user)).s, 200, '転送ではなく直接返す');
    });

    it('関門: 未ログインで保護されたページを開くと /login へ。管理画面は管理者だけ(画面の中身を一瞬も見せない)', async () => {
        const redirected = (r, to) => r.s === 302 && r.loc === to;
        for (const p of ['/', '/main', '/history', '/settings', '/pet-shop', '/arena', '/shops', '/admin', '/admin/settings', '/tool-admin']) {
            assert.ok(redirected(await get(p), '/login'), `未ログインの ${p} は /login へ`);
        }
        for (const p of ['/login', '/reset-password', '/marketplace', '/marketplace-item', '/marketplace-verify']) {
            assert.ok(isGlass(await get(p)), `${p} はログイン前でも開ける`);
        }
        for (const p of ['/admin', '/admin/government', '/admin/shops', '/admin/settings', '/arena-admin', '/build-admin', '/tool-admin']) {
            assert.ok(redirected(await get(p, user), '/main'), `一般ユーザーの ${p} は /main へ`);
            assert.ok(isGlass(await get(p, admin)), `管理者の ${p} は開ける`);
        }
        assert.ok(isGlass(await get('/main', user)), 'ログイン済みは開ける');
        // 従来表示でも同じ(?classic=1 や Cookie があっても、関門は通る)
        assert.ok(redirected(await get('/main?classic=1'), '/login'));
        assert.ok(redirected(await get('/admin?classic=1', user), '/main'));
    });

    it('オン: 設計図プレビューと API 仕様書は従来ページのまま', async () => {
        assert.ok((await get('/marketplace-preview')).text.includes('three'));
        assert.ok((await get('/api-docs')).text.includes('swagger'));
    });

    it('オン: ?classic=1 で従来表示になり、Cookie で保たれる。?classic=0 で解除', async () => {
        const first = await get('/main?classic=1', user);
        assert.ok(first.text.includes('お金を送る'));
        const cookie = first.setCookie.find((c) => c.startsWith('mce_classic=1'));
        assert.ok(cookie, 'Cookie が付く');
        assert.match(cookie, /HttpOnly/i);
        const jar = `${user}; mce_classic=1`;
        for (const p of ['/', '/history', '/marketplace']) assert.ok(!isGlass(await get(p, jar)), `${p} は従来表示のまま`);
        const back = await get('/history?classic=0', jar);
        assert.ok(isGlass(back), '?classic=0 ならガラス版に戻る');
        assert.ok(back.setCookie.some((c) => /^mce_classic=;/.test(c) || /mce_classic=.*Expires=Thu, 01 Jan 1970/i.test(c)), 'Cookie を消す');
    });

    it('オン: /glass/ の画面そのものは / に寄せる。JS/CSS は一般にも出す', async () => {
        for (const p of ['/glass/', '/glass/index.html']) assert.deepEqual([(await get(p, user)).s, (await get(p, user)).loc], [302, '/']);
        assert.equal((await get(asset, user)).s, 200);
    });

    it('オン・ビルド結果なし: 従来表示のまま(サイトを壊さない)。戻せば再起動なしで復活', async () => {
        fs.renameSync(GLASS_DIR, GLASS_DIR + '.off');
        try {
            assert.ok(isIndexRedirect(await get('/')));
            assert.ok((await get('/main', user)).text.includes('お金を送る'));
        } finally {
            fs.renameSync(GLASS_DIR + '.off', GLASS_DIR);
        }
        assert.ok(isGlass(await get('/', user)));
    });

    it('オフに戻す', async () => {
        assert.equal(await setGlass('false'), 200);
        assert.ok(isIndexRedirect(await get('/')));
        assert.ok(!isGlass(await get('/main', user)));
        assert.equal((await get('/glass/', user)).s, 302);
        const row = await pool.query("SELECT setting_value, updated_by FROM mce_settings WHERE setting_key = 'web.glass_ui'");
        assert.deepEqual([row[0].setting_value, row[0].updated_by], ['false', 'admin@example.com']);
    });

    it('フッターのリンク(コミュニティ・Discord)は、管理画面の設定があるときだけ。ページに特定のURLを埋め込まない', async () => {
        const site = async () => JSON.parse((await get('/api/site-config')).text);
        const put = async (values) => (await fetch(BASE + '/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: admin }, body: JSON.stringify({ values }),
        })).status;
        assert.deepEqual([(await site()).discordUrl, (await site()).communityUrl], ['', ''], '既定は空(リンクを出さない)');
        assert.equal(await put({ 'web.discord_url': 'javascript:alert(1)' }), 400, 'http(s) 以外のURLは受け付けない');
        assert.equal(await put({ 'web.discord_url': 'https://discord.example.com/invite/abc' }), 200);
        assert.equal((await site()).discordUrl, 'https://discord.example.com/invite/abc');
        assert.equal(await put({ 'web.discord_url': '' }), 200);
        assert.equal((await site()).discordUrl, '');
        // 従来ページに、特定のDiscord招待URLは埋め込まれていない(設定から入る)
        for (const p of ['/main?classic=1', '/login?classic=1', '/marketplace?classic=1']) assert.ok(!(await get(p, user)).text.includes('discord.gg'), p);
    });

    it('外部API(/api/v1)は認証が要り、管理シークレットが無ければ管理エンドポイントは無効', async () => {
        assert.equal((await get('/api/v1/wallet/me')).s, 401);
        assert.equal((await get('/api/v1/internal/keys')).s, 403);
    });

    it('/api/site-config の glassAvailable: オンでビルドがあれば true(従来表示から戻るボタンの出し分け)', async () => {
        const cfg = async () => (await (await fetch(BASE + '/api/site-config', { headers: H })).json()).glassAvailable;
        assert.equal(await setGlass('true'), 200);
        assert.equal(await cfg(), true);
        // 従来表示の Cookie があっても、使えるかどうかは変わらない(だから戻るボタンを出せる)
        const r = await fetch(BASE + '/api/site-config', { headers: { ...H, Cookie: 'mce_classic=1' } });
        assert.equal((await r.json()).glassAvailable, true);
        assert.equal(await setGlass('false'), 200);
        assert.equal(await cfg(), false);
    });

    it('連携コマンド(account_link.link_command): 既定は /mce link。設定で変えると /api/site-config に反映される', async () => {
        const site = async () => (await (await fetch(BASE + '/api/site-config', { headers: H })).json()).linkCommand;
        assert.equal(await site(), '/mce link');
        const put = (v) => fetch(BASE + '/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: admin }, body: JSON.stringify({ values: { 'account_link.link_command': v } }) });
        assert.equal((await put('/money link')).status, 200);
        assert.equal(await site(), '/money link');
        assert.equal((await put('x'.repeat(61))).status, 400, '長すぎる値は弾く');
        assert.equal((await put('/mce link')).status, 200);
        assert.equal(await site(), '/mce link');
    });

    it('サイト名とアイコン(web.brand_mark / web.brand_text / web.favicon_url): 既定は MCペイ。設定で、従来ページ・ガラス版・/api/site-config が変わる', async () => {
        const put = async (values) => (await fetch(BASE + '/api/admin/settings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: admin }, body: JSON.stringify({ values }),
        })).status;
        const site = async () => JSON.parse((await get('/api/site-config')).text);

        const def = await get('/login?classic=1');
        assert.ok(def.text.includes('<title>MCペイ | ログイン</title>'), '既定は MCペイ');
        assert.ok(def.text.includes('<span class="mce-logo__mark">MC</span> ペイ'));
        assert.ok(!def.text.includes('rel="icon"'), 'アイコン未設定なら link を出さない');
        assert.deepEqual([(await site()).brandMark, (await site()).brandText, (await site()).faviconUrl], ['MC', 'ペイ', '']);

        assert.equal(await put({ 'web.brand_mark': 'ふじゅ〜', 'web.brand_text': 'ペイ', 'web.favicon_url': 'https://example.com/icon.png' }), 200);
        const login = await get('/login?classic=1');
        assert.ok(login.text.includes('<title>ふじゅ〜ペイ | ログイン</title>'));
        assert.ok(login.text.includes('<span class="mce-logo__mark">ふじゅ〜</span> ペイ'));
        assert.ok(login.text.includes('<link rel="icon" href="https://example.com/icon.png">'));
        assert.ok(!login.text.includes('MCペイ'));
        assert.ok((await get('/history?classic=1', user)).text.includes('<title>ふじゅ〜ペイ | 取引履歴</title>'));
        assert.deepEqual([(await site()).brandMark, (await site()).faviconUrl], ['ふじゅ〜', 'https://example.com/icon.png']);

        // ガラス版にも、最初の表示用の値とアイコンを渡す
        assert.equal(await setGlass('true'), 200);
        const glass = await get('/main', user);
        assert.ok(isGlass(glass));
        assert.ok(glass.text.includes('window.__MCE_BRAND__={"brandMark":"ふじゅ〜","brandText":"ペイ"}'));
        assert.ok(glass.text.includes('rel="icon"'));
        assert.equal(await setGlass('false'), 200);

        // HTML に入れても壊れない(タグや $ を、そのまま文字として出す)
        assert.equal(await put({ 'web.brand_mark': '<b>$&</b>', 'web.favicon_url': '' }), 200);
        const esc = await get('/login?classic=1');
        assert.ok(esc.text.includes('<span class="mce-logo__mark">&lt;b&gt;$&amp;&lt;/b&gt;</span> ペイ'));
        assert.ok(!esc.text.includes('<b>$&</b>'));
        assert.equal(await put({ 'web.favicon_url': 'javascript:alert(1)' }), 400, 'アイコンは http(s) のURLだけ');

        assert.equal(await put({ 'web.brand_mark': 'MC', 'web.brand_text': 'ペイ' }), 200);
        assert.ok((await get('/login?classic=1')).text.includes('<title>MCペイ | ログイン</title>'));
    });
});
