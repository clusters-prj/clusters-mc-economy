// 全サーバー(Minecraft)・Web共通の設定。共有DBの mce_settings テーブルに保存し、
// 管理画面 (/admin/settings) から編集する。
//
//  - 設定の「定義」(キー・型・既定値・説明)はこのファイルの SCHEMA が唯一の一覧。
//  - Minecraft 側 (MCEconomy) は、同じキー(config.yml と同じドット記法)で mce_settings を読み、
//    config.yml の値を上書きする(30秒ごと、/mce reload 時も)。
//  - DB接続情報・SMTP・セッション鍵・管理者メールなど、秘密/サーバーごとに異なる設定は含めない
//    (各自の .env / config.yml に残す)。
//  - 既定値は MCEconomy の config.yml と揃えること。
const pool = require('./db');
const { GROUPS, SCHEMA, SCHEMA_BY_KEY, normalize } = require('./settings-schema'); // 定義と検証(DBに依存しない)

let cache = new Map(); // key -> { value, updated_at, updated_by }
let timer = null;

async function loadCache(conn) {
    const rows = await conn.query('SELECT setting_key, setting_value, updated_at, updated_by FROM mce_settings');
    const next = new Map();
    for (const r of rows) next.set(r.setting_key, { value: r.setting_value, updated_at: r.updated_at, updated_by: r.updated_by });
    cache = next;
}

// テーブル作成(Java側 DatabaseManager と同一定義) → 既定値の投入(未登録キーのみ) → キャッシュ読み込み
async function init() {
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query(`
            CREATE TABLE IF NOT EXISTS mce_settings (
                setting_key VARCHAR(100) PRIMARY KEY,
                setting_value TEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                updated_by VARCHAR(255) NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        for (const def of SCHEMA) {
            await conn.query('INSERT IGNORE INTO mce_settings (setting_key, setting_value) VALUES (?, ?)', [def.key, def.default]);
        }
        await loadCache(conn);
        console.log(`[Init] mce_settings: ${SCHEMA.length} 件の設定を読み込みました`);
    } finally {
        if (conn) conn.release();
    }
    if (!timer) {
        timer = setInterval(async () => {
            let c;
            try { c = await pool.getConnection(); await loadCache(c); }
            catch (err) { console.error('[Settings] 再読み込みに失敗しました:', err.message); }
            finally { if (c) c.release(); }
        }, 30 * 1000);
        timer.unref();
    }
}

// 現在値(文字列)。DB未取得・未登録なら既定値。
function get(key) {
    const def = SCHEMA_BY_KEY.get(key);
    if (!def) throw new Error(`未定義の設定キーです: ${key}`);
    const hit = cache.get(key);
    return hit ? hit.value : def.default;
}

// 管理画面向け: グループごとの定義＋現在値
function describeAll() {
    return GROUPS.map((g) => ({
        id: g.id,
        label: g.label,
        items: SCHEMA.filter((s) => s.group === g.id).map((s) => {
            const hit = cache.get(s.key);
            return {
                key: s.key, label: s.label, description: s.description || '', type: s.type,
                options: s.options || null, min: s.min ?? null, max: s.max ?? null,
                default: s.default, apply: s.apply || 'live',
                value: hit ? hit.value : s.default,
                updated_at: hit ? hit.updated_at : null, updated_by: hit ? hit.updated_by : null
            };
        })
    }));
}

// 複数の設定を一括保存。1つでも不正なら何も保存しない。
async function setMany(values, updatedBy) {
    const entries = [];
    for (const [key, input] of Object.entries(values || {})) {
        const def = SCHEMA_BY_KEY.get(key);
        if (!def) throw new Error(`未定義の設定キーです: ${key}`);
        const normalized = normalize(def, input);
        if (normalized !== get(key)) entries.push([key, normalized]);
    }
    if (entries.length === 0) return [];
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();
        for (const [key, value] of entries) {
            await conn.query(
                'INSERT INTO mce_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)',
                [key, value, updatedBy]
            );
        }
        await conn.commit();
        await loadCache(conn);
    } catch (err) {
        if (conn) await conn.rollback().catch(() => {});
        throw err;
    } finally {
        if (conn) conn.release();
    }
    return entries.map(([key]) => key);
}

module.exports = { init, get, describeAll, setMany, SCHEMA };
