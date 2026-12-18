// 管理画面向けの API: 政府(台帳・収支・入出金/給付)と、建築ポイントの付与実績。
// server.js から registerAdminRoutes(app, deps) で登録する。すべて requireAuth + requireAdmin で保護する。
//
// 政府台帳(mce_government_ledger)の金額は常に正の値で、入金か出金かは type で決まる。
// 種類を増やしたら LEDGER_TYPES に足すこと(Java側: GovernmentManager / BuildRewardManager / EconomyManager)。

const crypto = require('crypto');

const LEDGER_TYPES = [
    { type: 'TAX_IN', label: '税収', direction: 'in' },
    { type: 'PET_SHOP_IN', label: 'ペットショップ収入', direction: 'in' },
    { type: 'FUND_ADD', label: '資金追加', direction: 'in' },
    { type: 'TRANSFER_IN', label: '個人からの送金', direction: 'in' },
    { type: 'FUND_WITHDRAW', label: '資金の引き出し', direction: 'out' },
    { type: 'FUND_DISTRIBUTE', label: '給付', direction: 'out' },
    { type: 'BUILD_REWARD', label: '建築ポイント付与', direction: 'out' },
];
const TYPE_META = new Map(LEDGER_TYPES.map((t) => [t.type, t]));
const labelOf = (type) => TYPE_META.get(type)?.label || type;
const directionOf = (type) => TYPE_META.get(type)?.direction || 'other';

const PAGE_SIZE = 50;
const CSV_MAX_ROWS = 50000;
const MAX_AMOUNT = 1_000_000_000_000n; // 1兆。桁間違いの入力を弾く

// 利用者に見せてよいエラー(それ以外は sendServerError で汎用メッセージにする)
class UserError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

// ---- 入力のパース ----

// 'YYYY-MM-DD' または 'YYYY-MM-DD HH:MM[:SS]' / 'YYYY-MM-DDTHH:MM' を受け付ける。
// from は「その時刻以降」、to は日付だけなら「その日の終わりまで」(翌日0時未満)にする。
function parseRangeBound(value, isEnd) {
    if (value === undefined || value === null || value === '') return null;
    const m = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) throw new UserError('日付の形式が正しくありません(例: 2026-08-01)');
    if (m[2] === undefined) {
        return isEnd ? { sql: '<', value: `${m[1]} 00:00:00`, nextDay: true } : { sql: '>=', value: `${m[1]} 00:00:00` };
    }
    const value2 = `${m[1]} ${m[2]}:${m[3]}:${m[4] || '00'}`;
    return isEnd ? { sql: '<=', value: value2 } : { sql: '>=', value: value2 };
}

function addCondition(conds, params, column, bound) {
    if (!bound) return;
    if (bound.nextDay) {
        conds.push(`${column} < DATE_ADD(?, INTERVAL 1 DAY)`);
    } else {
        conds.push(`${column} ${bound.sql} ?`);
    }
    params.push(bound.value);
}

const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&');

const toPage = (value) => {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n >= 1 ? Math.min(n, 100000) : 1;
};

// ---- CSV ----
// 先頭が = + - @ のセルは、表計算ソフトで数式として実行されないよう ' を前置する。
const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : v instanceof Date ? formatDateTime(v) : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const pad2 = (n) => String(n).padStart(2, '0');
const formatDateTime = (d) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
const csvBody = (header, rows) => '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

function registerAdminRoutes(app, deps) {
    const { pool, requireAuth, requireAdmin, sendServerError, parseAmount, createLimiter, GOV_UUID } = deps;
    const admin = [requireAuth, requireAdmin];
    const fundsLimiter = createLimiter(10 * 60 * 1000, 20);

    const handle = (fn) => async (req, res) => {
        let conn;
        try {
            conn = await pool.getConnection();
            await fn(req, res, conn);
        } catch (err) {
            if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
            sendServerError(res, err);
        } finally {
            if (conn) conn.release();
        }
    };

    // ==========================================
    // 政府: 概要・収支・台帳
    // ==========================================

    // 残高と、直近30日の収入・支出
    app.get('/api/admin/government/overview', ...admin, handle(async (req, res, conn) => {
        const gov = await conn.query('SELECT player_name, balance FROM mce_balances WHERE uuid = ?', [GOV_UUID]);
        const sums = await conn.query(
            'SELECT type, COALESCE(SUM(amount), 0) AS total FROM mce_government_ledger WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 30 DAY) GROUP BY type');
        let income = 0n;
        let outflow = 0n;
        for (const r of sums) {
            const dir = directionOf(r.type);
            if (dir === 'in') income += BigInt(r.total);
            else if (dir === 'out') outflow += BigInt(r.total);
        }
        res.json({
            exists: gov.length > 0,
            balance: gov.length ? gov[0].balance : 0,
            income_30d: income,
            outflow_30d: outflow,
        });
    }));

    // 日別の収入/支出と、種類別の内訳
    app.get('/api/admin/government/stats', ...admin, handle(async (req, res, conn) => {
        const days = [7, 30, 90].includes(parseInt(req.query.days, 10)) ? parseInt(req.query.days, 10) : 30;
        const rows = await conn.query(
            `SELECT DATE_FORMAT(timestamp, '%Y-%m-%d') AS d, type, SUM(amount) AS total
               FROM mce_government_ledger
              WHERE timestamp >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
              GROUP BY d, type`, [days - 1]);
        const daily = new Map();
        const byType = new Map();
        for (const r of rows) {
            const dir = directionOf(r.type);
            const total = BigInt(r.total);
            if (!daily.has(r.d)) daily.set(r.d, { date: r.d, income: 0n, outflow: 0n });
            const day = daily.get(r.d);
            if (dir === 'in') day.income += total;
            else if (dir === 'out') day.outflow += total;
            byType.set(r.type, (byType.get(r.type) || 0n) + total);
        }
        // 取引が無い日も0で埋める(グラフの横軸が連続になるように)
        const series = [];
        const today = new Date();
        for (let i = days - 1; i >= 0; i--) {
            const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
            const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
            series.push(daily.get(key) || { date: key, income: 0n, outflow: 0n });
        }
        res.json({
            days,
            series,
            breakdown: [...byType.entries()]
                .map(([type, total]) => ({ type, label: labelOf(type), direction: directionOf(type), total }))
                .sort((a, b) => (a.total < b.total ? 1 : -1)),
        });
    }));

    // 台帳の検索(種類・期間・キーワード・ページ送り)
    const buildLedgerQuery = (query) => {
        const conds = [];
        const params = [];
        if (query.type) {
            if (!/^[A-Z_]{1,32}$/.test(query.type)) throw new UserError('種類の指定が正しくありません');
            conds.push('type = ?');
            params.push(query.type);
        } else if (query.direction === 'in' || query.direction === 'out') {
            const types = LEDGER_TYPES.filter((t) => t.direction === query.direction).map((t) => t.type);
            conds.push(`type IN (${types.map(() => '?').join(',')})`);
            params.push(...types);
        }
        addCondition(conds, params, 'timestamp', parseRangeBound(query.from, false));
        addCondition(conds, params, 'timestamp', parseRangeBound(query.to, true));
        if (query.q) {
            const q = String(query.q).trim().slice(0, 100);
            if (q) {
                conds.push("description LIKE ? ESCAPE '\\\\'");
                params.push(`%${escapeLike(q)}%`);
            }
        }
        return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
    };

    app.get('/api/admin/government/ledger/search', ...admin, handle(async (req, res, conn) => {
        const { where, params } = buildLedgerQuery(req.query);
        const page = toPage(req.query.page);
        const total = Number((await conn.query(`SELECT COUNT(*) AS c FROM mce_government_ledger ${where}`, params))[0].c);
        const sums = await conn.query(
            `SELECT type, SUM(amount) AS total FROM mce_government_ledger ${where} GROUP BY type`, params);
        let income = 0n;
        let outflow = 0n;
        for (const r of sums) {
            const dir = directionOf(r.type);
            if (dir === 'in') income += BigInt(r.total);
            else if (dir === 'out') outflow += BigInt(r.total);
        }
        const rows = await conn.query(
            `SELECT id, timestamp, type, amount, description FROM mce_government_ledger ${where}
              ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?`, [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
        res.json({
            page,
            page_size: PAGE_SIZE,
            total,
            income,
            outflow,
            types: LEDGER_TYPES,
            rows: rows.map((r) => ({ ...r, label: labelOf(r.type), direction: directionOf(r.type) })),
        });
    }));

    app.get('/api/admin/government/ledger/export.csv', ...admin, handle(async (req, res, conn) => {
        const { where, params } = buildLedgerQuery(req.query);
        const rows = await conn.query(
            `SELECT id, timestamp, type, amount, description FROM mce_government_ledger ${where}
              ORDER BY timestamp DESC, id DESC LIMIT ?`, [...params, CSV_MAX_ROWS]);
        const body = csvBody(
            ['ID', '日時', '種類', '種類名', '入出金', '金額', '説明'],
            rows.map((r) => [r.id, r.timestamp, r.type, labelOf(r.type), directionOf(r.type) === 'in' ? '入金' : directionOf(r.type) === 'out' ? '出金' : '', r.amount, r.description]));
        res.set({
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="government-ledger.csv"',
        });
        res.send(body);
    }));

    // ==========================================
    // 政府: 入金(資金追加)・出金・給付
    // ==========================================
    // ゲーム内 /mcgovernment の add / withdraw / distribute と同じ記帳をする(台帳の type も同じ)。
    // 政府口座の行を FOR UPDATE でロックして、残高チェックと更新の間に他の処理が割り込まないようにする。
    app.post('/api/admin/government/funds', ...admin, fundsLimiter, handle(async (req, res, conn) => {
        const { action, reason, to_player: toPlayer } = req.body || {};
        const amount = parseAmount(req.body && req.body.amount);
        if (!['add', 'withdraw', 'distribute'].includes(action)) throw new UserError('操作の種類が正しくありません');
        if (amount === null || amount <= 0n) throw new UserError('金額は1以上の整数で指定してください');
        if (amount > MAX_AMOUNT) throw new UserError('金額が大きすぎます(上限は1兆です)');
        const note = String(reason || '').trim();
        if (note.length === 0) throw new UserError('理由を入力してください');
        if (note.length > 100) throw new UserError('理由は100文字以内で入力してください');

        const adminRow = await conn.query('SELECT email FROM web_users WHERE id = ?', [req.session.webUserId]);
        const by = adminRow.length ? adminRow[0].email : `user#${req.session.webUserId}`;
        const description = (head) => `${head}${note} [Web: ${by}]`;

        await conn.beginTransaction();
        try {
            const gov = await conn.query('SELECT balance FROM mce_balances WHERE uuid = ? FOR UPDATE', [GOV_UUID]);
            if (gov.length === 0) throw new UserError('政府口座が見つかりません。Minecraft サーバーを一度起動してください');
            const balance = BigInt(gov[0].balance);

            let message;
            if (action === 'add') {
                await conn.query('UPDATE mce_balances SET balance = balance + ? WHERE uuid = ?', [amount, GOV_UUID]);
                await conn.query("INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'FUND_ADD', ?, ?)", [amount, description('')]);
                message = `政府口座に ${amount} を追加しました`;
            } else if (action === 'withdraw') {
                if (balance < amount) throw new UserError('政府口座の残高が不足しています');
                await conn.query('UPDATE mce_balances SET balance = balance - ? WHERE uuid = ?', [amount, GOV_UUID]);
                await conn.query("INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'FUND_WITHDRAW', ?, ?)", [amount, description('')]);
                message = `政府口座から ${amount} を引き出しました`;
            } else {
                const target = String(toPlayer || '').trim();
                if (!target) throw new UserError('給付先のプレイヤー名またはUUIDを入力してください');
                // 送金(/api/wallet/send)と同じく、削除済みの法人口座は給付先にしない。政府口座自身も除く。
                const to = await conn.query(
                    `SELECT b.uuid, b.player_name
                       FROM mce_balances b
                       LEFT JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid
                      WHERE (b.player_name = ? OR b.uuid = ?) AND b.uuid != ? AND (c.minecraft_uuid IS NULL OR c.deleted_at IS NULL)
                      FOR UPDATE`, [target, target, GOV_UUID]);
                if (to.length === 0) throw new UserError('給付先のプレイヤーが見つかりませんでした');
                if (to.length > 1) throw new UserError('同じ名前のアカウントが複数あります。UUIDで指定してください');
                if (balance < amount) throw new UserError('政府口座の残高が不足しています');
                await conn.query('UPDATE mce_balances SET balance = balance - ? WHERE uuid = ?', [amount, GOV_UUID]);
                await conn.query('UPDATE mce_balances SET balance = balance + ? WHERE uuid = ?', [amount, to[0].uuid]);
                await conn.query("INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'FUND_DISTRIBUTE', ?, ?)", [amount, description(`To: ${to[0].player_name} - `)]);
                message = `${to[0].player_name} さんに ${amount} を給付しました`;
            }
            await conn.commit();
            console.log(`[Government] ${action} amount=${amount} by=${by} reason=${note}`);
            res.json({ success: true, message });
        } catch (err) {
            await conn.rollback().catch(() => {});
            throw err;
        }
    }));

    // ==========================================
    // 政府: 一括給付(複数プレイヤー / 全員へ同額)
    // ==========================================
    // 「下見」(書き込みなし)で全行を検証し、「実行」は1つのトランザクションで、全部成功するか何もしないか。
    // 実行は下見と同じ入力を受け取り、サーバー側で検証し直す(クライアントの検証結果は信用しない)。
    // 下見のときの件数・合計(expected_*)と食い違っていたら、状況が変わったとみなして実行しない。
    const bulkLimiter = createLimiter(10 * 60 * 1000, 10);
    const BULK_MAX_ROWS = 500;    // リスト指定の最大行数
    const BULK_ALL_MAX = 5000;    // 全員モードの最大人数

    // 入力を検証して、給付計画(行ごとの結果・件数・合計)を作る。lock=true なら受取人の行をロックする(実行時)。
    async function buildBulkPlan(conn, body, lock) {
        const mode = body && body.mode;
        if (mode !== 'list' && mode !== 'all') throw new UserError('モードが正しくありません');
        const common = String((body && body.reason) || '').trim();
        if (!common) throw new UserError('共通の理由を入力してください');
        if (common.length > 100) throw new UserError('理由は100文字以内で入力してください');
        const commonAmount = parseAmount(body && body.amount);
        const forUpdate = lock ? ' FOR UPDATE' : '';
        const notDeletedCorp = '(c.minecraft_uuid IS NULL OR c.deleted_at IS NULL)';
        const items = [];

        if (mode === 'all') {
            if (commonAmount === null || commonAmount <= 0n) throw new UserError('金額は1以上の整数で指定してください');
            if (commonAmount > MAX_AMOUNT) throw new UserError('金額が大きすぎます(上限は1人あたり1兆です)');
            // 法人口座は「プレイヤー」ではないので全員モードでは除く(政府口座も除く)
            const all = await conn.query(
                `SELECT b.uuid, b.player_name FROM mce_balances b
                   LEFT JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid
                  WHERE b.uuid != ? AND c.minecraft_uuid IS NULL ORDER BY b.player_name${forUpdate}`, [GOV_UUID]);
            if (all.length === 0) throw new UserError('給付できるプレイヤーがいません');
            if (all.length > BULK_ALL_MAX) throw new UserError(`対象が多すぎます(${all.length}人。上限は${BULK_ALL_MAX}人)`);
            all.forEach((r, i) => items.push({ index: i + 1, input: r.player_name, uuid: r.uuid, name: r.player_name, amount: commonAmount, reason: common }));
        } else {
            const rows = body.rows;
            if (!Array.isArray(rows) || rows.length === 0) throw new UserError('給付先のリストが空です');
            if (rows.length > BULK_MAX_ROWS) throw new UserError(`行が多すぎます(${rows.length}行。上限は${BULK_MAX_ROWS}行)`);
            const keys = new Set();
            for (const r of rows) {
                const k = String((r && r.to) || '').trim().toLowerCase();
                if (k) keys.add(k);
            }
            const list = [...keys];
            const byKey = new Map(); // 小文字の名前/UUID -> 該当アカウントの配列
            if (list.length > 0) {
                const ph = list.map(() => '?').join(',');
                const found = await conn.query(
                    `SELECT b.uuid, b.player_name FROM mce_balances b
                       LEFT JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid
                      WHERE b.uuid != ? AND ${notDeletedCorp} AND (b.player_name IN (${ph}) OR b.uuid IN (${ph}))${forUpdate}`,
                    [GOV_UUID, ...list, ...list]);
                for (const f of found) {
                    for (const key of new Set([String(f.player_name).toLowerCase(), String(f.uuid).toLowerCase()])) {
                        if (!byKey.has(key)) byKey.set(key, []);
                        if (!byKey.get(key).some((x) => x.uuid === f.uuid)) byKey.get(key).push(f);
                    }
                }
            }
            const seen = new Set();
            rows.forEach((r, i) => {
                const input = String((r && r.to) || '').trim();
                const item = { index: i + 1, input, uuid: null, name: null, amount: null, reason: String((r && r.reason) || '').trim() || common };
                const amt = parseAmount(r && r.amount !== undefined && r.amount !== '' ? r.amount : body.amount);
                if (!input) item.error = '給付先が空です';
                else if (amt === null || amt <= 0n) item.error = '金額は1以上の整数で指定してください';
                else if (amt > MAX_AMOUNT) item.error = '金額が大きすぎます(上限は1人あたり1兆です)';
                else if (item.reason.length > 100) item.error = '理由は100文字以内にしてください';
                else {
                    item.amount = amt;
                    const hit = byKey.get(input.toLowerCase()) || [];
                    if (hit.length === 0) item.error = 'プレイヤーが見つかりません';
                    else if (hit.length > 1) item.error = '同じ名前のアカウントが複数あります(UUIDで指定してください)';
                    else if (seen.has(hit[0].uuid)) item.error = '同じプレイヤーが重複しています';
                    else {
                        item.uuid = hit[0].uuid;
                        item.name = hit[0].player_name;
                        seen.add(item.uuid);
                    }
                }
                items.push(item);
            });
        }

        let total = 0n;
        for (const it of items) if (!it.error && it.amount !== null) total += it.amount;
        const gov = await conn.query(`SELECT balance FROM mce_balances WHERE uuid = ?${forUpdate}`, [GOV_UUID]);
        if (gov.length === 0) throw new UserError('政府口座が見つかりません。Minecraft サーバーを一度起動してください');
        const balance = BigInt(gov[0].balance);
        const errors = items.filter((i) => i.error);
        return {
            mode, items, total, count: items.length, errors, balance,
            shortfall: total > balance, after: balance - total, ok: errors.length === 0 && total <= balance && total > 0n,
        };
    }

    const planView = (plan) => ({
        mode: plan.mode, ok: plan.ok, count: plan.count, total: plan.total, balance: plan.balance, after: plan.after,
        shortfall: plan.shortfall, error_count: plan.errors.length,
        // 画面に返す行数は絞る(全員モードは数千行になりうる)。件数・合計は全体の値
        items: (plan.mode === 'all' ? plan.items.slice(0, 20) : plan.items).map((i) => ({
            index: i.index, input: i.input, name: i.name, uuid: i.uuid, amount: i.amount, reason: i.reason, error: i.error || null,
        })),
        truncated: plan.mode === 'all' && plan.items.length > 20,
    });

    app.post('/api/admin/government/bulk/preview', ...admin, handle(async (req, res, conn) => {
        res.json(planView(await buildBulkPlan(conn, req.body, false)));
    }));

    app.post('/api/admin/government/bulk/execute', ...admin, bulkLimiter, handle(async (req, res, conn) => {
        const adminRow = await conn.query('SELECT email FROM web_users WHERE id = ?', [req.session.webUserId]);
        const by = adminRow.length ? adminRow[0].email : `user#${req.session.webUserId}`;
        const batchId = crypto.randomBytes(3).toString('hex');

        await conn.beginTransaction();
        try {
            // 政府口座を先にロックして、同時に実行された一括給付・入出金と直列にする
            await conn.query('SELECT balance FROM mce_balances WHERE uuid = ? FOR UPDATE', [GOV_UUID]);
            const plan = await buildBulkPlan(conn, req.body, true);
            if (plan.errors.length > 0) {
                const sample = plan.errors.slice(0, 3).map((e) => `${e.index}行目 ${e.input}: ${e.error}`).join(' / ');
                throw new UserError(`問題のある行が ${plan.errors.length} 件あるため、実行しませんでした(${sample})`);
            }
            if (plan.total > plan.balance) throw new UserError(`政府口座の残高が不足しています(必要 ${plan.total} / 残高 ${plan.balance})`);
            if (plan.total <= 0n) throw new UserError('給付する金額がありません');
            const b = req.body || {};
            if (String(b.expected_total ?? '') !== String(plan.total) || Number(b.expected_count) !== plan.count) {
                throw new UserError('下見のあとで状況が変わりました(対象や金額が一致しません)。もう一度「下見」から行ってください', 409);
            }

            await conn.query('UPDATE mce_balances SET balance = balance - ? WHERE uuid = ?', [plan.total, GOV_UUID]);
            await conn.batch('UPDATE mce_balances SET balance = balance + ? WHERE uuid = ?', plan.items.map((i) => [i.amount, i.uuid]));
            await conn.batch(
                "INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'FUND_DISTRIBUTE', ?, ?)",
                plan.items.map((i) => [i.amount, `To: ${i.name} - ${i.reason} [Web一括 #${batchId}: ${by}]`]));
            await conn.commit();
            console.log(`[Government] bulk ${plan.mode} #${batchId} count=${plan.count} total=${plan.total} by=${by}`);
            res.json({ success: true, batch_id: batchId, count: plan.count, total: plan.total, message: `${plan.count} 人に、合計 ${plan.total} を給付しました` });
        } catch (err) {
            await conn.rollback().catch(() => {});
            throw err;
        }
    }));

    // ==========================================
    // 建築ポイント: 付与実績
    // ==========================================
    const buildRewardQuery = (query) => {
        const conds = [];
        const params = [];
        if (query.server_id) {
            const sid = String(query.server_id).slice(0, 20);
            conds.push('server_id = ?');
            params.push(sid);
        }
        addCondition(conds, params, 'period_start', parseRangeBound(query.from, false));
        addCondition(conds, params, 'period_start', parseRangeBound(query.to, true));
        if (query.q) {
            const q = String(query.q).trim().slice(0, 50);
            if (q) {
                conds.push("player_name LIKE ? ESCAPE '\\\\'");
                params.push(`%${escapeLike(q)}%`);
            }
        }
        return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
    };

    app.get('/api/admin/build/rewards', ...admin, handle(async (req, res, conn) => {
        const { where, params } = buildRewardQuery(req.query);
        const page = toPage(req.query.page);
        const agg = (await conn.query(
            `SELECT COUNT(*) AS c, COUNT(DISTINCT minecraft_uuid) AS players, COALESCE(SUM(points_granted), 0) AS points
               FROM mce_build_rewards ${where}`, params))[0];
        const rows = await conn.query(
            `SELECT id, server_id, period_start, period_end, minecraft_uuid, player_name, blocks_placed, blocks_broken, score, points_granted
               FROM mce_build_rewards ${where} ORDER BY period_start DESC, points_granted DESC, id DESC LIMIT ? OFFSET ?`,
            [...params, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
        const servers = await conn.query('SELECT DISTINCT server_id FROM mce_build_rewards ORDER BY server_id');
        res.json({
            page,
            page_size: PAGE_SIZE,
            total: Number(agg.c),
            players: Number(agg.players),
            points: agg.points,
            servers: servers.map((s) => s.server_id),
            rows,
        });
    }));

    app.get('/api/admin/build/rewards/export.csv', ...admin, handle(async (req, res, conn) => {
        const { where, params } = buildRewardQuery(req.query);
        const rows = await conn.query(
            `SELECT server_id, period_start, period_end, minecraft_uuid, player_name, blocks_placed, blocks_broken, score, points_granted
               FROM mce_build_rewards ${where} ORDER BY period_start DESC, points_granted DESC LIMIT ?`, [...params, CSV_MAX_ROWS]);
        const body = csvBody(
            ['サーバー', '期間開始', '期間終了', 'UUID', 'プレイヤー', '設置', '破壊', 'スコア', '付与ポイント'],
            rows.map((r) => [r.server_id, r.period_start, r.period_end, r.minecraft_uuid, r.player_name, r.blocks_placed, r.blocks_broken, r.score, r.points_granted]));
        res.set({
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="build-rewards.csv"',
        });
        res.send(body);
    }));
}

module.exports = { registerAdminRoutes, LEDGER_TYPES };
