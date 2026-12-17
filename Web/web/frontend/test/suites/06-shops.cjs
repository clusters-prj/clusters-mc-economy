// ショップ: 自分のショップ(/shops)と、政府(管理者)の全体(/admin/shops)
const posted = {};
const daily = (n = 30) => Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, sales: i % 3, qty: i % 5, revenue: 100 * (i % 6), net: 90 * (i % 6) }));
const shop = (o) => ({ npc_uuid: 'n-' + o.item_material + o.server_id, server_id: 'mc1', owner_uuid: 'u1', owner_name: 'Taro_MC', item_material: 'DIAMOND', price: 100, stock: 20, sales: 0, qty: 0, revenue: '0', tax: '0', net: '0', last_sale: null, ...o });
const mine = (extra = {}) => ({
    days: 30, accounts: [{ uuid: 'u1', name: 'Taro_MC' }],
    shops: [
        shop({ item_material: 'DIAMOND', stock: 5, sales: 12, qty: 30, revenue: '3000', tax: '300', net: '2700', last_sale: '2026-12-15T10:00:00Z' }),
        shop({ item_material: 'IRON_INGOT', server_id: 'mc2', price: 10, stock: 0 }),
        shop({ item_material: 'COAL', price: 5, stock: 3, sales: 1, qty: 4, revenue: '20', net: '18' }),
    ],
    summary: { sales: 13, qty: '34', revenue: '3020', tax: '300', net: '2718' }, daily: daily(),
    top_items: [{ item: 'DIAMOND', sales: 12, qty: '30', revenue: '3000', net: '2700' }, { item: 'COAL', sales: 1, qty: '4', revenue: '20', net: '18' }],
    recent: [{ id: 1, timestamp: '2026-12-15T10:00:00Z', server_id: 'mc1', item_id: 'DIAMOND', amount: 2, price_total: 200, tax_amount: 20, net_profit: 180, buyer_name: 'Jiro', owner_name: 'Taro_MC' }],
    shop_count: 3, stock_value: '520', out_of_stock: 1, ...extra,
});
const statsData = () => ({
    days: 30, summary: { sales: 40, qty: '120', revenue: '9000', tax: '900', net: '8100' }, daily: daily(),
    top_items: [{ item: 'DIAMOND', sales: 20, qty: '60', revenue: '6000', net: '5400' }, { item: 'EMERALD', sales: 20, qty: '60', revenue: '3000', net: '2700' }],
    shops: 12, owners: 5, out_of_stock: 2, stock_value: '15000',
    top_owners: [{ uuid: 'u1', name: 'Taro_MC', sales: 25, qty: '70', revenue: '6000', net: '5400' }, { uuid: 'u2', name: 'Hanako', sales: 15, qty: '50', revenue: '3000', net: '2700' }],
    servers: [{ server: 'mc1', shops: 10, out_of_stock: 1, sales: 38, revenue: '8800', tax: '880' }, { server: 'mc2', shops: 2, out_of_stock: 1, sales: 0, revenue: '0', tax: '0' }],
});
const listData = (extra = {}) => ({
    days: 30, page: 1, page_size: 50, total: 120, owners: 5, stock_total: '800', stock_value: '15000', out_of_stock: 2, servers: ['mc1', 'mc2'],
    shops: [shop({ owner_name: 'Taro_MC', item_material: 'DIAMOND', sales: 20, qty: '60', revenue: '6000', last_sale: '2026-12-15T10:00:00Z' }), shop({ owner_name: 'Hanako', item_material: 'EMERALD', server_id: 'mc2', stock: 0 })], ...extra,
});
const adminApi = (over = {}) => ({
    '/api/admin/shops/stats': () => statsData(),
    '/api/admin/shops': ({ url }) => { posted.listQuery = url.search; return listData(); },
    ...over,
});
const text = (pg) => pg.evaluate(() => document.body.innerText);

module.exports = {
    tests: [
        {
            name: '自分のショップ: 概要・グラフ・売れ筋・直近の販売・一覧',
            path: '/shops', api: { '/api/shops/mine': () => mine() },
            expect: ['ショップ数', '3 店', '在庫なし 1 店', '売上（30日）', '3,020 円', '12 回'.replace('12 回', '13 回'), '手取り', '2,718 円', '納めた税', '在庫の総額', '520 円', '売上の推移', '売れ筋', 'DIAMOND', '直近の販売', 'Jiro', 'ショップ一覧', 'IRON_INGOT', '在庫なし', '在庫 5', '全体を見る（政府）'],
            shot: 's6-shops',
        },
        {
            name: '自分のショップ: 期間を切り替えるとその期間で取り直す',
            path: '/shops', api: { '/api/shops/mine': ({ url }) => { posted.mineDays = url.searchParams.get('days'); return mine({ days: Number(url.searchParams.get('days')) }); } },
            run: async (pg) => { await pg.click('button:has-text("7日")'); await pg.waitForTimeout(500); },
            after: async () => posted.mineDays === '7',
        },
        {
            name: '自分のショップ: 在庫が少ない順に並べ替えられる',
            path: '/shops', api: { '/api/shops/mine': () => mine() },
            run: async (pg) => { await pg.selectOption('select[aria-label=並べ替え]', 'stock'); await pg.waitForTimeout(300); },
            after: async (pg) => (await pg.locator('ul.grid > li').first().innerText()).includes('IRON_INGOT'),
        },
        {
            name: '自分のショップ: 口座が複数あるときは店主名が出る',
            path: '/shops', api: { '/api/shops/mine': () => mine({ accounts: [{ uuid: 'u1', name: 'Taro_MC' }, { uuid: 'c1', name: '株式会社サンプル' }] }) },
            expect: ['店主: Taro_MC'],
        },
        {
            name: '自分のショップ: ショップがないとき',
            path: '/shops', api: { '/api/shops/mine': () => mine({ shops: [], shop_count: 0, accounts: [{ uuid: 'u1', name: 'Taro_MC' }] }) },
            expect: ['ショップがありません', 'ゲーム内でショップ'], absent: ['ショップ一覧'],
        },
        {
            name: '自分のショップ: 管理者でなければ「全体を見る」は出ない',
            path: '/shops', api: { '/api/user/me': () => ({ email: 'a@b.c', is_admin: false, accounts: [], corporate_accounts: [] }), '/api/shops/mine': () => mine() },
            expect: ['ショップ一覧'], absent: ['全体を見る（政府）'],
        },
        {
            name: 'メイン画面からマイショップへ移れる',
            path: '/main', api: { '/api/shops/mine': () => mine() },
            run: async (pg) => { await pg.click('text=マイショップ'); await pg.waitForSelector('text=ショップ一覧', { timeout: 8000 }).catch(() => {}); },
            expect: ['ショップ一覧'], after: async (pg) => new URL(pg.url()).pathname === '/shops',
        },
        {
            name: '全体(政府): 統計・サーバー別・売れ筋・オーナー別・一覧',
            path: '/admin/shops', api: adminApi(),
            expect: ['ショップ数', '12 店', 'オーナー 5 人', '在庫なし', '2 店', '在庫の総額', '15,000 円', '売上（30日）', '9,000 円', '40 回', '税収（ショップ）', '900 円', 'オーナーの手取り', '8,100 円',
                '売上の推移（全体）', 'サーバー別', 'mc2', '売れ筋アイテム', 'EMERALD', '売上の多いオーナー', 'Hanako', '全ショップ', '120 店', 'CSVでダウンロード'],
            shot: 's6-admin-shops',
        },
        {
            name: '全体(政府): 絞り込み・並べ替えをAPIに渡す。オーナー名を押すとそのオーナーで絞る',
            path: '/admin/shops', api: adminApi(),
            run: async (pg) => {
                await pg.fill('input[type=search]', 'taro');
                await pg.selectOption('select[aria-label=サーバー]', 'mc1');
                await pg.selectOption('select[aria-label=在庫]', 'out');
                await pg.selectOption('select[aria-label=並べ替え]', 'stock');
                await pg.click('button:has-text("絞り込む")'); await pg.waitForTimeout(500);
                posted.q1 = posted.listQuery;
                await pg.click('button:has-text("解除")'); await pg.waitForTimeout(400);
                await pg.click('ul.divide-y button:has-text("Hanako")'); await pg.waitForTimeout(500);
            },
            after: async () => /q=taro/.test(posted.q1) && /server_id=mc1/.test(posted.q1) && /stock=out/.test(posted.q1) && /sort=stock/.test(posted.q1) && /q=Hanako/.test(posted.listQuery),
        },
        {
            name: '全体(政府): ページ送り・CSVのリンクに期間と条件が入る',
            path: '/admin/shops', api: adminApi(),
            run: async (pg) => {
                await pg.click('button:has-text("次へ")'); await pg.waitForTimeout(500);
                posted.page2 = posted.listQuery;
                posted.csv = await pg.locator('a:has-text("CSV")').getAttribute('href');
                await pg.click('button:has-text("90日")'); await pg.waitForTimeout(500);
                posted.csv90 = await pg.locator('a:has-text("CSV")').getAttribute('href');
                posted.after90 = posted.listQuery; // 期間を変えたら1ページ目に戻る
            },
            after: async () => /page=2/.test(posted.page2) && /days=30/.test(posted.csv) && /days=90/.test(posted.csv90) && /days=90/.test(posted.after90) && /page=1/.test(posted.after90),
        },
        {
            name: '全体(政府): 管理者以外は入れない',
            path: '/admin/shops', api: { '/api/user/me': () => ({ email: 'a@b.c', is_admin: false, accounts: [], corporate_accounts: [] }) },
            expect: ['管理者権限がありません'], absent: ['全ショップ'],
        },
    ],
};
