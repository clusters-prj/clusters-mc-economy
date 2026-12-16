// ログイン中のWebユーザーが「自分のもの」として扱えるMinecraftアカウントのUUID(連携済みアカウント + 削除されていない法人口座)。
// ショップ・送金・マーケット・履歴など、「自分のデータ」だけを見せる処理が共通で使う。
async function getOwnedUuids(conn, webUserId) {
    const rows = await conn.query(`
        SELECT minecraft_uuid FROM account_links WHERE web_user_id = ?
        UNION
        SELECT minecraft_uuid FROM corporate_accounts WHERE owner_web_user_id = ? AND deleted_at IS NULL
    `, [webUserId, webUserId]);
    return rows.map((r) => r.minecraft_uuid);
}

module.exports = { getOwnedUuids };
