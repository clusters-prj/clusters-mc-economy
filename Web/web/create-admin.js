// 最初の管理者アカウントを、メール確認なしで作る(または、パスワードを付け直す)。
//   node create-admin.js <メールアドレス> [パスワード]      パスワードを省くと、ランダムなものを作って表示する
//   Docker: docker compose exec web node create-admin.js you@example.com
// 管理者かどうかは .env の ADMIN_EMAILS で決まる。このメールアドレスを ADMIN_EMAILS に入れること。
// (Google / Discord でログインできるなら、ADMIN_EMAILS にメールアドレスを書いて、そのアカウントでログインするだけでもよい)
require('dotenv').config({ quiet: true });
const crypto = require('crypto');
const bcrypt = require('bcrypt');

async function main() {
    const [email, given] = process.argv.slice(2);
    if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
        console.error('使い方: node create-admin.js <メールアドレス> [パスワード(8文字以上)]');
        process.exit(1);
    }
    if (given && given.length < 8) {
        console.error('パスワードは8文字以上にしてください。');
        process.exit(1);
    }
    const password = given || crypto.randomBytes(9).toString('base64url');
    const pool = require('./db');
    try {
        const hash = await bcrypt.hash(password, 10);
        const existing = await pool.query('SELECT id FROM web_users WHERE email = ?', [email]);
        if (existing.length > 0) {
            await pool.query('UPDATE web_users SET password_hash = ? WHERE id = ?', [hash, existing[0].id]);
            console.log(`既存のアカウントのパスワードを設定しました: ${email}`);
        } else {
            await pool.query('INSERT INTO web_users (email, password_hash) VALUES (?, ?)', [email, hash]);
            console.log(`アカウントを作成しました: ${email}`);
        }
        if (!given) console.log(`パスワード: ${password}   (ログイン後、設定画面で変えてください)`);
        const admins = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
        if (!admins.includes(email.toLowerCase())) {
            console.log(`\n注意: このメールアドレスは ADMIN_EMAILS に入っていないので、管理者にはなりません。\n  .env の ADMIN_EMAILS=${[...admins, email].join(',')} にして、再起動してください。`);
        }
    } catch (e) {
        if (e.code === 'ER_NO_SUCH_TABLE' || e.errno === 1146) {
            console.error('web_users テーブルがありません。先に Web(server.js) を一度起動して、テーブルを作らせてください。');
        } else {
            console.error('失敗しました:', e.message);
        }
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}
main();
