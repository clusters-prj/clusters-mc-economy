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

const GROUPS = [
    { id: 'currency', label: '通貨' },
    { id: 'economy', label: '経済・税' },
    { id: 'login_bonus', label: 'ログインボーナス' },
    { id: 'build_reward', label: '建築ポイント' },
    { id: 'shop', label: 'ショップ' },
    { id: 'account_link', label: 'アカウント連携' },
    { id: 'web', label: 'Webサイト' },
    { id: 'messages', label: 'ゲーム内メッセージ' }
];

// apply: 'live' = 保存後すぐ(最大30秒)反映 / 'restart' = Minecraftサーバーの再起動で反映
const SCHEMA = [
    { key: 'currency.symbol', group: 'currency', label: '通貨記号', description: 'ゲーム内の金額表示に付く記号', type: 'string', default: '¥', max: 8 },
    { key: 'currency.name', group: 'currency', label: '通貨単位', description: 'Web画面の「価格（○○）」などに表示される通貨の名前', type: 'string', default: '円', max: 20 },

    { key: 'economy.tax_rate', group: 'economy', label: '税率(%)', description: 'ショップ・マーケットプレイスの取引にかかる税。小数第2位まで', type: 'number', default: '10.0', min: 0, max: 100 },
    { key: 'economy.rounding_method', group: 'economy', label: '税の丸め方', description: 'HALF_UP=四捨五入 / DOWN=切り捨て', type: 'enum', options: ['HALF_UP', 'DOWN'], default: 'HALF_UP' },
    { key: 'economy.starting_balance', group: 'economy', label: '初期残高', description: '新規プレイヤーの最初の所持金', type: 'int', default: '1000', min: 0 },
    { key: 'economy.allow_negative', group: 'economy', label: 'マイナス残高を許可', description: '', type: 'bool', default: 'false' },

    { key: 'login_bonus.enabled', group: 'login_bonus', label: '有効', description: '', type: 'bool', default: 'true' },
    { key: 'login_bonus.amount', group: 'login_bonus', label: '付与額', description: '', type: 'int', default: '500', min: 0 },
    { key: 'login_bonus.cooldown_hours', group: 'login_bonus', label: '再付与までの時間', description: '時間', type: 'int', default: '24', min: 1 },

    { key: 'build_reward.enabled', group: 'build_reward', label: '有効', description: 'CoreProtect の建築ログに応じてポイントを付与する', type: 'bool', default: 'true' },
    { key: 'build_reward.interval_hours', group: 'build_reward', label: '集計間隔', description: '時間(1〜24)', type: 'int', default: '3', min: 1, max: 24 },
    { key: 'build_reward.points_per_block', group: 'build_reward', label: '1ブロックあたりのポイント', description: '', type: 'int', default: '1', min: 0 },
    { key: 'build_reward.subtract_breaks', group: 'build_reward', label: '破壊した分を差し引く', description: '', type: 'bool', default: 'true' },
    { key: 'build_reward.min_blocks', group: 'build_reward', label: '付与に必要な最小ブロック数', description: '', type: 'int', default: '10', min: 0 },
    { key: 'build_reward.max_points_per_period', group: 'build_reward', label: '1期間・1人あたりの上限', description: '0=無制限', type: 'int', default: '3000', min: 0 },
    { key: 'build_reward.from_government', group: 'build_reward', label: '政府口座から支払う', description: 'オフなら新規発行', type: 'bool', default: 'true' },
    { key: 'build_reward.max_players', group: 'build_reward', label: '1回の集計の最大人数', description: '', type: 'int', default: '500', min: 1 },
    { key: 'build_reward.query_poll_seconds', group: 'build_reward', label: '建築量照会のポーリング間隔', description: '秒。変更はサーバー再起動後に反映', type: 'int', default: '10', min: 1, apply: 'restart' },
    { key: 'build_reward.max_lookup_days', group: 'build_reward', label: '建築量照会の最大遡り日数', description: '', type: 'int', default: '30', min: 1 },

    { key: 'shop.default_stock', group: 'shop', label: '既定の在庫数', description: '', type: 'int', default: '100', min: 0 },

    { key: 'account_link.code_expiry_minutes', group: 'account_link', label: '連携コードの有効時間', description: '分', type: 'int', default: '10', min: 1 },
    { key: 'account_link.link_command', group: 'account_link', label: '連携コマンド', description: '画面の案内「ゲーム内で ○○ を実行」に出す、連携コードを出すコマンド。プラグインの config.yml の commands でコマンド名を変えたら、ここも合わせる(例: /mce link)', type: 'string', default: '/mce link', max: 60 },
    { key: 'account_link.website_url', group: 'account_link', label: 'WebサイトのURL', description: '/mce link の案内に表示される。空欄なら URL は案内に出さない', type: 'url', default: '', allowEmpty: true },

    { key: 'web.glass_ui', group: 'web', label: 'Liquid Glass 版メイン画面を使う', description: 'オンにすると、トップ(/)と /main が Liquid Glass 版になります。オフの間、/glass/ は管理者だけが確認用に開けます。うまく動かないときは /main?classic=1 で従来表示に入れます。サーバーにガラス版が配置されていない間は、オンでも従来表示のままです', type: 'bool', default: 'false' },
    { key: 'web.community_name', group: 'web', label: 'コミュニティサイトの名前', description: 'フッターのリンク表示名', type: 'string', default: 'コミュニティサイト', max: 40 },
    { key: 'web.discord_url', group: 'web', label: 'DiscordのURL', description: '空欄ならフッターにDiscordのリンクを出さない', type: 'url', default: '', allowEmpty: true },
    { key: 'web.community_url', group: 'web', label: 'コミュニティサイトのURL', description: '空欄ならフッターにリンクを出さない', type: 'url', default: '', allowEmpty: true },

    { key: 'messages.prefix', group: 'messages', label: "メッセージ接頭辞", type: 'string', default: "<gray>[<aqua>MCペイシステム<gray>] " },
    { key: 'messages.balance_format', group: 'messages', label: "残高表示", type: 'string', default: "{player} の残高: {symbol}{balance}" },
    { key: 'messages.balance_insufficient', group: 'messages', label: "残高不足", type: 'string', default: "&c残高不足です" },
    { key: 'messages.payment_success', group: 'messages', label: "送金成功", type: 'string', default: "&a{amount}{symbol} を {receiver} に送金しました" },
    { key: 'messages.payment_received', group: 'messages', label: "送金を受け取った", type: 'string', default: "&a{sender} から {amount}{symbol} を受け取りました" },
    { key: 'messages.purchase_success', group: 'messages', label: "購入成功", type: 'string', default: "&a{item}を{amount}個購入しました（支払額: {symbol}{total}）" },
    { key: 'messages.purchase_failed', group: 'messages', label: "購入失敗", type: 'string', default: "&c購入に失敗しました: {reason}" },
    { key: 'messages.shop_info', group: 'messages', label: "ショップ情報", type: 'string', default: "&b{npc}の店&r - {item}: {symbol}{price}（在庫: {stock}個）" },
    { key: 'messages.give_success', group: 'messages', label: "付与成功", type: 'string', default: "&a{player} に {amount}{symbol} を付与しました" },
    { key: 'messages.take_success', group: 'messages', label: "没収成功", type: 'string', default: "&a{player} から {amount}{symbol} を没収しました" },
    { key: 'messages.set_success', group: 'messages', label: "残高設定成功", type: 'string', default: "&a{player} の残高を {amount}{symbol} に設定しました" },
    { key: 'messages.player_not_found', group: 'messages', label: "プレイヤー不明", type: 'string', default: "&cプレイヤーが見つかりません: {player}" },
    { key: 'messages.database_error', group: 'messages', label: "DBエラー", type: 'string', default: "&cデータベースエラー: {error}" },
    { key: 'messages.invalid_amount', group: 'messages', label: "無効な金額", type: 'string', default: "&c無効な金額です" },
    { key: 'messages.reload_success', group: 'messages', label: "リロード成功", type: 'string', default: "&aClusters MC Economy をリロードしました" },
    { key: 'messages.reload_failed', group: 'messages', label: "リロード失敗", type: 'string', default: "&cリロードに失敗しました: {error}" },
];

const SCHEMA_BY_KEY = new Map(SCHEMA.map((s) => [s.key, s]));

// 値の検証。正しければ正規化した文字列を返し、不正なら Error を投げる(メッセージは画面にそのまま出す)。
function normalize(def, input) {
    const text = String(input ?? '').trim();
    const fail = (msg) => { throw new Error(`${def.label}: ${msg}`); };
    switch (def.type) {
        case 'bool':
            if (text !== 'true' && text !== 'false') fail('true / false のどちらかを指定してください');
            return text;
        case 'int': {
            if (!/^-?\d+$/.test(text)) fail('整数で指定してください');
            const n = Number(text);
            if (!Number.isSafeInteger(n)) fail('値が大きすぎます');
            if (def.min !== undefined && n < def.min) fail(`${def.min} 以上にしてください`);
            if (def.max !== undefined && n > def.max) fail(`${def.max} 以下にしてください`);
            return String(n);
        }
        case 'number': {
            if (!/^\d+(\.\d{1,2})?$/.test(text)) fail('小数第2位までの数値で指定してください');
            const n = Number(text);
            if (def.min !== undefined && n < def.min) fail(`${def.min} 以上にしてください`);
            if (def.max !== undefined && n > def.max) fail(`${def.max} 以下にしてください`);
            return text.includes('.') ? text : `${text}.0`;
        }
        case 'enum':
            if (!def.options.includes(text)) fail(`${def.options.join(' / ')} のいずれかを指定してください`);
            return text;
        case 'url':
            if (text === '' && def.allowEmpty) return '';
            if (!/^https?:\/\/\S+$/i.test(text)) fail('http:// または https:// で始まるURLを指定してください');
            return text;
        default: // string
            if (text === '' && !def.allowEmpty) fail('空にはできません');
            if (text.length > (def.max || 500)) fail(`${def.max || 500} 文字以内にしてください`);
            return text;
    }
}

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
