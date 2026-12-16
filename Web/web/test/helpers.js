// テスト共通: 検証用DBの作成(本番と同じ定義)・Expressアプリの組み立て・小道具。
//
// 実行には MariaDB が要る(UUID 型のため 10.7 以上)。接続先は環境変数で指定する:
//   TEST_DB_HOST(既定 127.0.0.1) / TEST_DB_PORT(3306) / TEST_DB_USER(root) / TEST_DB_PASSWORD / TEST_DB_NAME(mce_test)
// ★ テストは TEST_DB_NAME のデータベースを DROP して作り直す。誤って本番DBを消さないよう、名前が "_test" で終わらなければ中止する。
const fs = require('fs');
const path = require('path');
const mariadb = require('mariadb');

const cfg = {
    host: process.env.TEST_DB_HOST || '127.0.0.1',
    port: parseInt(process.env.TEST_DB_PORT || '3306', 10),
    user: process.env.TEST_DB_USER || 'root',
    password: process.env.TEST_DB_PASSWORD || '',
    database: process.env.TEST_DB_NAME || 'mce_test',
};
if (!/_test$/.test(cfg.database)) {
    throw new Error(`TEST_DB_NAME は "_test" で終わる名前にしてください(現在: ${cfg.database})。テストはこのDBを削除して作り直します`);
}

const GOV = '00000000-0000-0000-0000-000000000001';

// Java側(DatabaseManager#createTables)のDDLを、ソースからそのまま取り出す。
// スキーマが変わったときに、テストも自動で追従する(手で複製しない)。
function javaDdl() {
    const file = path.join(__dirname, '..', '..', '..', 'プラグイン', 'MCEconomy', 'src', 'main', 'java',
        'com', 'clustersprj', 'mceconomy', 'database', 'DatabaseManager.java');
    const src = fs.readFileSync(file, 'utf-8');
    const stmts = [...src.matchAll(/executeUpdate\(conn,\s*((?:"(?:[^"\\]|\\.)*"\s*\+?\s*)+)\)/g)];
    return stmts.map((m) => [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1]).join('').replace(/\\"/g, '"'));
}

// Web側が起動時に作るテーブルのうち、テストに必要なもの(server.js の initDatabase と同じ定義)
const WEB_DDL = [
    `CREATE TABLE web_users (id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
        discord_id VARCHAR(64) DEFAULT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE web_user_identities (provider VARCHAR(16) NOT NULL, provider_user_id VARCHAR(64) NOT NULL, web_user_id INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (provider, provider_user_id), FOREIGN KEY (web_user_id) REFERENCES web_users(id) ON DELETE CASCADE)`,
    `CREATE TABLE account_links (web_user_id INT NOT NULL, minecraft_uuid VARCHAR(36) NOT NULL, PRIMARY KEY (web_user_id, minecraft_uuid),
        FOREIGN KEY (web_user_id) REFERENCES web_users(id) ON DELETE CASCADE)`,
    `CREATE TABLE corporate_accounts (minecraft_uuid VARCHAR(36) PRIMARY KEY, owner_web_user_id INT NOT NULL, name VARCHAR(100) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, deleted_at TIMESTAMP NULL DEFAULT NULL)`,
];

/** DBを作り直し、Java側のテーブルとWeb側の最小限のテーブルを作る。 */
async function resetDatabase() {
    const admin = await mariadb.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password });
    try {
        await admin.query(`DROP DATABASE IF EXISTS \`${cfg.database}\``);
        await admin.query(`CREATE DATABASE \`${cfg.database}\` CHARACTER SET utf8mb4`);
        await admin.query(`USE \`${cfg.database}\``);
        for (const sql of javaDdl()) await admin.query(sql);
        for (const sql of WEB_DDL) await admin.query(sql);
    } finally {
        await admin.end();
    }
}

/** DBを空(テーブルなし)で作り直す。「Webだけを先に起動した」状態を作るため */
async function emptyDatabase() {
    const admin = await mariadb.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password });
    try {
        await admin.query(`DROP DATABASE IF EXISTS \`${cfg.database}\``);
        await admin.query(`CREATE DATABASE \`${cfg.database}\` CHARACTER SET utf8mb4`);
    } finally {
        await admin.end();
    }
}

function createPool() {
    return mariadb.createPool({ ...cfg, connectionLimit: 12, acquireTimeout: 10000 });
}

/** server.js へ渡す環境変数(テスト用DBに接続させる) */
function serverEnv(extra = {}) {
    return {
        ...process.env,
        DB_HOST: cfg.host, DB_PORT: String(cfg.port), DB_USER: cfg.user, DB_PASSWORD: cfg.password, DB_DATABASE: cfg.database,
        SESSION_SECRET: 'test-secret', APP_BASE_URL: 'http://127.0.0.1:3299', SMTP_HOST: 'localhost',
        ADMIN_EMAILS: 'admin@example.com', PORT: '3299', ...extra,
    };
}

// server.js と同じ前提: BIGINT を JSON に出せるようにする
BigInt.prototype.toJSON = function () { return this.toString(); };

module.exports = { cfg, GOV, resetDatabase, emptyDatabase, createPool, serverEnv, javaDdl };
