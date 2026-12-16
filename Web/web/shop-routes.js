// ショップの閲覧API。
//   オーナー向け : GET /api/shops/mine            自分(連携アカウント・法人口座)のショップと売上
//   管理者(政府) : GET /api/admin/shops           全ショップ(絞り込み・並べ替え・ページ送り)
//                  GET /api/admin/shops/stats     全体の統計(売上・税収・日別・売れ筋・オーナー別・サーバー別)
//                  GET /api/admin/shops/export.csv
// server.js から registerShopRoutes(app, deps) で登録する。
//
// 「ショップの販売」の見分け方:
//   売上の記録(mce_transactions)には、ショップ販売のほかに、送金・マーケット購入・建築ポイント・アリーナの賞金などが混ざっている。
//   ショップ販売 = item_id が Minecraft のアイテム名(MATERIAL)で、次のものを除いたもの。
//     server_id: WEB / ARENA / API_BOT     item_id: PAY / BUILD_REWARD / WEB_PAYPAY / BOT_TRANSFER / MKT_* / PET_* / ARENA_*
//   ※ 記録にはショップ(NPC)の識別子が無いので、ショップごとの売上は「オーナー + アイテム + サーバー」で集計する。
//     同じオーナーが同じサーバーで同じアイテムのショップを複数持つと、それらは同じ数字になる(合計は記録から直接数えるので重複しない)。

const SALE_WHERE = `t.server_id NOT IN ('WEB', 'ARENA', 'API_BOT')
    AND t.item_id NOT IN ('PAY', 'BUILD_REWARD', 'WEB_PAYPAY', 'BOT_TRANSFER')
    AND t.item_id NOT LIKE 'MKT\\_%' AND t.item_id NOT LIKE 'PET\\_%' AND t.item_id NOT LIKE 'ARENA\\_%'
    AND t.buyer_uuid != t.owner_uuid`;

const PAGE_SIZE = 50;
const CSV_MAX_ROWS = 50000;
const DAYS = [7, 30, 90];

const SORTS = {
    revenue: 'revenue DESC, s.item_material',
    sales: 'sales DESC, s.item_material',
    stock: 's.stock ASC, s.item_material',
    price: 's.price DESC, s.item_material',
    item: 's.item_material ASC, s.server_id',
    owner: 'owner_name ASC, s.item_material',
};

const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&');
const pickDays = (v) => (DAYS.includes(parseInt(v, 10)) ? parseInt(v, 10) : 30);
const toPage = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 1 ? Math.min(n, 100000) : 1; };

// CSV: 先頭が = + - @ のセルは数式にならないよう ' を前置する(UTF-8 BOM つき)
const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : v instanceof Date ? `${dayKey(v)} ${pad2(v.getHours())}:${pad2(v.getMinutes())}` : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function registerShopRoutes(app, deps) {
    const { pool, requireAuth, requireAdmin, sendServerError, getOwnedUuids } = deps;
    const admin = [requireAuth, requireAdmin];

    const handle = (fn) => async (req, res) => {
        let conn;
        try {
            conn = await pool.getConnection();
            await fn(req, res, conn);
        } catch (err) {
            sendServerError(res, err);
        } finally {
            if (conn) conn.release();
        }
    };

    // ---- 共通: 売上の集計 ----
    const SINCE = 't.timestamp >= DATE_SUB(CURDATE(), INTERVAL ? DAY)'; // 「直近N日」は、今日を含むN日(0時から)

    // 条件(ownerClause: 'AND t.owner_uuid IN (?,?)' など)に合う売上の、合計・日別・売れ筋
    async function salesReport(conn, days, ownerClause = '', ownerParams = []) {
        const base = `FROM mce_transactions t WHERE ${SALE_WHERE} AND ${SINCE} ${ownerClause}`;
        const params = [days - 1, ...ownerParams];
        const [sum] = await conn.query(
            `SELECT COUNT(*) AS sales, COALESCE(SUM(t.amount), 0) AS qty, COALESCE(SUM(t.price_total), 0) AS revenue,
                    COALESCE(SUM(t.tax_amount), 0) AS tax, COALESCE(SUM(t.net_profit), 0) AS net ${base}`, params);
        const dailyRows = await conn.query(
            `SELECT DATE_FORMAT(t.timestamp, '%Y-%m-%d') AS d, COUNT(*) AS sales, SUM(t.amount) AS qty, SUM(t.price_total) AS revenue, SUM(t.net_profit) AS net ${base} GROUP BY d`, params);
        const byDay = new Map(dailyRows.map((r) => [r.d, r]));
        const daily = [];
        const today = new Date();
        for (let i = days - 1; i >= 0; i--) {
            const key = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
            const r = byDay.get(key);
            daily.push({ date: key, sales: r ? Number(r.sales) : 0, qty: r ? r.qty : 0, revenue: r ? r.revenue : 0, net: r ? r.net : 0 });
        }
        const topItems = await conn.query(
            `SELECT t.item_id AS item, COUNT(*) AS sales, SUM(t.amount) AS qty, SUM(t.price_total) AS revenue, SUM(t.net_profit) AS net
               ${base} GROUP BY t.item_id ORDER BY revenue DESC, qty DESC LIMIT 10`, params);
        return {
            summary: { sales: Number(sum.sales), qty: sum.qty, revenue: sum.revenue, tax: sum.tax, net: sum.net },
            daily, top_items: topItems.map((r) => ({ ...r, sales: Number(r.sales) })),
        };
    }

    // ショップ一覧の行に、期間内の売上(オーナー+アイテム+サーバー単位)を付ける SELECT
    const SHOP_SELECT = `
        SELECT s.npc_uuid, s.server_id, s.owner_uuid, b.player_name AS owner_name, s.item_material, s.price, s.stock,
               COALESCE(a.sales, 0) AS sales, COALESCE(a.qty, 0) AS qty, COALESCE(a.revenue, 0) AS revenue,
               COALESCE(a.tax, 0) AS tax, COALESCE(a.net, 0) AS net, a.last_sale
          FROM mce_shops s
          JOIN mce_balances b ON b.uuid = s.owner_uuid
          LEFT JOIN (
              SELECT t.owner_uuid, t.item_id, t.server_id, COUNT(*) AS sales, SUM(t.amount) AS qty, SUM(t.price_total) AS revenue,
                     SUM(t.tax_amount) AS tax, SUM(t.net_profit) AS net, MAX(t.timestamp) AS last_sale
                FROM mce_transactions t WHERE ${SALE_WHERE} AND ${SINCE}
               GROUP BY t.owner_uuid, t.item_id, t.server_id
          ) a ON a.owner_uuid = s.owner_uuid AND a.item_id = s.item_material AND a.server_id = s.server_id`;

    const shopRow = (r) => ({ ...r, sales: Number(r.sales) });

    // ==========================================
    // オーナー向け: 自分のショップ
    // ==========================================
    app.get('/api/shops/mine', requireAuth, handle(async (req, res, conn) => {
        const days = pickDays(req.query.days);
        const uuids = await getOwnedUuids(conn, req.session.webUserId);
        if (uuids.length === 0) {
            return res.json({ days, accounts: [], shops: [], summary: { sales: 0, qty: 0, revenue: 0, tax: 0, net: 0 }, daily: [], top_items: [], recent: [], shop_count: 0, stock_value: 0, out_of_stock: 0 });
        }
        const ph = uuids.map(() => '?').join(',');
        const accounts = await conn.query(`SELECT uuid, player_name AS name FROM mce_balances WHERE uuid IN (${ph})`, uuids);
        const shops = (await conn.query(`${SHOP_SELECT} WHERE s.owner_uuid IN (${ph}) ORDER BY s.server_id, s.item_material`, [days - 1, ...uuids])).map(shopRow);
        const report = await salesReport(conn, days, `AND t.owner_uuid IN (${ph})`, uuids);
        const recent = await conn.query(
            `SELECT t.id, t.timestamp, t.server_id, t.item_id, t.amount, t.price_total, t.tax_amount, t.net_profit, bb.player_name AS buyer_name, ob.player_name AS owner_name
               FROM mce_transactions t
               LEFT JOIN mce_balances bb ON bb.uuid = t.buyer_uuid LEFT JOIN mce_balances ob ON ob.uuid = t.owner_uuid
              WHERE ${SALE_WHERE} AND t.owner_uuid IN (${ph}) ORDER BY t.timestamp DESC, t.id DESC LIMIT 20`, uuids);
        res.json({
            days, accounts, shops, ...report, recent,
            shop_count: shops.length,
            stock_value: shops.reduce((a, s) => a + BigInt(s.price) * BigInt(s.stock), 0n),
            out_of_stock: shops.filter((s) => s.stock <= 0).length,
        });
    }));

    // ==========================================
    // 管理者(政府): 全ショップ
    // ==========================================
    function listWhere(q) {
        const conds = [];
        const params = [];
        if (q.server_id) { conds.push('s.server_id = ?'); params.push(String(q.server_id).slice(0, 20)); }
        if (q.item) { conds.push('s.item_material = ?'); params.push(String(q.item).slice(0, 100)); }
        if (q.stock === 'out') conds.push('s.stock <= 0');
        if (q.q) {
            const like = `%${escapeLike(String(q.q).trim().slice(0, 60))}%`;
            conds.push("(b.player_name LIKE ? ESCAPE '\\\\' OR s.item_material LIKE ? ESCAPE '\\\\' OR s.owner_uuid = ?)");
            params.push(like, like, String(q.q).trim());
        }
        return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
    }

    app.get('/api/admin/shops', ...admin, handle(async (req, res, conn) => {
        const days = pickDays(req.query.days);
        const { where, params } = listWhere(req.query);
        const sort = SORTS[req.query.sort] || SORTS.revenue;
        const page = toPage(req.query.page);
        const [tot] = await conn.query(
            `SELECT COUNT(*) AS c, COUNT(DISTINCT s.owner_uuid) AS owners, COALESCE(SUM(s.stock), 0) AS stock_total,
                    COALESCE(SUM(CAST(s.price AS SIGNED) * s.stock), 0) AS stock_value, COALESCE(SUM(s.stock <= 0), 0) AS out_of_stock
               FROM mce_shops s JOIN mce_balances b ON b.uuid = s.owner_uuid ${where}`, params);
        const rows = await conn.query(`${SHOP_SELECT} ${where} ORDER BY ${sort} LIMIT ? OFFSET ?`, [days - 1, ...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
        const servers = await conn.query('SELECT DISTINCT server_id FROM mce_shops ORDER BY server_id');
        res.json({
            days, page, page_size: PAGE_SIZE, total: Number(tot.c), owners: Number(tot.owners), stock_total: tot.stock_total,
            stock_value: tot.stock_value, out_of_stock: Number(tot.out_of_stock), servers: servers.map((r) => r.server_id), shops: rows.map(shopRow),
        });
    }));

    app.get('/api/admin/shops/stats', ...admin, handle(async (req, res, conn) => {
        const days = pickDays(req.query.days);
        const report = await salesReport(conn, days);
        const base = `FROM mce_transactions t WHERE ${SALE_WHERE} AND ${SINCE}`;
        const topOwners = await conn.query(
            `SELECT t.owner_uuid AS uuid, b.player_name AS name, COUNT(*) AS sales, SUM(t.amount) AS qty, SUM(t.price_total) AS revenue, SUM(t.net_profit) AS net
               FROM mce_transactions t JOIN mce_balances b ON b.uuid = t.owner_uuid
              WHERE ${SALE_WHERE} AND ${SINCE} GROUP BY t.owner_uuid, b.player_name ORDER BY revenue DESC LIMIT 10`, [days - 1]);
        const byServer = await conn.query(
            `SELECT t.server_id AS server, COUNT(*) AS sales, SUM(t.price_total) AS revenue, SUM(t.tax_amount) AS tax ${base} GROUP BY t.server_id ORDER BY revenue DESC`, [days - 1]);
        const shopsPerServer = await conn.query('SELECT server_id AS server, COUNT(*) AS shops, COALESCE(SUM(stock <= 0), 0) AS out_of_stock FROM mce_shops GROUP BY server_id');
        const m = new Map(shopsPerServer.map((r) => [r.server, r]));
        const servers = new Map();
        for (const r of byServer) servers.set(r.server, { server: r.server, shops: 0, out_of_stock: 0, sales: Number(r.sales), revenue: r.revenue, tax: r.tax });
        for (const [server, r] of m) {
            const cur = servers.get(server) || { server, sales: 0, revenue: '0', tax: '0' };
            servers.set(server, { ...cur, shops: Number(r.shops), out_of_stock: Number(r.out_of_stock) });
        }
        const [shopTotals] = await conn.query(
            `SELECT COUNT(*) AS shops, COUNT(DISTINCT owner_uuid) AS owners, COALESCE(SUM(stock <= 0), 0) AS out_of_stock,
                    COALESCE(SUM(CAST(price AS SIGNED) * stock), 0) AS stock_value FROM mce_shops`);
        res.json({
            days, ...report,
            shops: Number(shopTotals.shops), owners: Number(shopTotals.owners), out_of_stock: Number(shopTotals.out_of_stock), stock_value: shopTotals.stock_value,
            top_owners: topOwners.map((r) => ({ ...r, sales: Number(r.sales) })),
            servers: [...servers.values()].sort((a, b) => (BigInt(b.revenue) > BigInt(a.revenue) ? 1 : -1)),
        });
    }));

    app.get('/api/admin/shops/export.csv', ...admin, handle(async (req, res, conn) => {
        const days = pickDays(req.query.days);
        const { where, params } = listWhere(req.query);
        const sort = SORTS[req.query.sort] || SORTS.revenue;
        const rows = await conn.query(`${SHOP_SELECT} ${where} ORDER BY ${sort} LIMIT ?`, [days - 1, ...params, CSV_MAX_ROWS]);
        const header = ['サーバー', 'オーナー', 'オーナーUUID', 'アイテム', '価格', '在庫', `販売回数(直近${days}日)`, '販売個数', '売上', '税', '手取り', '最終販売'];
        const body = '﻿' + [header, ...rows.map((r) => [r.server_id, r.owner_name, r.owner_uuid, r.item_material, r.price, r.stock, r.sales, r.qty, r.revenue, r.tax, r.net, r.last_sale])]
            .map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
        res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="shops.csv"' });
        res.send(body);
    }));
}

module.exports = { registerShopRoutes, SALE_WHERE };
