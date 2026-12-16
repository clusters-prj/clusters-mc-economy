// 管理API(admin-routes.js)のテスト用: 認証を差し替えた小さなExpressアプリと、毎回同じ初期データ。
const express = require('express');
const rateLimit = require('express-rate-limit');
const { registerAdminRoutes } = require('../admin-routes');
const { registerShopRoutes } = require('../shop-routes');
const { getOwnedUuids } = require('../accounts');
const { createPool, GOV } = require('./helpers');

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
const U3 = '33333333-3333-3333-3333-333333333333';
const CORP_ACTIVE = '44444444-4444-4444-4444-444444444444';
const CORP_DELETED = '55555555-5555-5555-5555-555555555555';

const parseAmount = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const t = String(v).trim();
    if (!/^-?\d+$/.test(t)) return null;
    try { return BigInt(t); } catch { return null; }
};

async function start() {
    const pool = createPool();
    const state = { admin: true, userId: 1 }; // userId: いまログインしているWebユーザー(テストごとに切り替える)
    const app = express();
    app.use(express.json());
    const requireAuth = (req, res, next) => { req.session = { webUserId: state.userId }; next(); };
    const requireAdmin = (req, res, next) => (state.admin ? next() : res.status(403).json({ error: '管理者権限が必要です' }));
    const sendServerError = (res, err) => { console.error('[test server error]', err); res.status(500).json({ error: 'server error' }); };
    registerShopRoutes(app, { pool, requireAuth, requireAdmin, sendServerError, getOwnedUuids });
    registerAdminRoutes(app, {
        pool, requireAuth, requireAdmin, sendServerError,
        parseAmount,
        // 本番と同じ関数でレート制限をかけるが、テストでは上限を大きくする(上限そのものはここでは検証しない)
        createLimiter: (windowMs, limit) => rateLimit({ windowMs, limit: limit * 100, validate: false }),
        GOV_UUID: GOV,
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, body) => {
        const res = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
        const text = await res.text();
        let json; try { json = JSON.parse(text); } catch { json = text; }
        return { status: res.status, json, text, headers: res.headers };
    };
    return {
        pool, state, base,
        get: (p) => call('GET', p),
        post: (p, b) => call('POST', p, b),
        raw: (p) => fetch(base + p),
        close: async () => { await new Promise((r) => server.close(r)); await pool.end(); },
    };
}

/** 毎回同じ初期データにする */
async function seed(pool) {
    const c = await pool.getConnection();
    try {
        await c.query('SET FOREIGN_KEY_CHECKS = 0');
        for (const t of ['mce_balances', 'mce_government_ledger', 'mce_build_rewards', 'mce_shops', 'mce_transactions', 'account_links', 'web_users', 'corporate_accounts']) await c.query(`TRUNCATE TABLE ${t}`);
        await c.query('SET FOREIGN_KEY_CHECKS = 1');
        await c.query("INSERT INTO web_users (email, password_hash) VALUES ('admin@example.com', 'x')");
        await c.query(
            `INSERT INTO mce_balances (uuid, player_name, balance) VALUES
               (?, 'GOVERNMENT', 1000000), (?, 'Taro', 500), (?, 'Hanako', 700), (?, 'Jiro', 0), (?, 'ActiveCorp', 900), (?, 'DeadCorp', 900)`,
            [GOV, U1, U2, U3, CORP_ACTIVE, CORP_DELETED]);
        await c.query("INSERT INTO corporate_accounts (minecraft_uuid, owner_web_user_id, name, deleted_at) VALUES (?, 1, 'ActiveCorp', NULL), (?, 1, 'DeadCorp', NOW())", [CORP_ACTIVE, CORP_DELETED]);
    } finally {
        c.release();
    }
}

const balance = async (pool, uuid) => BigInt((await pool.query('SELECT balance FROM mce_balances WHERE uuid = ?', [uuid]))[0].balance);
const ledger = (pool, where = '1=1') => pool.query(`SELECT id, type, amount, description FROM mce_government_ledger WHERE ${where} ORDER BY id`);

module.exports = { start, seed, balance, ledger, U1, U2, U3, CORP_ACTIVE, CORP_DELETED, GOV };
