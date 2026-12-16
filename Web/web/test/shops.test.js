// ショップの閲覧API: オーナーは自分のものだけ / 管理者(政府)は全部と全体の統計。ショップ販売だけを数える。
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase } = require('./helpers');
const { start, seed, U1, U2, U3, CORP_ACTIVE, CORP_DELETED, GOV } = require('./fixture');

describe('ショップの閲覧API', () => {
    let t;
    before(async () => { await resetDatabase(); t = await start(); });
    after(async () => { await t.close(); });

    // Webユーザー1=Taro(U1)+有効な法人口座+削除済み法人口座 / 2=Hanako(U2) / 3=口座なし。買い手は Jiro(U3)。
    beforeEach(async () => {
        await seed(t.pool);
        t.state.admin = false;
        t.state.userId = 1;
        const q = (sql, p) => t.pool.query(sql, p);
        await q("INSERT INTO web_users (email, password_hash) VALUES ('owner2@example.com', 'x'), ('nobody@example.com', 'x')");
        await q('INSERT INTO account_links (web_user_id, minecraft_uuid) VALUES (1, ?), (2, ?)', [U1, U2]);
        await q('UPDATE corporate_accounts SET owner_web_user_id = 1');
        await q(
            `INSERT INTO mce_shops (npc_uuid, server_id, owner_uuid, item_material, price, stock) VALUES
               ('a0000000-0000-0000-0000-000000000001', 'mc1', ?, 'DIAMOND', 100, 5),
               ('a0000000-0000-0000-0000-000000000002', 'mc2', ?, 'DIAMOND', 120, 0),
               ('a0000000-0000-0000-0000-000000000003', 'mc1', ?, 'EMERALD', 50, 10),
               ('a0000000-0000-0000-0000-000000000004', 'mc1', ?, 'IRON_INGOT', 10, 100),
               ('a0000000-0000-0000-0000-000000000005', 'mc1', ?, 'COAL', 5, 1)`,
            [U1, U1, U2, CORP_ACTIVE, CORP_DELETED]);
        const tx = (server, buyer, owner, item, qty, total, tax, daysAgo) =>
            q(`INSERT INTO mce_transactions (timestamp, server_id, buyer_uuid, owner_uuid, item_id, amount, price_total, tax_amount, net_profit)
               VALUES (DATE_SUB(NOW(), INTERVAL ? DAY), ?, ?, ?, ?, ?, ?, ?, ?)`, [daysAgo, server, buyer, owner, item, qty, total, tax, total - tax]);
        // ショップ販売
        await tx('mc1', U3, U1, 'DIAMOND', 2, 200, 20, 0);
        await tx('mc1', U3, U1, 'DIAMOND', 1, 100, 10, 2);
        await tx('mc1', U3, U2, 'EMERALD', 4, 200, 20, 0);
        await tx('mc1', U3, U1, 'DIAMOND', 9, 999, 99, 40); // 40日前(7日・30日には入らない)
        // ショップ販売ではない記録(数えてはいけない)
        await tx('WEB', U3, U1, 'WEB_PAYPAY', 1, 5000, 0, 0);
        await tx('WEB', U3, U1, 'MKT_5', 1, 7000, 700, 0);
        await tx('WEB', U3, U1, 'PET_WOLF', 1, 3000, 0, 0);
        await tx('mc1', GOV, U1, 'BUILD_REWARD', 1, 900, 0, 0);
        await tx('mc1', U3, U1, 'PAY', 1, 4000, 0, 0);
        await tx('ARENA', U1, U1, 'ARENA_PAYOUT', 1, 8000, 0, 0);
        await tx('API_BOT', U3, U1, 'BOT_TRANSFER', 1, 6000, 0, 0);
        await tx('mc1', U1, U1, 'DIAMOND', 1, 777, 0, 0); // 自分で自分の店から買った(売上ではない)
    });

    describe('オーナー向け(自分のショップ)', () => {
        it('自分の連携アカウントと有効な法人口座のショップだけが見える(削除済み法人・他人のものは出ない)', async () => {
            const r = await t.get('/api/shops/mine');
            assert.equal(r.status, 200);
            assert.deepEqual(r.json.shops.map((s) => `${s.server_id}:${s.item_material}`).sort(), ['mc1:DIAMOND', 'mc1:IRON_INGOT', 'mc2:DIAMOND']);
            assert.equal(r.json.shop_count, 3);
            assert.equal(r.json.out_of_stock, 1);
            assert.equal(r.json.stock_value, String(100 * 5 + 120 * 0 + 10 * 100));
            assert.deepEqual(r.json.accounts.map((a) => a.name).sort(), ['ActiveCorp', 'Taro']);
        });

        it('売上はショップ販売だけ(送金・マーケット・ペット・建築・/pay・アリーナ・API・自己購入は除く)', async () => {
            const r = await t.get('/api/shops/mine?days=30');
            assert.deepEqual(r.json.summary, { sales: 2, qty: '3', revenue: '300', tax: '30', net: '270' });
            assert.deepEqual(r.json.top_items.map((i) => [i.item, i.revenue]), [['DIAMOND', '300']]);
            // 「直近の販売」は期間に関係なく、ショップ販売の新しい順(40日前の販売も含む)
            assert.deepEqual(r.json.recent.map((x) => x.price_total), [200, 100, 999]);
            assert.ok(r.json.recent.every((x) => x.item_id === 'DIAMOND' && x.server_id === 'mc1'));
            assert.equal(r.json.recent[0].buyer_name, 'Jiro');
        });

        it('ショップごとの売上は「オーナー+アイテム+サーバー」で集計される', async () => {
            const r = await t.get('/api/shops/mine?days=30');
            const by = Object.fromEntries(r.json.shops.map((s) => [`${s.server_id}:${s.item_material}`, s]));
            assert.equal(by['mc1:DIAMOND'].revenue, '300');
            assert.equal(by['mc1:DIAMOND'].sales, 2);
            assert.equal(by['mc2:DIAMOND'].revenue, '0', '別サーバーの同じアイテムには入らない');
            assert.equal(by['mc1:IRON_INGOT'].sales, 0);
            assert.ok(by['mc1:DIAMOND'].last_sale);
        });

        it('期間(7/30/90日)で変わる。日別の系列は日数ぶん、欠けた日も0で埋める', async () => {
            const d7 = await t.get('/api/shops/mine?days=7');
            const d90 = await t.get('/api/shops/mine?days=90');
            assert.equal(d7.json.daily.length, 7);
            assert.equal(d90.json.daily.length, 90);
            assert.equal(d7.json.summary.revenue, '300');
            assert.equal(d90.json.summary.revenue, '1299', '40日前の999円は90日には入る');
            assert.equal(d7.json.daily.reduce((a, x) => a + Number(x.revenue), 0), 300);
            assert.equal((await t.get('/api/shops/mine?days=1000')).json.days, 30, '不正な期間は30日');
        });

        it('別のオーナーは、自分のぶんだけ(他人のショップ・売上は見えない)', async () => {
            t.state.userId = 2;
            const r = await t.get('/api/shops/mine');
            assert.deepEqual(r.json.shops.map((s) => s.item_material), ['EMERALD']);
            assert.equal(r.json.summary.revenue, '200');
            assert.ok(!JSON.stringify(r.json).includes('DIAMOND'));
        });

        it('口座が無いユーザーは空(エラーにならない)', async () => {
            t.state.userId = 3;
            const r = await t.get('/api/shops/mine');
            assert.equal(r.status, 200);
            assert.deepEqual([r.json.shops.length, r.json.shop_count, r.json.summary.revenue], [0, 0, 0]);
        });
    });

    describe('管理者(政府): 全ショップ', () => {
        beforeEach(() => { t.state.admin = true; });

        it('一般ユーザーは使えない(403)', async () => {
            t.state.admin = false;
            for (const p of ['/api/admin/shops', '/api/admin/shops/stats', '/api/admin/shops/export.csv']) assert.equal((await t.get(p)).status, 403, p);
        });

        it('全ショップ(削除済み法人のものも含む)と、件数・オーナー数・在庫の合計', async () => {
            const r = await t.get('/api/admin/shops');
            assert.equal(r.status, 200);
            assert.deepEqual([r.json.total, r.json.owners, r.json.out_of_stock], [5, 4, 1]);
            assert.equal(r.json.stock_value, String(500 + 0 + 500 + 1000 + 5));
            assert.deepEqual(r.json.servers, ['mc1', 'mc2']);
            assert.equal(r.json.shops[0].item_material, 'DIAMOND', '既定は売上の多い順');
            assert.equal(r.json.shops[0].owner_name, 'Taro');
        });

        it('絞り込み: サーバー・アイテム・在庫なし・オーナー名/アイテムの検索(% と _ は文字として扱う)', async () => {
            const names = async (q) => (await t.get(`/api/admin/shops?${q}`)).json.shops.map((s) => `${s.owner_name}:${s.item_material}:${s.server_id}`).sort();
            assert.deepEqual(await names('server_id=mc2'), ['Taro:DIAMOND:mc2']);
            assert.deepEqual(await names('item=EMERALD'), ['Hanako:EMERALD:mc1']);
            assert.deepEqual(await names('stock=out'), ['Taro:DIAMOND:mc2']);
            assert.deepEqual(await names('q=han'), ['Hanako:EMERALD:mc1']);
            assert.deepEqual(await names('q=iron'), ['ActiveCorp:IRON_INGOT:mc1']);
            assert.deepEqual(await names(`q=${U2}`), ['Hanako:EMERALD:mc1'], 'UUIDでも探せる');
            assert.deepEqual(await names('q=%25'), [], '"%" は全件ヒットにならない');
            assert.deepEqual(await names('q=I_O'), [], '"_" は任意の1文字ではなく文字そのもの(IRON にはヒットしない)');
            assert.deepEqual(await names('q=N_I'), ['ActiveCorp:IRON_INGOT:mc1'], '本物のアンダースコアにはヒットする')
        });

        it('並べ替え(在庫の少ない順・価格の高い順)とページ送り', async () => {
            const first = async (sort) => (await t.get(`/api/admin/shops?sort=${sort}`)).json.shops[0];
            assert.equal((await first('stock')).stock, 0);
            assert.equal((await first('price')).price, 120);
            assert.equal((await first('nope')).item_material, 'DIAMOND', '不正な並べ替えは既定に戻る');
            assert.equal((await t.get('/api/admin/shops?page=2')).json.shops.length, 0);
        });

        it('全体の統計: 売上・税・日別・売れ筋・オーナー別・サーバー別(ショップ販売だけ)', async () => {
            const r = await t.get('/api/admin/shops/stats?days=30');
            assert.equal(r.status, 200);
            assert.deepEqual(r.json.summary, { sales: 3, qty: '7', revenue: '500', tax: '50', net: '450' });
            assert.deepEqual([r.json.shops, r.json.owners, r.json.out_of_stock], [5, 4, 1]);
            assert.deepEqual(r.json.top_items.map((i) => [i.item, i.revenue]), [['DIAMOND', '300'], ['EMERALD', '200']]);
            assert.deepEqual(r.json.top_owners.map((o) => [o.name, o.revenue]), [['Taro', '300'], ['Hanako', '200']]);
            const mc1 = r.json.servers.find((s) => s.server === 'mc1');
            assert.deepEqual([mc1.shops, mc1.sales, mc1.revenue, mc1.tax], [4, 3, '500', '50']);
            const mc2 = r.json.servers.find((s) => s.server === 'mc2');
            assert.deepEqual([mc2.shops, mc2.sales, mc2.revenue, mc2.out_of_stock], [1, 0, '0', 1], '売上が無いサーバーも出る');
            assert.equal(r.json.daily.length, 30);
            assert.equal(r.json.daily.reduce((a, x) => a + Number(x.revenue), 0), 500);
        });

        it('CSV: UTF-8 BOM つき、絞り込みが効き、ヘッダー+件数ぶんの行', async () => {
            const raw = Buffer.from(await (await t.raw('/api/admin/shops/export.csv?server_id=mc1')).arrayBuffer());
            assert.deepEqual([...raw.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
            const lines = raw.toString('utf8').replace(/\r\n$/, '').split('\r\n');
            assert.equal(lines.length, 1 + 4, 'mc1 のショップは4件');
            assert.match(lines[0], /^﻿サーバー,オーナー/);
        });

        it('管理者が自分のショップ画面(mine)を開いても、見えるのは自分のぶんだけ', async () => {
            const r = await t.get('/api/shops/mine');
            assert.equal(r.json.shop_count, 3, '管理者でも「自分のショップ」は自分のぶん');
        });
    });
});
