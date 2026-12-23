// セッションファイル(sessions/*.json)のうち、あるユーザーのものを消して、全端末からログアウトさせる。
// server.js(パスワード再設定・退会)と delete-account.js が使う。サーバーは毎回ファイルを読むので、別プロセスから消しても効く。
const fs = require('fs/promises');
const path = require('path');

const SESSION_DIR = path.join(__dirname, 'sessions');

async function destroyUserSessions(webUserId) {
    const files = await fs.readdir(SESSION_DIR).catch(() => []);
    for (const name of files.filter((f) => f.endsWith('.json'))) {
        const file = path.join(SESSION_DIR, name);
        try {
            if (JSON.parse(await fs.readFile(file, 'utf8')).webUserId === webUserId) await fs.unlink(file);
        } catch { /* 読んでいる間に消えた・書き込み途中のファイル */ }
    }
}

module.exports = { SESSION_DIR, destroyUserSessions };
