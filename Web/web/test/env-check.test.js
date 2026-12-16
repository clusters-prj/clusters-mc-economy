// 必須の設定(.env)が足りないときは、スタックトレースではなく、足りない項目と対処を案内して終了する
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const WEB = path.join(__dirname, '..');
const run = (env) => spawnSync('node', ['server.js'], { cwd: WEB, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 20000 });

describe('起動前の設定チェック', () => {
    it('何も設定がないとき: 足りない項目をすべて挙げて、終了コード1で終わる', () => {
        const r = run({});
        assert.equal(r.status, 1);
        for (const name of ['DB_USER', 'DB_DATABASE', 'SESSION_SECRET']) assert.ok(r.stderr.includes(name), `${name} を案内する`);
        assert.ok(r.stderr.includes('.env.example'), '対処(.env の作り方)を案内する');
        assert.ok(!/\n\s+at /.test(r.stderr), 'スタックトレースは出さない');
    });

    it('一部だけ足りないとき: 足りないものだけを挙げる', () => {
        const r = run({ DB_USER: 'u', DB_DATABASE: 'd' });
        assert.equal(r.status, 1);
        assert.ok(r.stderr.includes('SESSION_SECRET'));
        assert.ok(!r.stderr.includes('DB_USER  ('), '設定済みのものは挙げない');
    });
});
