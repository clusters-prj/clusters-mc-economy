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

    it('.env.example の例の値のままなら、そのことを案内する', () => {
        const r = run({ DB_HOST: '10.x.x.x', DB_USER: 'username-here', DB_PASSWORD: 'password-here', DB_DATABASE: 'database-name-here', SESSION_SECRET: 'session-secret-here' });
        assert.equal(r.status, 1);
        assert.ok(r.stderr.includes('例の値'), r.stderr);
        assert.ok(r.stderr.includes('DB_HOST=10.x.x.x'));
        assert.ok(!/\n\s+at /.test(r.stderr));
    });

    it('DBに接続できないときは、原因と対処を案内して終了する(ホストが見つからない / 接続拒否)', () => {
        const base = { DB_USER: 'u', DB_PASSWORD: 'p', DB_DATABASE: 'd', SESSION_SECRET: 'x', PORT: '3298' };
        const nx = run({ ...base, DB_HOST: 'no-such-host.invalid' });
        assert.equal(nx.status, 1);
        assert.ok(nx.stderr.includes('見つかりません') && nx.stderr.includes('DB_HOST'), nx.stderr);
        const refused = run({ ...base, DB_HOST: '127.0.0.1', DB_PORT: '1' });
        assert.equal(refused.status, 1);
        assert.ok(refused.stderr.includes('接続を拒否'), refused.stderr);
        assert.ok(!/\n\s+at /.test(nx.stderr + refused.stderr), 'スタックトレースは出さない');
    });
});
