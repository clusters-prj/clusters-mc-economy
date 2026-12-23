// 画面テスト(Playwright)。API は仮データに差し替えて、ビルド済みの glass-dist/ を実ブラウザ(スマホ幅・PC幅)で開く。
//   npm run build && npm run test:ui [スイート名の一部]
// ここで確かめるのは「画面が壊れずに出るか・操作が正しいAPIを呼ぶか」。実APIとの突き合わせは test/real-flow.js。
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./browser.cjs');

const DIST = path.join(__dirname, '..', '..', 'glass-dist');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const filter = process.argv[2] || '';

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error('glass-dist/ がありません。先に `npm run build` してください。');
    process.exit(2);
}

// /glass/assets/... は静的ファイル、それ以外のパスは SPA の index.html(本番の server.js と同じ)
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = path.join(DIST, 'index.html');
    if (url.pathname.startsWith('/glass/')) {
        const f = path.join(DIST, url.pathname.slice('/glass/'.length));
        if (f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile()) file = f;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});

const now = Date.now();
const me = {
    id: 1, email: 'taro@example.com', is_admin: true,
    accounts: [{ uuid: 'u1', player_name: 'Taro_MC', type: 'Java', balance: 128400 }, { uuid: 'u2', player_name: '.TaroBE', type: 'Bedrock', balance: 2500 }],
    corporate_accounts: [{ uuid: 'c1', player_name: '株式会社サンプル', pay_name: 'corp_sample', type: 'Corporate', balance: 980000 }],
};
const tx = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, type: ['transfer', 'shop', 'build_reward'][i % 3], direction: i % 2 ? 'in' : 'out', counterpart_name: 'Player' + i,
    amount: (i + 1) * 350, tax_amount: 35, item_id: 'DIAMOND', server_id: 'mc1', timestamp: new Date(now - i * 3600e3).toISOString(),
}));
const defaults = {
    '/api/user/me': () => me,
    '/api/site-config': () => ({ currencyName: '円', communityUrl: 'https://example.com', communityName: 'コミュニティ', discordUrl: 'https://discord.example.com/invite/test' }),
    '/api/wallet/history': () => ({ transactions: tx, has_more: true }),
};

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await launch();
    const suites = fs.readdirSync(path.join(__dirname, 'suites')).filter((f) => f.endsWith('.cjs') && f.includes(filter)).sort();
    const outDir = process.env.SHOT_DIR; // 画面のスクリーンショットを残したいときだけ指定
    let fails = 0, total = 0;

    for (const file of suites) {
        const suite = require(path.join(__dirname, 'suites', file));
        console.log(`\n== ${file}`);
        for (const [vpName, vp] of [['スマホ', { width: 390, height: 844 }], ...(suite.narrow ? [['極小', { width: 320, height: 640 }]] : []), ['PC', { width: 1280, height: 900 }]]) {
            const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
            for (const t of suite.tests) {
                total++;
                const pg = await ctx.newPage();
                const errs = [], calls = [];
                pg.on('pageerror', (e) => errs.push(e.message));
                pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errs.push(m.text()); });
                await pg.route('**/api/**', async (route) => {
                    const u = new URL(route.request().url());
                    calls.push(`${route.request().method()} ${u.pathname}${u.search}`);
                    // 「METHOD /path」の指定を、パスだけの指定より優先する(同じパスの GET と POST を分けて答えるため)
                    const h = t.api?.[`${route.request().method()} ${u.pathname}`] ?? t.api?.[u.pathname] ?? suite.api?.[u.pathname] ?? defaults[u.pathname];
                    if (!h) return route.fulfill({ json: {} });
                    const r = typeof h === 'function' ? await h({ url: u, req: route.request() }) : h;
                    if (r && r.__status) return route.fulfill({ status: r.__status, json: r.body || {} });
                    return route.fulfill({ json: r });
                });
                try {
                    await pg.goto(base + t.path, { waitUntil: 'networkidle' });
                    await pg.waitForTimeout(t.wait || 700);
                    if (t.run) await t.run(pg, { calls, base });
                    // 遅い環境では描画が間に合わないので、期待する文字が出るまで待つ(出なければ、下の判定で失敗になる)
                    if (t.expect) await pg.waitForFunction((xs) => xs.every((x) => document.body.innerText.includes(x)), t.expect, { timeout: 10000 }).catch(() => {});
                    const text = await pg.evaluate(() => document.body.innerText);
                    const missing = (t.expect || []).filter((x) => !text.includes(x));
                    const unexpected = (t.absent || []).filter((x) => text.includes(x));
                    // 画面の右にはみ出している要素(横スクロールする部品の中は除く)。#root が overflow-x:clip で隠すので、scrollWidth では分からない
                    const stuck = await pg.evaluate(() => {
                        const W = innerWidth, bad = [];
                        for (const el of document.querySelectorAll('#root *')) {
                            if (el.closest('canvas,[aria-hidden="true"]')) continue;
                            const r = el.getBoundingClientRect();
                            if (!r.width || !r.height || r.right <= W + 1) continue;
                            let scroll = false;
                            for (let p = el.parentElement; p && p.id !== 'root'; p = p.parentElement) {
                                const o = getComputedStyle(p).overflowX;
                                if (o === 'auto' || o === 'scroll') { scroll = true; break; }
                            }
                            if (!scroll) bad.push(`${el.tagName.toLowerCase()}「${(el.innerText || el.className || '').toString().slice(0, 14).replace(/\s+/g, ' ')}」右端${Math.round(r.right)}`);
                        }
                        return bad.slice(0, 3);
                    });
                    const overflow = stuck.length ? stuck.join(' / ') : (await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1));
                    const ok = !missing.length && !unexpected.length && !errs.length && !overflow && (!t.after || (await t.after(pg, { calls })));
                    if (!ok) fails++;
                    console.log(`${ok ? 'PASS' : 'FAIL'} [${vpName}] ${t.name || t.path}${missing.length ? '  足りない: ' + missing.join('/') : ''}${unexpected.length ? '  あってはならない: ' + unexpected.join('/') : ''}${overflow ? '  横はみ出し' + (typeof overflow === 'string' ? ': ' + overflow : '') : ''}${errs.length ? '  エラー: ' + errs.slice(0, 2).join(' | ') : ''}`);
                    if (t.shot && outDir) await pg.screenshot({ path: path.join(outDir, `${t.shot}-${vpName === 'PC' ? 'd' : 'm'}.png`) });
                } catch (e) {
                    fails++;
                    console.log(`FAIL [${vpName}] ${t.name || t.path}  例外: ${e.message.split('\n')[0]}`);
                }
                await pg.close();
            }
            await ctx.close();
        }
    }
    await browser.close();
    server.close();
    console.log(fails ? `\n${fails} 件失敗 / ${total}` : `\n全て成功 (${total})`);
    process.exit(fails ? 1 : 0);
})();
