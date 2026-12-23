// 実サーバー(server.js)・本物のDB・実ブラウザでの通しテスト。仮データは使わず、実APIの返す形で画面が動くかを確かめる。
//   (Web/web) npm ci  /  (Web/web/frontend) npm ci && npm run build  /  MariaDB を用意  →  npm run test:e2e
// DB は Web/web/test/helpers.js と同じ環境変数(TEST_DB_*)。DB 名は "_test" で終わるものだけ使い、毎回作り直す。
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WEB = path.join(__dirname, '..', '..');
const helpers = require(path.join(WEB, 'test', 'helpers.js'));
const bcrypt = require(require.resolve('bcrypt', { paths: [WEB] }));
const { launch } = require('./browser.cjs');

const PORT = 3299;
const BASE = `http://127.0.0.1:${PORT}`;
const H = { 'X-Forwarded-Proto': 'https' }; // 本番はプロキシ(HTTPS)の背後
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, timeout = 20000) => { for (const end = Date.now() + timeout; Date.now() < end && !(await cond());) await sleep(200); };

// 遅い環境では画面への反映が遅れるので、条件がそろうまで待ってから判定する(そろわなければ失敗)
const okSoon = async (cond, m) => { let r; await until(async () => (r = await cond())); ok(r, typeof m === 'function' ? m() : m); };

(async () => {
    if (!fs.existsSync(path.join(WEB, 'glass-dist', 'index.html'))) {
        console.error('glass-dist/ がありません。先に `npm run build` してください。');
        process.exit(2);
    }
    await helpers.resetDatabase();
    const db = helpers.createPool();
    const GOV = helpers.GOV, U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222';
    const hash = await bcrypt.hash('pw12345', 10);
    await db.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', ?), ('user@example.com', ?)", [hash, hash]);
    await db.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES (?, 'GOVERNMENT', 1000000), (?, 'Taro_MC', 5000), (?, 'Hanako', 3000)", [GOV, U1, U2]);
    await db.query('INSERT INTO account_links (web_user_id, minecraft_uuid) VALUES (1, ?), (2, ?)', [U1, U2]).catch(() => {});

    // server.js を起動(account_links などは起動時に作られる)
    const proc = spawn('node', ['server.js'], { cwd: WEB, env: helpers.serverEnv() });
    process.on('exit', () => proc.kill()); // 途中で失敗しても、サーバーを残さない
    let log = '';
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('server.js が起動しませんでした:\n' + log)), 20000);
        const on = (d) => { log += d; if (/running on port/.test(log)) { clearTimeout(timer); resolve(); } };
        proc.stdout.on('data', on); proc.stderr.on('data', on);
        proc.on('exit', (c) => reject(new Error(`server.js が終了しました(${c}):\n${log}`)));
    });
    await db.query('INSERT IGNORE INTO account_links (web_user_id, minecraft_uuid) VALUES (1, ?), (2, ?)', [U1, U2]);
    // ショップ(ゲーム内で作られるもの)と、ショップ販売の記録。ほかの取引(送金・マーケット購入など)は、このあと画面操作で作られる
    await db.query("INSERT INTO mce_shops (npc_uuid, server_id, owner_uuid, item_material, price, stock) VALUES ('a0000000-0000-0000-0000-000000000001', 'mc1', ?, 'DIAMOND', 100, 5), ('a0000000-0000-0000-0000-000000000002', 'mc2', ?, 'IRON_INGOT', 10, 0), ('a0000000-0000-0000-0000-000000000003', 'mc1', ?, 'EMERALD', 50, 10)", [U1, U1, U2]);
    await db.query("INSERT INTO mce_transactions (timestamp, server_id, buyer_uuid, owner_uuid, item_id, amount, price_total, tax_amount, net_profit) VALUES (NOW(), 'mc1', ?, ?, 'DIAMOND', 2, 200, 20, 180), (NOW(), 'mc1', ?, ?, 'EMERALD', 4, 200, 20, 180)", [U2, U1, U1, U2]);
    await db.query("INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'TAX_IN', 120, 'DIAMOND x1 from Taro_MC'), (NOW(), 'BUILD_REWARD', 900, 'To: Taro_MC - 建築ボーナス')");
    await db.query("INSERT INTO mce_build_rewards (server_id, period_start, period_end, minecraft_uuid, player_name, blocks_placed, blocks_broken, score, points_granted) VALUES ('mc1', DATE_SUB(NOW(), INTERVAL 3 HOUR), NOW(), ?, 'Taro_MC', 300, 20, 280, 280)", [U1]);
    const bal = async (u) => BigInt((await db.query('SELECT balance FROM mce_balances WHERE uuid = ?', [u]))[0].balance);

    const lg = async (email, ip = '10.0.0.1') => { // ログインの回数制限(IPごと)に、テスト自身が当たらないようにする
        const r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...H }, body: JSON.stringify({ email, password: 'pw12345' }) });
        await sleep(400);
        return r.headers.getSetCookie()[0].split(';')[0];
    };
    const adminCookie = await lg('admin@example.com');
    const put = await fetch(BASE + '/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...H, Cookie: adminCookie }, body: JSON.stringify({ values: { 'web.glass_ui': 'true' } }) });
    ok(put.status === 200, 'ガラス版をオン');

    const browser = await launch();
    const errs = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, extraHTTPHeaders: H, acceptDownloads: true });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push(pg.url() + ' pageerror: ' + e.message));
    pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource|favicon/.test(m.text())) errs.push(pg.url() + ' console: ' + m.text()); });
    const pathOf = () => new URL(pg.url()).pathname;
    const text = () => pg.evaluate(() => document.body.innerText);
    const loginUI = async (email) => {
        await pg.goto(BASE + '/login', { waitUntil: 'networkidle' });
        await pg.fill('input[type=email]', email); await pg.fill('input[type=password]', 'pw12345');
        await pg.click('button[type=submit]'); await pg.waitForURL('**/main', { timeout: 8000 }); await pg.waitForTimeout(800);
    };

    try {
        // 1) 未ログイン → ログイン
        await pg.goto(BASE + '/', { waitUntil: 'networkidle' }); await pg.waitForTimeout(800);
        await okSoon(async () => pathOf() === '/login' && (await text()).includes('新規登録'), '未ログインで / を開くと、ガラス版のログイン画面になる');
        await pg.fill('input[type=email]', 'admin@example.com'); await pg.fill('input[type=password]', 'wrong');
        await pg.click('button[type=submit]'); await pg.waitForTimeout(700);
        await okSoon(async () => (await text()).includes('エラー') && pathOf() === '/login', 'パスワード誤りはエラー表示のまま');
        await pg.click('button:has-text("閉じる")');
        await pg.fill('input[type=password]', 'pw12345'); await pg.click('button[type=submit]');
        await pg.waitForURL('**/main', { timeout: 8000 }); await pg.waitForTimeout(900);
        let t = '';
        await okSoon(async () => (t = await text(), t.includes('5,000') && t.includes('Taro_MC') && t.includes('管理')), 'ログイン後のメイン: 実際の残高・アカウント名・管理リンク');

        // 2) 送金(スライドは、キーボードの End で確定)
        const inputs = pg.locator('main input');
        await inputs.nth(0).fill('Hanako'); await inputs.nth(1).fill('100'); await pg.waitForTimeout(300);
        await pg.locator('[role=slider]').first().focus(); await pg.keyboard.press('End');
        // 描画の遅い環境(CI)では確定まで時間がかかるので、決まった秒数ではなく結果を待つ
        await until(async () => (await bal(U1)) === 4900n);
        ok((await bal(U1)) === 4900n && (await bal(U2)) === 3100n, '送金が実行された: Taro 4,900 / Hanako 3,100');
        await until(async () => (await text()).includes('4,900')); await okSoon(async () => (await text()).includes('4,900'), '画面の残高も更新された');

        // 3) 履歴
        await pg.click('nav >> text=履歴'); await pg.waitForURL('**/history'); await pg.waitForTimeout(900);
        await okSoon(async () => (t = await text(), t.includes('Hanako') && t.includes('個人送金') && t.includes('100 円')), '履歴に送金が出る(実APIの形式)');
        await pg.click('text=Hanako >> nth=0'); await pg.waitForTimeout(400); await okSoon(async () => (await text()).includes('取引の詳細'), '履歴の詳細');
        await pg.keyboard.press('Escape');

        // 4) 設定: 法人口座・APIキー
        await pg.goto(BASE + '/settings', { waitUntil: 'networkidle' }); await pg.waitForTimeout(800);
        await pg.fill('input[placeholder^="口座名"]', 'テスト商店'); await pg.click('button:has-text("作成する")'); await pg.waitForTimeout(800);
        await okSoon(async () => (t = await text(), t.includes('テスト商店') && t.includes('作成しました')), '法人口座を作成');
        await pg.click('button:has-text("閉じる")'); await pg.waitForTimeout(600);
        await pg.click('button:has-text("新規発行")'); await pg.waitForTimeout(800);
        const key = await pg.locator('[role=dialog] input').inputValue();
        ok(/^mcp_[0-9a-f]{48}$/.test(key), 'APIキーを発行(mcp_…)');
        await pg.click('[role=dialog] button:has-text("閉じる")'); await pg.waitForTimeout(600);
        await okSoon(async () => (await text()).includes('****' + key.slice(-4)), 'キー一覧に末尾4桁が出る');
        ok((await fetch(BASE + '/api/v1/wallet/me', { headers: { Authorization: 'Bearer ' + key, ...H } })).status === 200, 'そのキーで /api/v1/wallet/me が通る(API統合)');

        // 5) 出品(media/PNG)
        await pg.goto(BASE + '/marketplace-sell', { waitUntil: 'networkidle' }); await pg.waitForTimeout(700);
        const png = path.join(os.tmpdir(), 'mce-e2e-pic.png');
        fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
        await pg.selectOption('main select >> nth=1', 'media'); await pg.fill('input[maxlength="100"]', 'テスト画像');
        await pg.locator('input[type=number]').first().fill('500');
        await pg.setInputFiles('input[name=file]', png); await pg.selectOption('main select >> nth=2', 'unlimited');
        await pg.click('button[type=submit]'); await pg.waitForTimeout(1500);
        await okSoon(async () => (t = await text(), t.includes('出品しました') || t.includes('テスト画像')), () => 'ファイルをアップロードして出品できた' + (t.includes('出品失敗') ? ': ' + t.match(/出品失敗[^\n]*/)[0] : ''));
        await pg.click('[role=dialog] button:has-text("閉じる")').catch(() => {}); await pg.waitForTimeout(500);
        await okSoon(async () => (await text()).includes('自分の出品') && (await text()).includes('テスト画像'), '「自分の出品」に出る');

        // 6) マーケット → 詳細 → 別ユーザーで購入 → 証明書 → ゲストが確認
        await pg.goto(BASE + '/marketplace', { waitUntil: 'networkidle' }); await pg.waitForTimeout(800);
        await okSoon(async () => (await text()).includes('テスト画像') && (await text()).includes('500 円'), 'マーケット一覧に出品が出る');
        await pg.click('text=テスト画像'); await pg.waitForTimeout(900);
        await okSoon(async () => pathOf() === '/marketplace-item' && (await text()).includes('購入元アカウント'), '詳細ページ(アプリ内遷移)');
        await pg.click('button:has-text("ログアウト")'); await pg.waitForURL('**/login'); await pg.waitForTimeout(500);
        await loginUI('user@example.com');
        ok(!/(^|\n)管理(\n|$)/.test((await text()).split('\n').slice(0, 12).join('\n')), '一般ユーザーのヘッダーに「管理」は出ない');
        // ショップ(一般ユーザー=Hanako): 自分の店だけ。他人の店・ショップ以外の取引(送金100円など)は数えない
        await pg.goto(BASE + '/shops', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1000);
        await okSoon(async () => (t = await text(), t.includes('EMERALD') && !t.includes('DIAMOND') && !t.includes('IRON_INGOT')), 'ショップ: 自分の店だけが見える(他人の店は出ない)');
        const mineU = await pg.evaluate(() => fetch('/api/shops/mine?days=30').then((r) => r.json()));
        ok(mineU.shops.length === 1 && mineU.summary.revenue === '200' && mineU.summary.sales === 1, 'ショップ: 売上はショップ販売だけ(送金100円は数えない): ' + mineU.summary.revenue);
        await pg.goto(BASE + '/admin/shops', { waitUntil: 'networkidle' }); await pg.waitForTimeout(800);
        await okSoon(async () => pathOf() === '/main' && !(await text()).includes('ショップ(全体)'), 'ショップ(全体)は一般ユーザーには見せない(サーバーが /main へ転送)');
        ok((await pg.evaluate(() => fetch('/api/admin/shops').then((r) => r.status))) === 403, 'ショップ(全体)のAPIは一般ユーザーに403');
        await pg.goto(BASE + '/marketplace', { waitUntil: 'networkidle' }); await pg.waitForTimeout(700);
        await pg.click('text=テスト画像'); await pg.waitForTimeout(900);
        await pg.click('button:has-text("購入する")'); await pg.waitForTimeout(400);
        await pg.click('[role=dialog] button:has-text("購入する")'); await pg.waitForTimeout(1200);
        await okSoon(async () => /購入しました/.test(await text()), '購入できた');
        await pg.click('[role=dialog] button:has-text("閉じる")').catch(() => {}); await pg.waitForTimeout(1000);
        await okSoon(async () => pathOf() === '/my-collection' && (await text()).includes('証明書を見る'), '購入後はマイコレクションへ');
        await pg.click('text=証明書を見る'); await pg.waitForTimeout(900);
        let code;
        await okSoon(async () => (code = ((await text()).match(/\n(\d{6})\n/) || [])[1], pathOf() === '/marketplace-certificate' && Boolean(code)), '証明書と確認コード');
        const nftId = new URL(pg.url()).searchParams.get('nft_id');
        await pg.click('button:has-text("ログアウト")'); await pg.waitForURL('**/login');
        await pg.goto(BASE + '/marketplace-verify', { waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
        await pg.locator('main input').nth(0).fill(nftId); await pg.locator('main input').nth(1).fill(code);
        await pg.click('button[type=submit]'); await pg.waitForTimeout(900);
        await okSoon(async () => (await text()).includes('本物です'), 'ログインなしで証明書を確認できる');
        await pg.locator('main input').nth(1).fill('000000'); await pg.click('button[type=submit]'); await pg.waitForTimeout(800);
        await okSoon(async () => (await text()).includes('一致しません'), '偽のコードは弾かれる');

        // 7) 管理画面
        await loginUI('admin@example.com');
        await pg.click('header >> text=管理'); await pg.waitForURL('**/admin'); await pg.waitForTimeout(1000);
        await okSoon(async () => (t = await text(), t.includes('経済サマリー') && t.includes('DIAMOND x1')), '管理トップ(実APIの経済サマリー・台帳)');
        await pg.goto(BASE + '/admin/government', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200);
        await okSoon(async () => (t = await text(), t.includes('建築ポイント付与') && t.includes('税収')), '政府: 台帳の種類ラベル');
        const govBefore = await bal(GOV);
        await pg.locator('input[inputmode=numeric]').first().fill('2500'); await pg.locator('input[maxlength="100"]').first().fill('UIテスト入金');
        await pg.click('form button:has-text("確認する")'); await pg.waitForTimeout(400); await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(1200);
        await okSoon(async () => (await bal(GOV)) === govBefore + 2500n, '政府への入金が反映された');
        const led = await db.query("SELECT description FROM mce_government_ledger WHERE type = 'FUND_ADD'");
        ok(led.length === 1 && led[0].description.includes('[Web: admin@example.com]'), '台帳に実行者が残る');

        // ショップ(管理者=Taro): 自分の店(法人口座を含む)。マーケットの売上500円・送金は数えない
        await pg.goto(BASE + '/shops', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1000);
        await okSoon(async () => (t = await text(), t.includes('DIAMOND') && t.includes('IRON_INGOT') && !t.includes('EMERALD') && t.includes('全体を見る（政府）')), 'ショップ(管理者): 自分の店だけ + 全体への入口');
        const mineA = await pg.evaluate(() => fetch('/api/shops/mine?days=30').then((r) => r.json()));
        ok(mineA.shops.length === 2 && mineA.summary.revenue === '200', 'ショップ(管理者): 売上はショップ販売だけ(マーケット売上500円・送金は除く): ' + mineA.summary.revenue);
        await pg.goto(BASE + '/admin/shops', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200);
        await okSoon(async () => (t = await text(), t.includes('3 店') && t.includes('EMERALD') && t.includes('DIAMOND') && t.includes('売上の多いオーナー')), 'ショップ(全体): 全員の店と全体の統計');
        const stA = await pg.evaluate(() => fetch('/api/admin/shops/stats?days=30').then((r) => r.json()));
        ok(stA.summary.revenue === '400' && stA.summary.tax === '40' && stA.out_of_stock === 1, 'ショップ(全体): 売上400円・税40円・在庫なし1店(ショップ販売だけ)');

        await pg.goto(BASE + '/admin/government', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200); // 政府ページに戻る
        // 8) 一括給付(ガラス版)
        const sec = pg.locator('h2:has-text("一括給付")').locator('xpath=ancestor::*[contains(@class,"p-5")][1]');
        const list = async (rows, reason = '一括テスト') => { await pg.locator('textarea').fill(rows); await pg.locator('input[maxlength="100"]').nth(1).fill(reason); await pg.click('button:has-text("下見する")'); await pg.waitForSelector('[data-testid="bulk-preview"]', { timeout: 15000 }); };
        // 問題のある行 → 下見でわかり、実行できず、何も変わらない
        let s0 = [await bal(GOV), await bal(U1), await bal(U2)]; const l0 = (await db.query('SELECT COUNT(*) c FROM mce_government_ledger'))[0].c;
        await list('Taro_MC,100\nNoSuchPlayer,50');
        await okSoon(async () => (t = await text(), t.includes('プレイヤーが見つかりません') && t.includes('問題のある行が 1 件')), '一括給付: 問題のある行は下見で理由つきで出る');
        ok(await pg.locator('button:has-text("この内容で実行する")').isDisabled(), '一括給付: 問題があると実行できない');
        ok((await bal(GOV)) === s0[0] && (await bal(U1)) === s0[1] && (await db.query('SELECT COUNT(*) c FROM mce_government_ledger'))[0].c === l0, '一括給付: 何も変わっていない');
        // 正しいリスト → 実行
        await list('Taro_MC,100,賞金\nhanako,50');
        await okSoon(async () => (t = await text(), t.includes('2 人') && t.includes('150 円')), '一括給付: 下見(2人・合計150円)');
        await pg.click('button:has-text("この内容で実行する")'); await pg.waitForTimeout(400);
        await okSoon(async () => (await pg.locator('[role=dialog]').innerText()).includes('取り消せません'), '一括給付: 確認ダイアログ');
        await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(1200);
        await okSoon(async () => (await bal(GOV)) === s0[0] - 150n && (await bal(U1)) === s0[1] + 100n && (await bal(U2)) === s0[2] + 50n, '一括給付: 残高が反映(政府 -150 / Taro +100 / Hanako +50)');
        const bl = await db.query("SELECT description FROM mce_government_ledger WHERE description LIKE '%Web一括%' ORDER BY id");
        ok(bl.length === 2 && bl[0].description.includes('To: Taro_MC - 賞金') && bl[1].description.includes('To: Hanako - 一括テスト'), '一括給付: 台帳に人数分、実行者と一括IDつきで残る');
        await okSoon(async () => (await text()).includes('一括ID #'), '一括給付: 結果に一括IDが出る');
        // 全員に同額
        const people = (await db.query("SELECT COUNT(*) c FROM mce_balances b LEFT JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid WHERE b.uuid != ? AND c.minecraft_uuid IS NULL", [GOV]))[0].c;
        s0 = [await bal(GOV), await bal(U1), await bal(U2)];
        await pg.click('button:has-text("全員に同額")'); await pg.locator('input[inputmode=numeric]').last().fill('7');
        await pg.locator('input[maxlength="100"]').last().fill('全員テスト'); await pg.click('button:has-text("下見する")'); await pg.waitForSelector('[data-testid="bulk-preview"]', { timeout: 15000 });
        await okSoon(async () => (await text()).includes(`${people} 人`), `全員モード: 下見の人数が実際のプレイヤー数(${people}人。法人口座・政府は除く)と一致`);
        await pg.click('button:has-text("この内容で実行する")'); await pg.waitForTimeout(400);
        await okSoon(async () => (await pg.locator('[role=dialog]').innerText()).includes(`プレイヤー全員（${people}人）`), '全員モード: 人数つきの確認');
        await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(1200);
        await okSoon(async () => (await bal(U1)) === s0[1] + 7n && (await bal(U2)) === s0[2] + 7n && (await bal(GOV)) === s0[0] - BigInt(people) * 7n, '全員モード: 全員に +7、政府は人数分だけ減る');
        const corp = (await db.query("SELECT balance FROM mce_balances b JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid WHERE c.name = 'テスト商店'"))[0];
        ok(corp && BigInt(corp.balance) === 0n, '全員モード: 法人口座には入らない');

        // 9) 一括給付(従来版)
        await pg.goto(BASE + '/admin/government?classic=1', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1000);
        pg.once('dialog', (d) => d.accept());
        s0 = [await bal(GOV), await bal(U1)];
        await pg.fill('#bulkText', 'Taro_MC,10'); await pg.fill('#bulkReason', '従来版'); await pg.click('#bulkPreviewBtn'); await pg.waitForSelector('#bulkPreview:not(.hidden)', { timeout: 15000 });
        await okSoon(async () => !(await pg.locator('#bulkPreview').getAttribute('class')).includes('hidden'), '従来版: 下見が出る');
        await pg.click('#bulkExecBtn'); await pg.waitForTimeout(1200);
        await okSoon(async () => (await bal(U1)) === s0[1] + 10n && (await bal(GOV)) === s0[0] - 10n, '従来版: 一括給付が反映された');

        // 10) 他のページ・逃げ道
        for (const [url, expect] of [['/build-admin', '+280'], ['/admin/settings', 'Liquid Glass 版メイン画面を使う'], ['/arena-admin', '新規イベント作成'], ['/tool-admin', 'ツールの内容を入力'], ['/arena', '現在受付中の対戦はありません']]) {
            await pg.goto(BASE + url, { waitUntil: 'networkidle' }); await pg.waitForTimeout(1000);
            await okSoon(async () => (await text()).includes(expect), `${url} が実APIで表示できる`);
        }
        await pg.goto(BASE + '/history?classic=1', { waitUntil: 'networkidle' }); ok((await pg.locator('#root').count()) === 0, '?classic=1 で従来表示(Cookie で保たれる)');
        await pg.goto(BASE + '/history?classic=0', { waitUntil: 'networkidle' }); await pg.waitForTimeout(500); await okSoon(async () => (await pg.locator('#root').count()) === 1, '?classic=0 でガラス版に戻る');
        await pg.goto(BASE + '/shops?classic=1', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1000);
        await okSoon(async () => (t = await text(), (await pg.locator('#root').count()) === 0 && t.includes('DIAMOND') && t.includes('売れ筋アイテム')), '従来版: ショップ(自分)');
        await pg.goto(BASE + '/admin/shops?classic=1', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1200);
        await okSoon(async () => (t = await text(), t.includes('EMERALD') && t.includes('売上の多いオーナー') && t.includes('3 店')), '従来版: ショップ(全体)');
        await pg.goto(BASE + '/shops?classic=0', { waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
        ok((await (await fetch(BASE + '/marketplace-preview', { headers: H })).text()).includes('three'), '設計図プレビューは従来ページのまま');

        // 連携解除と退会(ガラス版・従来版)。ほかの確認に影響しないよう、専用の利用者で行う
        const U3 = '33333333-3333-3333-3333-333333333333';
        await db.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES (?, 'Jiro', 700)", [U3]);
        for (const [i, classic] of [false, true].entries()) {
            const name = classic ? '従来版' : 'ガラス版', email = `leave${i}@example.com`;
            const id = Number((await db.query('INSERT INTO web_users (email, password_hash) VALUES (?, ?)', [email, hash])).insertId);
            const links = async () => Number((await db.query('SELECT COUNT(*) AS n FROM account_links WHERE web_user_id = ?', [id]))[0].n);
            const gone = async () => (await db.query('SELECT deleted_at FROM web_users WHERE id = ?', [id]))[0].deleted_at !== null;
            await db.query('INSERT INTO account_links (web_user_id, minecraft_uuid) VALUES (?, ?)', [id, U3]);
            const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: H });
            const [key, value] = (await lg(email, `10.0.1.${i + 1}`)).split('=');
            await c2.addCookies([{ name: key, value: decodeURIComponent(value), url: BASE }]);
            const p2 = await c2.newPage();
            p2.on('pageerror', (e) => errs.push(p2.url() + ' pageerror: ' + e.message));
            p2.on('dialog', (d) => d.accept()); // 従来版の confirm / alert
            await p2.goto(`${BASE}/settings?classic=${classic ? 1 : 0}`, { waitUntil: 'networkidle' });
            await p2.click('button:has-text("連携を解除")');
            if (!classic) await p2.click('button:text-is("解除する")');
            await until(async () => (await links()) === 0);
            ok((await links()) === 0 && (await bal(U3)) === 700n, `${name}: 連携を解除でき、残高は変わらない`);
            if (classic) await p2.click('#deleteAccount summary'); else await p2.click('button:has-text("退会の手続きへ")');
            await p2.fill('input[type=password]', 'pw12345');
            await p2.click('button:text-is("退会する")');
            if (!classic) { await p2.waitForTimeout(500); await p2.click('button:text-is("退会する") >> nth=-1'); }
            await until(gone);
            ok(await gone(), `${name}: 退会できる`);
            if (!classic) await p2.click('[role=dialog] button:has-text("閉じる")');
            await p2.waitForURL('**/login', { timeout: 8000 });
            ok(true, `${name}: 退会後はログイン画面へ戻る`);
            await c2.close();
        }
        ok(errs.length === 0, 'ブラウザのエラーなし ' + errs.slice(0, 3).join(' || '));
    } catch (e) {
        fails++;
        console.log('FAIL 例外: ' + e.message.split('\n')[0]);
        await pg.screenshot({ path: path.join(os.tmpdir(), 'mce-e2e-failure.png') }).catch(() => {});
    } finally {
        await browser.close();
        proc.kill();
        await db.end();
        fs.rmSync(path.join(WEB, 'sessions'), { recursive: true, force: true });
    }
    console.log(fails ? `\n${fails} 件失敗` : '\n全て成功');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ERR', e); process.exit(2); });
