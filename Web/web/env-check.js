// 起動前の設定チェック。足りない必須の設定を、まとめて分かりやすく案内して終了する(スタックトレースは出さない)。
// server.js の dotenv 読み込みの直後に呼ぶ。
const fs = require('fs');
const path = require('path');

const REQUIRED = [
    ['DB_USER', 'データベースのユーザー名'],
    ['DB_DATABASE', 'データベース名'],
    ['SESSION_SECRET', 'セッションの署名に使う、推測されにくい長いランダム文字列'],
];

function checkEnv() {
    const missing = REQUIRED.filter(([name]) => !process.env[name]);
    if (missing.length === 0) return;
    const envFile = path.join(__dirname, '.env');
    const lines = [
        '',
        '必須の設定が足りないため、起動できません:',
        ...missing.map(([name, desc]) => `  - ${name}  (${desc})`),
        '',
        fs.existsSync(envFile)
            ? `${envFile} に、上の項目を追記してください。`
            : `${envFile} がありません。.env.example をコピーして作り、値を書いてください:\n    cp .env.example .env`,
        '(.env は秘密情報を含むので、Git には入りません。値の説明は .env.example と 仕様/Web.md を参照)',
        '',
    ];
    console.error(lines.join('\n'));
    process.exit(1);
}

module.exports = { checkEnv, REQUIRED };
