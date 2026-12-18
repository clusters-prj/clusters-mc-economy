// 旧プラグインの config.yml の設定値を、新しい共有設定(mce_settings)に移すための SQL を作る。
//
//   node 移行/settings-from-config.js <旧の config.yml> > settings.sql
//   mariadb -u <ユーザー> -p <データベース名> < settings.sql
//
// なぜ必要か: 新しい Web は、起動時に、全部の設定を「既定値」で mce_settings に入れる。新しいプラグインは、
// mce_settings の値で config.yml の値を上書きする。そのため、何もしないと、旧 config.yml で変えていた
// 税率・初期残高・通貨名・メッセージなどが、既定値に戻ってしまう。
// このスクリプトは、旧 config.yml の値のうち、共有設定の対象になっているものだけを、SQL にする(実行はしない)。
// 標準出力は SQL のみ。内訳・警告は標準エラー出力に出る。
const fs = require('node:fs');
const path = require('node:path');
const { SCHEMA_BY_KEY, normalize } = require('../Web/web/settings-schema');

/** config.yml のうち、「グループ:」の下に「  キー: 値」が並ぶ形(設定の対象)だけを読む簡易パーサ。 */
function parseConfig(text) {
    const out = new Map(); // 'group.key' -> raw string
    let group = null;
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
        if (/^\s*(#.*)?$/.test(line)) continue;
        let m = line.match(/^([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
        if (m) { group = m[1]; continue; }
        m = line.match(/^([A-Za-z0-9_-]+):\s*\S/);
        if (m) { group = null; continue; } // トップ階層の値(config-version など)は対象外
        m = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(.*)$/);
        if (m && group) out.set(`${group}.${m[1]}`, unquote(m[2]));
    }
    return out;
}

/** 値の文字列から、引用符と行末のコメントを取り除く。 */
function unquote(raw) {
    const v = raw.trim();
    if (v.startsWith('"')) {
        let s = '';
        for (let i = 1; i < v.length; i++) {
            const c = v[i];
            if (c === '\\' && i + 1 < v.length) { const n = v[++i]; s += n === 'n' ? '\n' : n === 't' ? '\t' : n; continue; }
            if (c === '"') return s;
            s += c;
        }
        return s;
    }
    if (v.startsWith("'")) {
        let s = '';
        for (let i = 1; i < v.length; i++) {
            if (v[i] === "'") { if (v[i + 1] === "'") { s += "'"; i++; continue; } return s; }
            s += v[i];
        }
        return s;
    }
    return v.replace(/\s+#.*$/, '').trim();
}

const sqlStr = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;

/** 旧 config.yml の文字列から { sql, applied, ignored, invalid } を作る。 */
function build(text, updatedBy = 'migration') {
    const cfg = parseConfig(text);
    const applied = [], invalid = [], ignored = [];
    for (const [key, raw] of cfg) {
        const def = SCHEMA_BY_KEY.get(key);
        if (!def) { ignored.push(key); continue; }
        try {
            applied.push({ key, value: normalize(def, raw), changed: normalize(def, raw) !== String(def.default) });
        } catch (e) {
            invalid.push({ key, raw, reason: e.message });
        }
    }
    const rows = applied.map((a) => `(${sqlStr(a.key)}, ${sqlStr(a.value)}, ${sqlStr(updatedBy)})`);
    const sql = rows.length === 0
        ? '-- 移せる設定がありませんでした\n'
        : `-- 旧 config.yml から移した共有設定(mce_settings)。${rows.length} 件\n` +
          'INSERT INTO mce_settings (setting_key, setting_value, updated_by) VALUES\n' + rows.join(',\n') + '\n' +
          'ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by);\n';
    return { sql, applied, ignored, invalid };
}

module.exports = { parseConfig, unquote, build };

if (require.main === module) {
    const file = process.argv[2];
    if (!file) {
        console.error('使い方: node 移行/settings-from-config.js <旧の config.yml> > settings.sql');
        process.exit(1);
    }
    const r = build(fs.readFileSync(path.resolve(file), 'utf8'));
    process.stdout.write(r.sql);
    const changed = r.applied.filter((a) => a.changed);
    console.error(`移す設定: ${r.applied.length} 件(うち既定値と違うもの ${changed.length} 件)`);
    for (const a of changed) console.error(`  ${a.key} = ${a.value}`);
    if (r.invalid.length) {
        console.error(`\n★ 値が不正で、移せなかった設定: ${r.invalid.length} 件(管理画面 /admin/settings で、手で直してください)`);
        for (const i of r.invalid) console.error(`  ${i.key}: 「${i.raw}」 ${i.reason}`);
    }
    console.error(`\n共有設定の対象外(新しい config.yml / 手作業で移すもの): ${r.ignored.length} 件`);
}
