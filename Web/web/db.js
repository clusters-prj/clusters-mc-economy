const mariadb = require('mariadb');

// 接続先は環境変数(.env)で指定する。特定の環境のホスト名・ユーザー名を既定値にしない。
if (!process.env.DB_USER || !process.env.DB_DATABASE) {
    throw new Error('DB_USER と DB_DATABASE を .env に設定してください(.env.example を参照)。');
}

const pool = mariadb.createPool({
     host: process.env.DB_HOST || '127.0.0.1',
     port: parseInt(process.env.DB_PORT || '3306', 10),
     user: process.env.DB_USER,
     password: process.env.DB_PASSWORD,
     database: process.env.DB_DATABASE,
     connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10), // 数値に変換
     acquireTimeout: 10000
});

module.exports = pool;
