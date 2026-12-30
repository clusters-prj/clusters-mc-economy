// Webアカウントの退会と、Minecraftアカウントの連携解除。設定画面(server.js)と管理者用コマンド(delete-account.js)が使う。
//
// 退会しても web_users の行は消さず、個人情報を消した「抜け殻」にする。行を消すと、連鎖して出品(購入者が参照している)や
// 法人口座の所有者の記録(削除済みの口座への送金を防いでいる)まで消えてしまうため。
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const bcrypt = require('bcrypt');

const UPLOAD_DIR = path.join(__dirname, 'uploads', 'marketplace');
const PREVIEW_DIR = path.join(__dirname, 'public', 'uploads', 'marketplace-previews');

/** 退会していないユーザーの行をロックする。連携・口座作成・退会を、同じユーザーについて順番に処理するため。 */
async function lockActiveUser(conn, webUserId) {
    const rows = await conn.query('SELECT id, email, password_hash FROM web_users WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [webUserId]);
    if (rows.length === 0) throw new Error('アカウントが見つかりません');
    return rows[0];
}

async function unlinkMinecraft(conn, webUserId, uuid) {
    await lockActiveUser(conn, webUserId);
    const r = await conn.query('DELETE FROM account_links WHERE web_user_id = ? AND minecraft_uuid = ?', [webUserId, uuid]);
    if (r.affectedRows === 0) throw new Error('指定されたアカウントは連携されていません');
}

/**
 * 退会する。トランザクションの中で呼び、コミット後に removeFiles(戻り値) と destroyUserSessions を呼ぶこと。
 * 残高のある法人口座が残っているときは Error を投げる。
 */
async function deleteAccount(conn, webUserId) {
    const user = await lockActiveUser(conn, webUserId);

    const corps = await conn.query(`
        SELECT c.minecraft_uuid, c.name, b.balance
        FROM corporate_accounts c JOIN mce_balances b ON b.uuid = c.minecraft_uuid
        WHERE c.owner_web_user_id = ? AND c.deleted_at IS NULL ORDER BY b.uuid FOR UPDATE`, [webUserId]);
    const remaining = corps.filter((c) => BigInt(c.balance) !== 0n);
    if (remaining.length > 0) {
        throw new Error(`残高のある法人口座があるため、退会できません。先に残高を0にしてください(${remaining.map((c) => c.name).join('、')})`);
    }
    for (const c of corps) await conn.query('DELETE FROM mce_api_keys WHERE minecraft_uuid = ?', [c.minecraft_uuid]);
    await conn.query('UPDATE corporate_accounts SET deleted_at = NOW() WHERE owner_web_user_id = ? AND deleted_at IS NULL', [webUserId]);

    // 出品: 1度も売れていないものはファイルごと消す。売れたものは、購入者が使い続けられるように残して販売だけ終える
    const listings = await conn.query('SELECT id, file_path, preview_image_path FROM marketplace_listings WHERE seller_web_user_id = ? FOR UPDATE', [webUserId]);
    const files = [];
    for (const l of listings) {
        const sold = await conn.query('SELECT 1 FROM marketplace_nfts WHERE listing_id = ? LIMIT 1', [l.id]);
        if (sold.length > 0) {
            await conn.query("UPDATE marketplace_listings SET status = 'removed' WHERE id = ?", [l.id]);
        } else {
            await conn.query('DELETE FROM marketplace_listings WHERE id = ?', [l.id]);
            if (l.file_path) files.push(path.join(UPLOAD_DIR, path.basename(l.file_path)));
            if (l.preview_image_path) files.push(path.join(PREVIEW_DIR, path.basename(l.preview_image_path)));
        }
    }

    await conn.query('DELETE FROM account_links WHERE web_user_id = ?', [webUserId]);
    await conn.query('DELETE FROM web_user_identities WHERE web_user_id = ?', [webUserId]);
    await conn.query('DELETE FROM password_resets WHERE email = ?', [user.email]);
    await conn.query('DELETE FROM email_verifications WHERE email = ?', [user.email]);
    await conn.query('UPDATE web_users SET email = ?, password_hash = ?, discord_id = NULL, deleted_at = NOW() WHERE id = ?',
        [`deleted-${webUserId}@deleted.invalid`, await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10), webUserId]);
    return files;
}

async function removeFiles(files) {
    for (const f of files) await fs.unlink(f).catch((e) => { if (e.code !== 'ENOENT') console.error('[退会] ファイルを削除できませんでした:', f, e.message); });
}

module.exports = { lockActiveUser, unlinkMinecraft, deleteAccount, removeFiles };
