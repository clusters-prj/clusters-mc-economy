// 政府の一括給付: 下見 / 実行(全部成功か、何もしないか) / 全員モード / 同時実行
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase } = require('./helpers');
const { start, seed, balance, ledger, U1, U2, U3, CORP_ACTIVE, CORP_DELETED, GOV } = require('./fixture');

describe('政府の一括給付', () => {
    let t;
    before(async () => { await resetDatabase(); t = await start(); });
    after(async () => { await t.close(); });
    beforeEach(async () => { await seed(t.pool); t.state.admin = true; });

    const PREVIEW = '/api/admin/government/bulk/preview';
    const EXEC = '/api/admin/government/bulk/execute';
    const list = (rows, extra = {}) => ({ mode: 'list', reason: '報酬', rows, ...extra });
    const snapshot = async () => ({
        gov: await balance(t.pool, GOV), taro: await balance(t.pool, U1), hanako: await balance(t.pool, U2), jiro: await balance(t.pool, U3),
        ledger: (await ledger(t.pool)).length,
    });

    describe('下見(書き込みなし)', () => {
        it('名前(大文字小文字を区別しない)・UUID・行ごとの理由・共通の金額で解決できる', async () => {
            const before = await snapshot();
            const r = await t.post(PREVIEW, list([
                { to: 'taro', amount: '100' },
                { to: U2, amount: '200', reason: '個別の理由' },
                { to: 'Jiro' },
            ], { amount: '50' }));
            assert.equal(r.status, 200);
            assert.equal(r.json.ok, true);
            assert.equal(r.json.count, 3);
            assert.equal(r.json.total, '350');
            assert.equal(r.json.after, String(1000000n - 350n));
            assert.deepEqual(r.json.items.map((i) => [i.name, i.amount, i.reason]), [['Taro', '100', '報酬'], ['Hanako', '200', '個別の理由'], ['Jiro', '50', '報酬']]);
            assert.deepEqual(await snapshot(), before, '下見ではDBは変わらない');
        });

        it('問題のある行をすべて、理由つきで返す(存在しない・金額・重複・政府・削除済み法人)', async () => {
            const r = await t.post(PREVIEW, list([
                { to: 'Nobody', amount: '10' },
                { to: 'Taro', amount: '0' },
                { to: 'Taro', amount: 'abc' },
                { to: 'Hanako', amount: '10' },
                { to: 'hanako', amount: '10' },
                { to: 'GOVERNMENT', amount: '10' },
                { to: 'DeadCorp', amount: '10' },
                { to: '', amount: '10' },
                { to: 'ActiveCorp', amount: '10' },
            ]));
            assert.equal(r.status, 200);
            assert.equal(r.json.ok, false);
            const byIndex = Object.fromEntries(r.json.items.map((i) => [i.index, i.error]));
            assert.match(byIndex[1], /見つかりません/);
            assert.match(byIndex[2], /1以上/);
            assert.match(byIndex[3], /1以上/);
            assert.equal(byIndex[4], null);
            assert.match(byIndex[5], /重複/);
            assert.match(byIndex[6], /見つかりません/, '政府口座へは給付できない');
            assert.match(byIndex[7], /見つかりません/, '削除済みの法人口座は選べない');
            assert.match(byIndex[8], /空/);
            assert.equal(byIndex[9], null, '有効な法人口座は、名前を指定すれば給付先にできる(個別の給付と同じ)');
            assert.equal(r.json.error_count, 7);
        });

        it('同名のアカウントが複数あるときは、UUID指定を求める', async () => {
            await t.pool.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES ('66666666-6666-6666-6666-666666666666', 'Taro', 1)");
            const r = await t.post(PREVIEW, list([{ to: 'Taro', amount: '10' }, { to: U1, amount: '10' }]));
            assert.match(r.json.items[0].error, /複数/);
            assert.equal(r.json.items[1].error, null);
        });

        it('合計が政府の残高を超えると ok=false(shortfall)', async () => {
            const r = await t.post(PREVIEW, list([{ to: 'Taro', amount: '600000' }, { to: 'Hanako', amount: '600000' }]));
            assert.equal(r.json.shortfall, true);
            assert.equal(r.json.ok, false);
            assert.equal(r.json.error_count, 0);
        });

        it('入力の不備は400(共通の理由なし・空のリスト・行が多すぎる・不正なモード)', async () => {
            assert.equal((await t.post(PREVIEW, { mode: 'list', rows: [{ to: 'Taro', amount: '1' }] })).status, 400);
            assert.equal((await t.post(PREVIEW, list([]))).status, 400);
            assert.equal((await t.post(PREVIEW, list(Array.from({ length: 501 }, () => ({ to: 'Taro', amount: '1' }))))).status, 400);
            assert.equal((await t.post(PREVIEW, { mode: 'x', reason: 'a' })).status, 400);
            assert.equal((await t.post(PREVIEW, list([{ to: 'Taro', amount: '1' }], { reason: 'あ'.repeat(101) }))).status, 400);
        });

        it('管理者以外は403', async () => {
            t.state.admin = false;
            assert.equal((await t.post(PREVIEW, list([{ to: 'Taro', amount: '1' }]))).status, 403);
            assert.equal((await t.post(EXEC, list([{ to: 'Taro', amount: '1' }]))).status, 403);
        });
    });

    describe('実行(リスト)', () => {
        const rows = [{ to: 'Taro', amount: '100' }, { to: 'Hanako', amount: '200', reason: '個別' }];

        it('全員に反映され、受取人ごとに台帳へ記録される(実行者と一括IDつき)', async () => {
            const r = await t.post(EXEC, list(rows, { expected_total: '300', expected_count: 2 }));
            assert.equal(r.status, 200, JSON.stringify(r.json));
            assert.equal(r.json.count, 2);
            assert.equal(r.json.total, '300');
            assert.match(r.json.batch_id, /^[0-9a-f]{6}$/);
            assert.equal(await balance(t.pool, GOV), 1000000n - 300n);
            assert.equal(await balance(t.pool, U1), 600n);
            assert.equal(await balance(t.pool, U2), 900n);
            const l = await ledger(t.pool, "type = 'FUND_DISTRIBUTE'");
            assert.equal(l.length, 2);
            assert.deepEqual(l.map((x) => String(x.amount)), ['100', '200']);
            assert.match(l[0].description, new RegExp(`^To: Taro - 報酬 \\[Web一括 #${r.json.batch_id}: admin@example.com\\]$`));
            assert.match(l[1].description, /^To: Hanako - 個別 /);
        });

        it('1行でも問題があれば、何も実行しない(残高も台帳も変わらない)', async () => {
            const before = await snapshot();
            const r = await t.post(EXEC, list([...rows, { to: 'Nobody', amount: '5' }], { expected_total: '300', expected_count: 3 }));
            assert.equal(r.status, 400);
            assert.match(r.json.error, /1 件/);
            assert.deepEqual(await snapshot(), before);
        });

        it('下見のときの件数・合計と食い違えば、409で実行しない', async () => {
            const before = await snapshot();
            const r = await t.post(EXEC, list(rows, { expected_total: '999', expected_count: 2 }));
            assert.equal(r.status, 409);
            assert.deepEqual(await snapshot(), before);
            assert.equal((await t.post(EXEC, list(rows, { expected_count: 2 }))).status, 409, 'expected_total が無い');
        });

        it('合計が残高を超えるときは実行しない', async () => {
            const before = await snapshot();
            const r = await t.post(EXEC, list([{ to: 'Taro', amount: '600000' }, { to: 'Hanako', amount: '600000' }], { expected_total: '1200000', expected_count: 2 }));
            assert.equal(r.status, 400);
            assert.match(r.json.error, /不足/);
            assert.deepEqual(await snapshot(), before);
        });

        it('同時に2回実行しても、残高を超えて払い出さない(政府口座のロック)', async () => {
            const body = list([{ to: 'Taro', amount: '600000' }], { expected_total: '600000', expected_count: 1 });
            const results = await Promise.all(Array.from({ length: 6 }, () => t.post(EXEC, body)));
            const ok = results.filter((x) => x.status === 200).length;
            assert.equal(ok, 1, `成功は1件だけのはず: ${results.map((x) => x.status)}`);
            assert.equal(await balance(t.pool, GOV), 400000n);
            assert.equal(await balance(t.pool, U1), 500n + 600000n);
            assert.equal((await ledger(t.pool, "type = 'FUND_DISTRIBUTE'")).length, 1);
        });
    });

    describe('全員モード', () => {
        const all = (extra = {}) => ({ mode: 'all', reason: '全員配布', amount: '10', ...extra });

        it('下見: 政府口座と法人口座を除く全員が対象', async () => {
            const r = await t.post(PREVIEW, all());
            assert.equal(r.json.count, 3, 'Taro / Hanako / Jiro だけ');
            assert.equal(r.json.total, '30');
            assert.equal(r.json.ok, true);
            assert.deepEqual(r.json.items.map((i) => i.name).sort(), ['Hanako', 'Jiro', 'Taro']);
        });

        it('実行: 全員に同額が入り、台帳に人数分が残る', async () => {
            const r = await t.post(EXEC, all({ expected_total: '30', expected_count: 3 }));
            assert.equal(r.status, 200, JSON.stringify(r.json));
            assert.equal(await balance(t.pool, GOV), 1000000n - 30n);
            assert.equal(await balance(t.pool, U1), 510n);
            assert.equal(await balance(t.pool, U2), 710n);
            assert.equal(await balance(t.pool, U3), 10n);
            assert.equal(await balance(t.pool, CORP_ACTIVE), 900n, '法人口座は対象外');
            assert.equal(await balance(t.pool, CORP_DELETED), 900n);
            assert.equal((await ledger(t.pool, "type = 'FUND_DISTRIBUTE'")).length, 3);
        });

        it('下見のあとで対象が増えたら(人数・合計が変わるので)実行しない', async () => {
            const preview = await t.post(PREVIEW, all());
            await t.pool.query("INSERT INTO mce_balances (uuid, player_name, balance) VALUES ('77777777-7777-7777-7777-777777777777', 'NewPlayer', 0)");
            const before = await snapshot();
            const r = await t.post(EXEC, all({ expected_total: preview.json.total, expected_count: preview.json.count }));
            assert.equal(r.status, 409);
            assert.deepEqual(await snapshot(), before);
        });

        it('残高不足・金額不正は実行しない', async () => {
            const before = await snapshot();
            assert.equal((await t.post(EXEC, all({ amount: '400000', expected_total: '1200000', expected_count: 3 }))).status, 400);
            assert.equal((await t.post(PREVIEW, all({ amount: '0' }))).status, 400);
            assert.equal((await t.post(PREVIEW, all({ amount: '9999999999999' }))).status, 400);
            assert.deepEqual(await snapshot(), before);
        });
    });
});
