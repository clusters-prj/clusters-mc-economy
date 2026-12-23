// 残高を動かす処理の共通部品(送金・ベット・購入)。必ずトランザクションの中で使う。
//
// 「残高を SELECT で確かめてから UPDATE する」だけでは、同時に届いた2つのリクエストが両方とも確認を通り、残高がマイナスになる。
// 残高の行を先にロックし、引き落としは残高が足りるときだけ成功する UPDATE で行う。

// 利用者に見せてよい業務エラー(残高不足など)か。DB のエラーや実装の誤り(TypeError など)は見せない。
const isUserFacing = (err) =>
    !!err && Object.getPrototypeOf(err) === Error.prototype && !err.code && !err.errno && !err.sqlState;

// mce_transactions.price_total は INT。1回の取引額がこれを超えると記録できない。
const MAX_TRANSFER = 2147483647n;

/**
 * 残高の行をロックして、uuid -> { balance(BigInt), player_name } を返す(口座が無ければ入らない)。
 * ロックの順番は常に UUID 順(Java 側の EconomyManager#sendMoney と同じ)。互いに送り合ったときのデッドロックを避けるため。
 */
async function lockBalances(conn, uuids) {
    const found = new Map();
    for (const uuid of [...new Set(uuids)].sort()) {
        const rows = await conn.query('SELECT balance, player_name FROM mce_balances WHERE uuid = ? FOR UPDATE', [uuid]);
        if (rows.length > 0) found.set(uuid, { balance: BigInt(rows[0].balance), player_name: rows[0].player_name });
    }
    return found;
}

/** 残高が足りるときだけ引き落とす。足りなければ Error を投げる(呼び出し側でロールバックする)。 */
async function debit(conn, uuid, amount) {
    const r = await conn.query('UPDATE mce_balances SET balance = balance - ? WHERE uuid = ? AND balance >= ?', [amount, uuid, amount]);
    if (r.affectedRows === 0) throw new Error('残高が不足しています');
}

const credit = async (conn, uuid, amount) => {
    const r = await conn.query('UPDATE mce_balances SET balance = balance + ? WHERE uuid = ?', [amount, uuid]);
    if (r.affectedRows === 0) throw new Error('受取先の口座が見つかりません');
};

/** 送金先を、名前または UUID から決める。削除済みの法人口座には送れない(所有者がいないため)。 */
async function resolveRecipient(conn, to) {
    const rows = await conn.query(`
        SELECT b.uuid, b.player_name
        FROM mce_balances b
        LEFT JOIN corporate_accounts c ON c.minecraft_uuid = b.uuid
        WHERE (b.player_name = ? OR b.uuid = ?) AND (c.minecraft_uuid IS NULL OR c.deleted_at IS NULL)
    `, [String(to), String(to)]);
    if (rows.length === 0) throw new Error('送金先のプレイヤーが見つかりませんでした');
    return rows[0];
}

module.exports = { isUserFacing, MAX_TRANSFER, lockBalances, debit, credit, resolveRecipient };
