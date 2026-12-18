// 外部連携API (旧 Web/api の統合)。server.js から /api/v1 にマウントされる。
//   /api/v1/wallet/*        : APIキー(Bearer mcp_...)で認証する自動送金・残高取得
//   /api/v1/internal/keys/* : X-Management-Secret で保護されたAPIキー管理
// 公開の読み取りAPI(残高・ランキング・ショップ等)は server.js 側に同じものがあるため、ここには持たない。
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const pool = require('./db');

const router = express.Router();

// 外部サイト(ブラウザ)からも Bearer 認証で呼べるよう、このルーターだけ CORS を全許可にする
router.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Management-Secret");
    res.header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }
    next();
});

// 政府口座のUUID定数
const GOV_UUID = '00000000-0000-0000-0000-000000000001';

// 想定外のサーバーエラーを返すヘルパー
// err.message をそのまま返すと、DBのテーブル名・カラム名・SQL構文エラーなどが
// クライアントに漏れるため、詳細はサーバーログにのみ残して汎用メッセージを返す。
// （ユーザーへ見せる目的で throw している 400 系のメッセージはこれまで通り err.message を使う）
const sendServerError = (res, err) => {
    console.error("[Server Error]", err);
    return res.status(500).json({ error: "サーバー内部でエラーが発生しました。時間をおいて再度お試しください。" });
};

// 金額パース用ヘルパー
// isNaN("1.5") は false なので、そのまま BigInt("1.5") を呼ぶと例外になり
// 400 ではなく 500 が返ってしまう。整数文字列のみ受け付け、それ以外は null を返す。
const parseAmount = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const text = String(value).trim();
    if (!/^-?\d+$/.test(text)) return null;
    try {
        return BigInt(text);
    } catch {
        return null;
    }
};

// Botや外部スクリプトの過剰アクセスを防ぐレートリミット設定（1分間に60回まで）
const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "リクエスト回数の制限を超えました。しばらく待ってから再度お試しください。" }
});

// 外部プログラムからのAPIキー（Bearerトークン）を検証するミドルウェア
const requireApiKey = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: "APIキーが必要です (Format: Bearer mcp_...)" });
    }

    const rawKey = authHeader.split(' ')[1];
    // SHA-256でハッシュ化して照合
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query(`
            SELECT minecraft_uuid, id FROM mce_api_keys WHERE key_hash = ?
        `, [keyHash]);

        if (rows.length === 0) {
            return res.status(401).json({ error: "無効なAPIキーです" });
        }

        // 最後に使用された日時を非同期で更新
        conn.query("UPDATE mce_api_keys SET last_used_at = NOW() WHERE id = ?", [rows[0].id]).catch(console.error);

        // 認証されたマイクラUUIDをリクエストに紐付ける
        req.minecraftUuid = rows[0].minecraft_uuid;
        next();
    } catch (err) {
        res.status(500).json({ error: "認証処理中にエラーが発生しました" });
    } finally {
        if (conn) conn.release();
    }
};

// ==========================================
// 5. 【新規】デベロッパー向け 自動送金・残高取得 API (v1)
// ==========================================

// [APIキー認証専用] キーに紐づくマイクラアカウントの残高を確認する
router.get('/wallet/me', apiLimiter, requireApiKey, async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query("SELECT uuid, player_name, balance FROM mce_balances WHERE uuid = ?", [req.minecraftUuid]);
        if (rows.length === 0) return res.status(404).json({ error: "マイクラデータが見つかりません" });
        res.json({ success: true, account: rows[0] });
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// [APIキー認証専用] キーに紐づくマイクラアカウント本人の取引履歴を取得する
router.get('/wallet/transactions', apiLimiter, requireApiKey, async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query(
            "SELECT * FROM mce_transactions WHERE buyer_uuid = ? OR owner_uuid = ? ORDER BY timestamp DESC LIMIT 50",
            [req.minecraftUuid, req.minecraftUuid]
        );
        res.json(rows);
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// [APIキー認証専用] キーに紐づくマイクラアカウント本人の売上統計を取得する
router.get('/wallet/analytics', apiLimiter, requireApiKey, async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query(`
            SELECT
                DATE_FORMAT(timestamp, '%Y-%m-%d') AS date,
                COUNT(*) AS sales_count,
                SUM(price_total) AS total_revenue,
                SUM(net_profit) AS total_profit
            FROM mce_transactions
            WHERE owner_uuid = ?
            GROUP BY date
            ORDER BY date DESC LIMIT 30
        `, [req.minecraftUuid]);
        res.json(rows);
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// [APIキー認証専用] 自動送金エンドポイント
router.post('/wallet/send', apiLimiter, requireApiKey, async (req, res) => {
    const { to_player, amount } = req.body;
    
    const parsedAmount = parseAmount(amount);
    if (parsedAmount === null) return res.status(400).json({ error: "金額を正しい整数形式で指定してください" });
    if (!to_player || parsedAmount <= 0n) return res.status(400).json({ error: "送金先、または金額が正しくありません" });

    const fromUuid = req.minecraftUuid; // APIキーから特定した送金元UUID

    let conn;
    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();

        // 送金元の残高チェック
        const fromRows = await conn.query("SELECT balance FROM mce_balances WHERE uuid = ?", [fromUuid]);
        if (fromRows.length === 0) throw new Error("あなたのマイクラデータが見つかりません");
        
        const fromBalance = BigInt(fromRows[0].balance);
        if (fromBalance < parsedAmount) throw new Error("残高が不足しています");

        // 送金先チェック (プレイヤー名、または直接UUID指定でも通るようにする)
        const toRows = await conn.query("SELECT uuid, player_name FROM mce_balances WHERE player_name = ? OR uuid = ?", [to_player, to_player]);
        if (toRows.length === 0) throw new Error("送金先のプレイヤーが見つかりませんでした");
        
        const toUuid = toRows[0].uuid;
        const toPlayerName = toRows[0].player_name;
        if (fromUuid === toUuid) throw new Error("自分自身には送金できません");

        // 資金移動
        await conn.query("UPDATE mce_balances SET balance = balance - ? WHERE uuid = ?", [parsedAmount, fromUuid]);
        await conn.query("UPDATE mce_balances SET balance = balance + ? WHERE uuid = ?", [parsedAmount, toUuid]);

        // トランザクション履歴の挿入（item_id を 'BOT_TRANSFER' にして通常と区別可能に）
        await conn.query(
            "INSERT INTO mce_transactions (buyer_uuid, owner_uuid, price_total, server_id, item_id, net_profit, timestamp) VALUES (?, ?, ?, 'API_BOT', 'BOT_TRANSFER', ?, NOW())",
            [fromUuid, toUuid, parsedAmount, parsedAmount]
        );

        // 政府への送金は国庫の収入。台帳に残す(残さないと、政府画面の収支に出ない)
        if (toUuid === GOV_UUID) {
            await conn.query(
                "INSERT INTO mce_government_ledger (timestamp, type, amount, description) VALUES (NOW(), 'TRANSFER_IN', ?, ?)",
                [parsedAmount, `送金 from ${fromUuid} (API)`]
            );
        }

        await conn.commit();
        res.json({ 
            success: true, 
            message: `${toPlayerName} さんに ${parsedAmount} 円送金しました`,
            tx: { from: fromUuid, to: toUuid, amount: parsedAmount.toString() }
        });
    } catch (err) {
        if (conn) await conn.rollback();
        res.status(400).json({ error: err.message });
    } finally {
        if (conn) conn.release();
    }
});


// ==========================================
// 6. 【新規】管理者用：APIキー管理エンドポイント
// ==========================================
// メインWebと切り離されているため、管理者が特定のマイクラUUIDに向けてキーを発行・削除するための口。
// 悪用を防ぐため、.env の「API_MANAGEMENT_SECRET」を知っている人だけが叩ける仕組み。

// シークレットの比較は crypto.timingSafeEqual で行う。
// === による文字列比較は先頭から一致した文字数で処理時間が変わるため、
// 応答時間を観測して1文字ずつシークレットを割り出される恐れがある。
// timingSafeEqual は長さが異なると例外を投げるので、先にSHA-256で
// 固定長へ潰してから比較する（長さの違い自体も漏らさない）。
const secretMatches = (provided, expected) => {
    if (typeof provided !== 'string' || typeof expected !== 'string') return false;
    const providedHash = crypto.createHash('sha256').update(provided).digest();
    const expectedHash = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(providedHash, expectedHash);
};

const requireManagementSecret = (req, res, next) => {
    const secret = req.headers['x-management-secret'];
    if (!process.env.API_MANAGEMENT_SECRET || !secretMatches(secret, process.env.API_MANAGEMENT_SECRET)) {
        return res.status(403).json({ error: "アクセストークンが無効または設定されていません" });
    }
    next();
};

// キーの発行 (POST)
router.post('/internal/keys/generate', apiLimiter, requireManagementSecret, async (req, res) => {
    const { minecraft_uuid, key_name } = req.body;
    if (!minecraft_uuid || !key_name) return res.status(400).json({ error: "minecraft_uuid と key_name が必要です" });

    const rawKey = 'mcp_' + crypto.randomBytes(24).toString('hex');
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const keyHint = rawKey.slice(-4);

    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query(`
            INSERT INTO mce_api_keys (minecraft_uuid, key_name, key_hash, key_hint) VALUES (?, ?, ?, ?)
        `, [minecraft_uuid, key_name, keyHash, keyHint]);

        res.json({
            success: true,
            api_key: rawKey,
            note: "このキーは一度しか表示されません。安全に記録してください。"
        });
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// キーの一覧確認 (GET)
router.get('/internal/keys', apiLimiter, requireManagementSecret, async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        const rows = await conn.query("SELECT id, minecraft_uuid, key_name, key_hint, created_at, last_used_at FROM mce_api_keys");
        res.json(rows);
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// キーの削除 (DELETE)
router.delete('/internal/keys/:id', apiLimiter, requireManagementSecret, async (req, res) => {
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.query("DELETE FROM mce_api_keys WHERE id = ?", [req.params.id]);
        res.json({ success: true, message: "APIキーを削除しました" });
    } catch (err) {
        sendServerError(res, err);
    } finally {
        if (conn) conn.release();
    }
});



module.exports = router;
