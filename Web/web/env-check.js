// 起動前の確認。問題があれば、原因と直し方を日本語で案内して終了する(長いスタックトレースは出さない)。
//   checkEnv()      : 必須の設定が足りない / .env.example の例の値のまま、を検出する(server.js の dotenv 直後に呼ぶ)
//   checkDatabase() : DBに実際に接続できるかを確かめ、失敗の理由と対処を案内する(起動直前に呼ぶ)
const fs = require('fs');
const path = require('path');

const ENV_FILE = path.join(__dirname, '.env');
const EXAMPLE_FILE = path.join(__dirname, '.env.example');

const REQUIRED = [
    ['DB_USER', 'データベースのユーザー名'],
    ['DB_DATABASE', 'データベース名'],
    ['SESSION_SECRET', 'セッションの署名に使う、推測されにくい長いランダム文字列'],
];
// .env.example の値のまま使うと動かない(または危険な)もの
const MUST_CHANGE = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_DATABASE', 'SESSION_SECRET'];

function exampleValues() {
    const out = {};
    try {
        for (const line of fs.readFileSync(EXAMPLE_FILE, 'utf8').split(/\r?\n/)) {
            const m = line.match(/^([A-Z_]+)=(.*)$/);
            if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
        }
    } catch { /* .env.example が無ければ、例の値の検出はしない */ }
    return out;
}

function fail(lines) {
    console.error(['', ...lines, ''].join('\n'));
    process.exit(1);
}

const envHint = () => fs.existsSync(ENV_FILE)
    ? `${ENV_FILE} を編集してください。`
    : `${ENV_FILE} がありません。.env.example をコピーして作り、値を書いてください:\n    cp .env.example .env`;

function checkEnv() {
    const missing = REQUIRED.filter(([name]) => !process.env[name]);
    if (missing.length > 0) {
        fail([
            '必須の設定が足りないため、起動できません:',
            ...missing.map(([name, desc]) => `  - ${name}  (${desc})`),
            '', envHint(),
            '(.env は秘密情報を含むので、Git には入りません。値の説明は .env.example と 仕様/Web.md を参照)',
        ]);
    }
    const example = exampleValues();
    const same = MUST_CHANGE.filter((k) => example[k] && process.env[k] === example[k]);
    if (same.length > 0) {
        fail([
            '.env に、.env.example の「例の値」がそのまま残っています。実際の値に書き換えてください:',
            ...same.map((k) => `  - ${k}=${process.env[k]}`),
            '', envHint(),
        ]);
    }
}

// DB に接続できなかったときの、原因と対処
function explainDbError(e, cfg) {
    const where = `${cfg.host}:${cfg.port}`;
    const code = e.code || e.cause?.code;
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return [`ホスト「${cfg.host}」が見つかりません(名前を解決できない)。`, '.env の DB_HOST に、DB サーバーのホスト名か IP アドレスを書いてください。'];
    if (code === 'ECONNREFUSED') return [`${where} に接続を拒否されました。`, 'DB サーバー(MariaDB)が起動しているか、DB_HOST と DB_PORT が正しいか確認してください。'];
    if (code === 'ETIMEDOUT' || code === 'ER_CONNECTION_TIMEOUT' || code === 'ER_GET_CONNECTION_TIMEOUT') return [`${where} に到達できません(時間切れ)。`, 'ホスト名・ポートの間違い、またはファイアウォール/ネットワークの設定を確認してください。'];
    if (code === 'ER_ACCESS_DENIED_ERROR' || e.errno === 1045) return [`ユーザー「${cfg.user}」でのログインが拒否されました。`, 'DB_USER と DB_PASSWORD が正しいか、そのユーザーが接続元から接続を許可されているか確認してください。'];
    if (code === 'ER_BAD_DB_ERROR' || e.errno === 1049) return [`データベース「${cfg.database}」がありません。`, `先に作ってください(例: CREATE DATABASE ${cfg.database} CHARACTER SET utf8mb4;)。名前が違うなら DB_DATABASE を直してください。`];
    if (code === 'ER_DBACCESS_DENIED_ERROR' || e.errno === 1044) return [`ユーザー「${cfg.user}」には、データベース「${cfg.database}」を使う権限がありません。`, 'GRANT で権限を与えてください。'];
    return [e.message || String(e), 'DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_DATABASE を確認してください。'];
}

async function checkDatabase() {
    const mariadb = require('mariadb');
    const cfg = {
        host: process.env.DB_HOST || '127.0.0.1',
        port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_DATABASE,
    };
    let conn;
    try {
        conn = await mariadb.createConnection({ ...cfg, connectTimeout: 5000 });
        await conn.query('SELECT 1');
    } catch (e) {
        const [reason, hint] = explainDbError(e, cfg);
        fail(['データベースに接続できないため、起動できません:', `  ${reason}`, `  → ${hint}`, '', `接続先: ${cfg.user}@${cfg.host}:${cfg.port} / ${cfg.database}  (設定ファイル: ${ENV_FILE})`]);
    } finally {
        if (conn) await conn.end().catch(() => {});
    }
}

module.exports = { checkEnv, checkDatabase, REQUIRED };
