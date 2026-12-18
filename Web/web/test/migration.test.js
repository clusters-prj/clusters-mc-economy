// 旧(fje_*)から新(mce_*)への移行用ファイル(移行/)の確認。
//  - settings-from-config.js : 旧 config.yml の読み取りと SQL の生成
//  - fje-to-mce.sql / mce-to-fje.sql : 実際の MariaDB で、旧スキーマを付け替え → 戻す
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mariadb = require('mariadb');
const { emptyDatabase, cfg, javaDdl } = require('./helpers');
const { parseConfig, unquote, build } = require('../../../移行/settings-from-config');

const DIR = path.join(__dirname, '..', '..', '..', '移行');

const SAMPLE = `# FJ Economy Plugin Configuration
config-version: 1

database:
  url: "jdbc:mariadb://10.2.1.27:3306/fjeconomy"
  password: "secret"

currency:
  symbol: "¥"     # 通貨記号
  name: "FJ Credits"
  decimal_places: 0

economy:
  tax_rate: 12.5
  rounding_method: "DOWN"
  starting_balance: 2500
  allow_negative: true

shop:
  default_stock: 50

messages:
  prefix: "<gray>[<aqua>ふじゅ<gray>] "
  balance_insufficient: "&c残高が足りません \\"注意\\""
  payment_success: '&a{amount}{symbol} を ''{receiver}'' に送金しました'
  unknown_key: "ignored"
`;

describe('移行/settings-from-config.js', () => {
    it('グループ配下の値だけを読み、引用符・コメントを取り除く', () => {
        const c = parseConfig(SAMPLE);
        assert.equal(c.get('currency.symbol'), '¥');
        assert.equal(c.get('currency.name'), 'FJ Credits');
        assert.equal(c.get('economy.tax_rate'), '12.5');
        assert.equal(c.get('economy.allow_negative'), 'true');
        assert.equal(c.get('messages.balance_insufficient'), '&c残高が足りません "注意"');
        assert.equal(c.get('messages.payment_success'), "&a{amount}{symbol} を '{receiver}' に送金しました");
        assert.equal(c.has('config-version'), false, 'トップ階層の値は対象外');
        assert.equal(unquote('abc   # comment'), 'abc');
    });

    it('共有設定の対象だけを、検証したうえで SQL にする。対象外は無視', () => {
        const r = build(SAMPLE);
        const keys = r.applied.map((a) => a.key);
        for (const k of ['currency.symbol', 'currency.name', 'economy.tax_rate', 'economy.rounding_method', 'economy.starting_balance', 'shop.default_stock', 'messages.prefix']) {
            assert.ok(keys.includes(k), `${k} を移す`);
        }
        assert.ok(!keys.includes('database.url') && !keys.includes('database.password'), 'DB接続情報は共有設定に入れない');
        assert.ok(r.ignored.includes('database.url') && r.ignored.includes('messages.unknown_key'));
        assert.match(r.sql, /\('economy\.tax_rate', '12\.5', 'migration'\)/);
        assert.match(r.sql, /ON DUPLICATE KEY UPDATE/);
        assert.match(r.sql, /'&a\{amount\}\{symbol\} を ''\{receiver\}'' に送金しました'/, '単一引用符は2つに重ねる');
        assert.equal(r.invalid.length, 0);
    });

    it('不正な値(範囲外・形式違い)は、移さずに報告する', () => {
        const r = build('economy:\n  tax_rate: 150\n  starting_balance: abc\n  rounding_method: "NEAREST"\n');
        assert.deepEqual(r.invalid.map((i) => i.key).sort(), ['economy.rounding_method', 'economy.starting_balance', 'economy.tax_rate']);
        assert.match(r.sql, /移せる設定がありませんでした/);
    });
});

describe('移行/fje-to-mce.sql と mce-to-fje.sql(実DB)', () => {
    let conn;
    const tables = async (like) => (await conn.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE ? ORDER BY 1', [like])).map((r) => r.t);
    const runFile = (f) => conn.query(fs.readFileSync(path.join(DIR, f), 'utf8'));

    before(async () => {
        await emptyDatabase();
        conn = await mariadb.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database: cfg.database, multipleStatements: true });
        // 旧スキーマ: 新しい定義の mce_ を fje_ に置き換えて作る(中身は同じことを、別のテストで確認済み)。mce_settings は旧にはない
        for (const ddl of javaDdl()) {
            if (/mce_settings/.test(ddl)) continue;
            await conn.query(ddl.replace(/mce_/g, 'fje_'));
        }
        await conn.query("CREATE TABLE fje_api_keys (id INT AUTO_INCREMENT PRIMARY KEY, minecraft_uuid VARCHAR(36) NOT NULL, key_name VARCHAR(50), key_hash VARCHAR(64) NOT NULL, key_hint VARCHAR(8) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, last_used_at TIMESTAMP NULL)");
        await conn.query("INSERT INTO fje_balances (uuid, player_name, balance) VALUES ('11111111-1111-1111-1111-111111111111', 'Taro', 4200)");
        await conn.query("INSERT INTO fje_shops (npc_uuid, server_id, owner_uuid, item_material, price, stock) VALUES ('22222222-2222-2222-2222-222222222222', 'mc1', '11111111-1111-1111-1111-111111111111', 'DIAMOND', 100, 5)");
        await conn.query("INSERT INTO fje_government_ledger (type, amount, description) VALUES ('TAX_IN', 10, 'x')");
        await conn.query("INSERT INTO fje_api_keys (minecraft_uuid, key_name, key_hash, key_hint) VALUES ('11111111-1111-1111-1111-111111111111', 'old', 'abc', '1234')");
        await conn.query("CREATE TABLE web_users (id INT PRIMARY KEY)"); // 名前が同じもの: 触らない
    });
    after(async () => { await conn.end(); });

    it('付け替えると、旧の名前が消えて新の名前になり、データがそのまま残る', async () => {
        await runFile('fje-to-mce.sql');
        assert.deepEqual(await tables('fje\\_%'), []);
        assert.equal((await tables('mce\\_%')).length, 14);
        assert.ok((await tables('web\\_users')).length === 1 && (await tables('link\\_codes')).length === 1, '名前が同じテーブルはそのまま');
        assert.equal(Number((await conn.query("SELECT balance FROM mce_balances WHERE player_name = 'Taro'"))[0].balance), 4200);
        assert.equal((await conn.query('SELECT 1 FROM mce_shops')).length, 1);
        assert.equal((await conn.query("SELECT key_hint FROM mce_api_keys"))[0].key_hint, '1234', '既存の APIキー(fjp_…)も、そのまま使える');
        // 外部キーも、付け替え後のテーブルを指している(新しい名前で、整合性が保たれる)
        await assert.rejects(conn.query("INSERT INTO mce_shops (npc_uuid, server_id, owner_uuid, item_material) VALUES ('33333333-3333-3333-3333-333333333333', 'mc1', '99999999-9999-9999-9999-999999999999', 'X')"));
    });

    it('新しい Web を先に起動して mce_* ができていると、エラーで止まり、何も変わらない', async () => {
        await runFile('mce-to-fje.sql'); // いったん戻す
        await conn.query('CREATE TABLE mce_balances (uuid VARCHAR(36) PRIMARY KEY)'); // 先に作られてしまった空のテーブル
        await assert.rejects(runFile('fje-to-mce.sql'));
        assert.equal((await tables('fje\\_%')).length, 14, '旧は、そのまま残っている');
        await conn.query('DROP TABLE mce_balances');
    });

    it('元に戻す SQL で、旧の名前とデータに戻る', async () => {
        await runFile('fje-to-mce.sql');
        await runFile('mce-to-fje.sql');
        assert.equal((await tables('fje\\_%')).length, 14);
        assert.deepEqual(await tables('mce\\_%'), []);
        assert.equal(Number((await conn.query("SELECT balance FROM fje_balances"))[0].balance), 4200);
    });

    it('一部の旧テーブルが無くても(古い版)、あるものだけ付け替える', async () => {
        await conn.query('DROP TABLE fje_tool_catalog');
        await runFile('fje-to-mce.sql');
        assert.equal((await tables('mce\\_%')).length, 13);
        assert.deepEqual(await tables('fje\\_%'), []);
    });
});
