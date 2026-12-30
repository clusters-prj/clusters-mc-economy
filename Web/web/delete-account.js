// 管理者用: Webアカウントを退会させる(本人がログインできず、削除を依頼されたときなど)。設定画面の「退会する」と同じ処理。
//   node delete-account.js <メールアドレス>          対象と、消える内容を表示するだけ(何も変えない)
//   node delete-account.js <メールアドレス> --yes    実行する(元に戻せない)
//   Docker: docker compose exec web node delete-account.js user@example.com
require('dotenv').config({ quiet: true });
const { deleteAccount, removeFiles } = require('./account-deletion');
const { destroyUserSessions } = require('./sessions');
const { isUserFacing } = require('./money');

async function main() {
    const args = process.argv.slice(2);
    const yes = args.includes('--yes');
    const [email, ...extra] = args.filter((a) => a !== '--yes');
    if (!email || extra.length > 0 || email.startsWith('-')) {
        console.error('使い方: node delete-account.js <メールアドレス> [--yes]');
        process.exitCode = 1;
        return;
    }
    const pool = require('./db');
    let conn;
    try {
        conn = await pool.getConnection();
        const [user] = await conn.query('SELECT id, email, created_at FROM web_users WHERE email = ? AND deleted_at IS NULL', [email]);
        if (!user) throw new Error(`アカウントが見つかりません: ${email}`);
        const links = await conn.query('SELECT b.player_name FROM account_links l JOIN mce_balances b ON b.uuid = l.minecraft_uuid WHERE l.web_user_id = ?', [user.id]);
        const corps = await conn.query('SELECT c.name, b.balance FROM corporate_accounts c JOIN mce_balances b ON b.uuid = c.minecraft_uuid WHERE c.owner_web_user_id = ? AND c.deleted_at IS NULL', [user.id]);
        const [{ n }] = await conn.query("SELECT COUNT(*) AS n FROM marketplace_listings WHERE seller_web_user_id = ? AND status != 'removed'", [user.id]);
        console.log([
            `アカウント: ${user.email} (id ${user.id})`,
            `Minecraft連携: ${links.map((l) => l.player_name).join('、') || 'なし'} (ゲーム内の残高は残ります)`,
            `法人口座: ${corps.map((c) => `${c.name} 残高${c.balance}`).join('、') || 'なし'}`,
            `販売中・停止中の出品: ${n} 件`,
        ].join('\n'));
        if (!yes) {
            console.log('\nまだ何も変えていません。退会させるには、最後に --yes を付けて実行してください(元に戻せません)。');
            return;
        }
        await conn.beginTransaction();
        const files = await deleteAccount(conn, user.id);
        await conn.commit();
        await removeFiles(files);
        await destroyUserSessions(user.id);
        console.log('\n退会の処理が完了しました。');
    } catch (e) {
        if (conn) await conn.rollback().catch(() => {});
        console.error(isUserFacing(e) ? e.message : `失敗しました: ${e.message}`);
        process.exitCode = 1;
    } finally {
        if (conn) conn.release();
        await pool.end();
    }
}
main();
