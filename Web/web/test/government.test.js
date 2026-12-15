// 政府の概要・台帳・CSV・入金/出金/給付(1件ずつ)・建築ポイントの付与実績
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase } = require('./helpers');
const { start, seed, balance, ledger, U1, U2, CORP_DELETED, GOV } = require('./fixture');

describe('政府の管理API', () => {
    let t;
    before(async () => { await resetDatabase(); t = await start(); });
    after(async () => { await t.close(); });
    beforeEach(async () => {
        await seed(t.pool);
        t.state.admin = true;
        await t.pool.query(
            `INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES
               (NOW(), 'TAX_IN', 100, 'DIAMOND x1 from Taro'),
               (NOW(), 'TAX_IN', 50, '50%_off from X'),
               (DATE_SUB(NOW(), INTERVAL 2 DAY), 'BUILD_REWARD', 300, 'To: Taro - 建築ボーナス'),
               (DATE_SUB(NOW(), INTERVAL 40 DAY), 'FUND_ADD', 9999, 'old'),
               (NOW(), 'FUND_ADD', 1000, '=HYPERLINK("x")')`);
    });

    describe('参照', () => {
        it('概要: 残高と直近30日の収入・支出', async () => {
            const r = await t.get('/api/admin/government/overview');
            assert.equal(r.status, 200);
            assert.equal(r.json.balance, '1000000');
            assert.equal(r.json.income_30d, '1150');
            assert.equal(r.json.outflow_30d, '300');
        });

        it('収支: 日別の系列(欠けた日も0で埋める)と種類別の内訳', async () => {
            const r = await t.get('/api/admin/government/stats?days=7');
            assert.equal(r.json.series.length, 7);
            assert.ok(r.json.breakdown.some((b) => b.type === 'TAX_IN' && b.total === '150'));
            assert.ok(!r.json.breakdown.some((b) => b.type === 'FUND_ADD' && b.total === '10999'), '40日前は7日の集計に入らない');
        });

        it('台帳の検索: 種類・向き・期間・キーワード(% と _ は文字として扱う)', async () => {
            const search = (q) => t.get(`/api/admin/government/ledger/search?${q}`);
            assert.equal((await search('')).json.total, 5);
            const tax = await search('type=TAX_IN');
            assert.equal(tax.json.total, 2);
            assert.equal(tax.json.income, '150');
            const out = await search('direction=out');
            assert.equal(out.json.total, 1);
            assert.equal(out.json.outflow, '300');
            assert.equal((await search(`q=${encodeURIComponent('50%_off')}`)).json.total, 1);
            assert.equal((await search('q=%25')).json.total, 1, '"%" は文字としてだけヒットする');
            const d = new Date();
            const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            assert.equal((await search(`from=${ymd}&to=${ymd}`)).json.total, 3, '日付だけの to は、その日を含む');
        });

        it('不正な入力は400(日付・種類)', async () => {
            assert.equal((await t.get('/api/admin/government/ledger/search?from=bad')).status, 400);
            assert.equal((await t.get('/api/admin/government/ledger/search?type=a;drop')).status, 400);
        });

        it('CSV: UTF-8 BOM つき、= で始まるセルは数式にならないよう保護される', async () => {
            const raw = Buffer.from(await (await t.raw('/api/admin/government/ledger/export.csv?type=FUND_ADD')).arrayBuffer());
            assert.deepEqual([...raw.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);
            const text = raw.toString('utf8');
            assert.ok(text.includes('"\'=HYPERLINK'), text);
            assert.ok(text.includes('入金'));
        });

        it('管理者以外は403', async () => {
            t.state.admin = false;
            assert.equal((await t.get('/api/admin/government/overview')).status, 403);
            assert.equal((await t.get('/api/admin/build/rewards')).status, 403);
        });
    });

    describe('入金・出金・給付(1件ずつ)', () => {
        const funds = (b) => t.post('/api/admin/government/funds', b);

        it('入金・出金', async () => {
            assert.equal((await funds({ action: 'add', amount: '500', reason: 'テスト' })).status, 200);
            assert.equal(await balance(t.pool, GOV), 1000500n);
            assert.equal((await funds({ action: 'withdraw', amount: '500', reason: 'テスト' })).status, 200);
            assert.equal(await balance(t.pool, GOV), 1000000n);
            const r = await funds({ action: 'withdraw', amount: '99999999', reason: '多すぎ' });
            assert.equal(r.status, 400);
            assert.equal(await balance(t.pool, GOV), 1000000n, '残高不足は残高が変わらない');
        });

        it('給付: 名前でもUUIDでも。削除済み法人・政府自身には送れない', async () => {
            assert.equal((await funds({ action: 'distribute', amount: '250', to_player: 'Taro', reason: '給付' })).status, 200);
            assert.equal(await balance(t.pool, U1), 750n);
            assert.equal(await balance(t.pool, GOV), 999750n);
            assert.equal((await funds({ action: 'distribute', amount: '10', to_player: U2, reason: 'UUID' })).status, 200);
            assert.equal((await funds({ action: 'distribute', amount: '10', to_player: 'DeadCorp', reason: 'x' })).status, 400);
            assert.equal((await funds({ action: 'distribute', amount: '10', to_player: 'GOVERNMENT', reason: 'x' })).status, 400);
            assert.equal(await balance(t.pool, CORP_DELETED), 900n);
        });

        it('不正な入力は400で、残高は変わらない', async () => {
            const before = await balance(t.pool, GOV);
            for (const bad of [
                { action: 'add', amount: '0', reason: 'x' }, { action: 'add', amount: '-5', reason: 'x' }, { action: 'add', amount: '1.5', reason: 'x' },
                { action: 'add', amount: 'abc', reason: 'x' }, { action: 'add', amount: '9999999999999', reason: 'x' }, { action: 'add', amount: '5', reason: '' },
                { action: 'nuke', amount: '5', reason: 'x' }, { action: 'distribute', amount: '5', reason: 'x' },
            ]) {
                assert.equal((await funds(bad)).status, 400, JSON.stringify(bad));
            }
            assert.equal(await balance(t.pool, GOV), before);
        });

        it('台帳に実行者のメールが残る', async () => {
            await funds({ action: 'add', amount: '1', reason: '記録' });
            const l = await ledger(t.pool, "description LIKE '%[Web:%'");
            assert.equal(l.length, 1);
            assert.match(l[0].description, /記録 \[Web: admin@example\.com\]$/);
        });

        it('同時に10件出金しても、残高を超えて引き出さない(行ロック)', async () => {
            const results = await Promise.all(Array.from({ length: 10 }, () => funds({ action: 'withdraw', amount: '300000', reason: '同時' })));
            assert.equal(results.filter((r) => r.status === 200).length, 3);
            assert.equal(await balance(t.pool, GOV), 100000n);
        });
    });

    describe('建築ポイントの付与実績', () => {
        beforeEach(async () => {
            await t.pool.query(
                `INSERT INTO mce_build_rewards (server_id, period_start, period_end, minecraft_uuid, player_name, blocks_placed, blocks_broken, score, points_granted) VALUES
                   ('mc1', '2026-08-01 00:00:00', '2026-08-01 03:00:00', ?, 'Taro', 100, 20, 80, 80),
                   ('mc2', '2026-08-01 00:00:00', '2026-08-01 03:00:00', ?, 'Hanako', 50, 0, 50, 50),
                   ('mc1', '2026-08-02 00:00:00', '2026-08-02 03:00:00', ?, 'Taro', 30, 0, 30, 30)`, [U1, U2, U1]);
        });

        it('概要・絞り込み・CSV', async () => {
            const all = await t.get('/api/admin/build/rewards');
            assert.deepEqual([all.json.total, all.json.players, all.json.points, all.json.servers.join()], [3, 2, '160', 'mc1,mc2']);
            const mc1 = await t.get('/api/admin/build/rewards?server_id=mc1&q=Tar');
            assert.deepEqual([mc1.json.total, mc1.json.points], [2, '110']);
            assert.equal((await t.get('/api/admin/build/rewards?from=2026-08-02&to=2026-08-02')).json.total, 1);
            const csv = await (await t.raw('/api/admin/build/rewards/export.csv')).text();
            assert.equal(csv.split('\r\n').length, 5);
        });
    });
});
