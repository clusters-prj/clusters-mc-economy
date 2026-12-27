package com.clustersprj.mceconomy.arena;

import com.clustersprj.mceconomy.MCEconomy;
import com.clustersprj.mceconomy.database.DatabaseManager;
import com.clustersprj.mceconomy.economy.EconomyManager;
import com.clustersprj.mceconomy.government.GovernmentManager;

import java.math.BigInteger;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;

/**
 * アリーナの決着の記録と、賞金・ベットの精算を行います。
 * <p>
 * 「誰が勝ったか」を先に確定し、支払いは「まだ払っていないもの」をDBから探して行います。
 * 途中でDBエラーになったりサーバーが落ちたりしても、次の {@link #run()} が続きを払います。
 * 支払いと「支払い済み」の記録は同じトランザクションなので、二重には払われません
 * (複数のサーバーが同じDBを見ていても、イベントの行ロックで1台だけが払います)。
 * </p>
 */
final class ArenaSettlement {

    /** 決着したが、まだDBに記録できていない試合 */
    record Result(int eventId, String eventName, UUID winnerUuid, String winnerName) {
    }

    private final MCEconomy plugin;
    private final DatabaseManager dbManager;
    private final EconomyManager economyManager;
    private final GovernmentManager governmentManager;

    private final Map<Integer, Result> pending = new ConcurrentHashMap<>();
    /** 国庫不足を知らせた試合(再試行のたびにログを出さない) */
    private final Set<Integer> warnedShortage = ConcurrentHashMap.newKeySet();

    ArenaSettlement(MCEconomy plugin) {
        this.plugin = plugin;
        this.dbManager = plugin.getDatabaseManager();
        this.economyManager = plugin.getEconomyManager();
        this.governmentManager = plugin.getGovernmentManager();
    }

    /** 決着を受け付けます。同じ試合の2人目以降の勝者は無視します */
    boolean submit(Result result) {
        return pending.putIfAbsent(result.eventId(), result) == null;
    }

    /** まだ記録できていない試合のID(その時点の写し) */
    Set<Integer> pendingEventIds() {
        return new HashSet<>(pending.keySet());
    }

    boolean hasPending() {
        return !pending.isEmpty();
    }

    /** 決着の記録と、残っている支払いをすべて試します。失敗したものは次回に回します。どのスレッドからでも呼べます */
    synchronized void run() {
        for (Result result : new ArrayList<>(pending.values())) {
            try {
                boolean recorded = recordResult(result);
                pending.remove(result.eventId());
                if (recorded) announce(result);
            } catch (SQLException e) {
                plugin.getLogger().log(Level.WARNING, "アリーナの決着を記録できませんでした。後で再試行します: " + result.eventName(), e);
            }
        }

        for (int eventId : findUnsettledEvents()) {
            // 賞金と配当は別々に払う(国庫が足りなくても、ベットの配当は払えるように)
            inTransaction(eventId, "ベットの精算", conn -> settleBets(conn, eventId));
            inTransaction(eventId, "賞金の支払い", conn -> payPrize(conn, eventId));
        }
    }

    private void announce(Result result) {
        if (!plugin.isEnabled()) return; // 停止処理の中では、スケジューラが使えない
        plugin.getServer().getScheduler().runTask(plugin, () -> plugin.getServer().broadcastMessage(
                "§6[アリーナ] §f「" + result.eventName() + "」の勝者は §a" + result.winnerName() + " §fです！"));
    }

    /** @return 記録したら true。すでに終了・キャンセルされていたら false */
    private boolean recordResult(Result result) throws SQLException {
        try (Connection conn = dbManager.getConnection();
             PreparedStatement stmt = conn.prepareStatement(
                     "UPDATE mce_arena_events SET status = 'RESOLVED', winner_uuid = ?, resolved_at = NOW(), " +
                     "prize_status = IF(prize_amount > 0, 'PENDING', 'NONE') WHERE id = ? AND status = 'ACTIVE'")) {
            stmt.setString(1, result.winnerUuid().toString());
            stmt.setInt(2, result.eventId());
            return stmt.executeUpdate() > 0;
        }
    }

    private List<Integer> findUnsettledEvents() {
        List<Integer> ids = new ArrayList<>();
        try (Connection conn = dbManager.getConnection();
             PreparedStatement stmt = conn.prepareStatement(
                     "SELECT e.id FROM mce_arena_events e WHERE e.status = 'RESOLVED' AND e.winner_uuid IS NOT NULL " +
                     "AND (e.prize_status = 'PENDING' OR EXISTS " +
                     "(SELECT 1 FROM mce_arena_bets b WHERE b.event_id = e.id AND b.status = 'PLACED')) ORDER BY e.id");
             ResultSet rs = stmt.executeQuery()) {
            while (rs.next()) ids.add(rs.getInt("id"));
        } catch (SQLException e) {
            plugin.getLogger().log(Level.WARNING, "未払いのアリーナイベントを確認できませんでした", e);
        }
        return ids;
    }

    private interface Work {
        void run(Connection conn) throws SQLException;
    }

    private void inTransaction(int eventId, String label, Work work) {
        try (Connection conn = dbManager.getConnection()) {
            conn.setAutoCommit(false);
            try {
                work.run(conn);
                conn.commit();
            } catch (Exception e) {
                conn.rollback();
                plugin.getLogger().log(Level.WARNING, "アリーナの" + label + "に失敗しました。後で再試行します (イベントID " + eventId + ")", e);
            } finally {
                conn.setAutoCommit(true);
            }
        } catch (SQLException e) {
            plugin.getLogger().log(Level.WARNING, "アリーナの" + label + "でDBエラー。後で再試行します (イベントID " + eventId + ")", e);
        }
    }

    private void payPrize(Connection conn, int eventId) throws SQLException {
        String name;
        long prize;
        UUID winner;
        try (PreparedStatement stmt = conn.prepareStatement(
                "SELECT name, prize_amount, winner_uuid FROM mce_arena_events WHERE id = ? AND prize_status = 'PENDING' FOR UPDATE")) {
            stmt.setInt(1, eventId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) return; // 支払い済み
                name = rs.getString("name");
                prize = rs.getLong("prize_amount");
                winner = UUID.fromString(rs.getString("winner_uuid"));
            }
        }

        String winnerName = resolvePlayerName(conn, winner);
        if (!governmentManager.distributeGovernmentFunds(conn, winner, winnerName, prize, "アリーナ優勝賞金: " + name)) {
            if (warnedShortage.add(eventId)) {
                plugin.getLogger().warning("国庫の残高が足りないため、アリーナ「" + name + "」の賞金 " + prize
                        + " を " + winnerName + " に払えませんでした。国庫に入金されれば、自動で支払います");
            }
            return;
        }
        try (PreparedStatement stmt = conn.prepareStatement("UPDATE mce_arena_events SET prize_status = 'PAID' WHERE id = ?")) {
            stmt.setInt(1, eventId);
            stmt.executeUpdate();
        }
        warnedShortage.remove(eventId);
    }

    /**
     * ベットを精算します。的中者がいればパリミュチュエル方式（掛け金比率）で全額プールを分配、
     * いなければ全ベッターへ払い戻します。
     */
    private void settleBets(Connection conn, int eventId) throws SQLException {
        UUID winnerUuid;
        try (PreparedStatement stmt = conn.prepareStatement(
                "SELECT winner_uuid FROM mce_arena_events WHERE id = ? AND status = 'RESOLVED' FOR UPDATE")) {
            stmt.setInt(1, eventId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) return;
                winnerUuid = UUID.fromString(rs.getString("winner_uuid"));
            }
        }

        record Bet(int id, UUID bettor, boolean won, long amount) {
        }
        List<Bet> bets = new ArrayList<>();
        // 口座を触る順番をUUID順にそろえて、ほかの処理とのデッドロックを減らす
        try (PreparedStatement stmt = conn.prepareStatement(
                "SELECT id, bettor_uuid, predicted_uuid, amount FROM mce_arena_bets " +
                "WHERE event_id = ? AND status = 'PLACED' ORDER BY bettor_uuid, id FOR UPDATE")) {
            stmt.setInt(1, eventId);
            try (ResultSet rs = stmt.executeQuery()) {
                while (rs.next()) {
                    bets.add(new Bet(rs.getInt("id"), UUID.fromString(rs.getString("bettor_uuid")),
                            UUID.fromString(rs.getString("predicted_uuid")).equals(winnerUuid), rs.getLong("amount")));
                }
            }
        }

        BigInteger totalPool = BigInteger.ZERO;
        BigInteger winningPool = BigInteger.ZERO;
        for (Bet bet : bets) {
            totalPool = totalPool.add(BigInteger.valueOf(bet.amount()));
            if (bet.won()) winningPool = winningPool.add(BigInteger.valueOf(bet.amount()));
        }

        for (Bet bet : bets) {
            if (winningPool.signum() == 0) {
                pay(conn, bet.bettor(), bet.amount(), "ARENA_REFUND"); // 的中者なし: 全額払い戻し
                markBet(conn, bet.id(), "REFUNDED", bet.amount());
            } else if (bet.won()) {
                // 全額プール × (自分の掛け金 / 的中者の掛け金合計)。long で掛けるとあふれるので BigInteger を使う
                long payout = totalPool.multiply(BigInteger.valueOf(bet.amount())).divide(winningPool).longValueExact();
                pay(conn, bet.bettor(), payout, "ARENA_PAYOUT");
                markBet(conn, bet.id(), "WON", payout);
            } else {
                markBet(conn, bet.id(), "LOST", 0);
            }
        }
    }

    private void pay(Connection conn, UUID recipient, long amount, String itemId) throws SQLException {
        if (!economyManager.giveMoney(conn, recipient, resolvePlayerName(conn, recipient), amount)) {
            throw new SQLException("残高に加算できませんでした: " + recipient);
        }
        // 取引履歴の金額列は INT。超える分は上限で記録する(正しい額は mce_arena_bets.payout_amount に残る)
        long recorded = Math.min(amount, Integer.MAX_VALUE);
        try (PreparedStatement stmt = conn.prepareStatement(
                "INSERT INTO mce_transactions " +
                "(timestamp, server_id, buyer_uuid, owner_uuid, item_id, amount, price_total, tax_amount, net_profit) " +
                "VALUES (NOW(), 'ARENA', ?, ?, ?, 1, ?, 0, ?)")) {
            stmt.setString(1, recipient.toString());
            stmt.setString(2, recipient.toString());
            stmt.setString(3, itemId);
            stmt.setLong(4, recorded);
            stmt.setLong(5, recorded);
            stmt.executeUpdate();
        }
    }

    private String resolvePlayerName(Connection conn, UUID uuid) throws SQLException {
        try (PreparedStatement stmt = conn.prepareStatement("SELECT player_name FROM mce_balances WHERE uuid = ?")) {
            stmt.setString(1, uuid.toString());
            try (ResultSet rs = stmt.executeQuery()) {
                if (rs.next()) return rs.getString("player_name");
            }
        }
        return uuid.toString();
    }

    private void markBet(Connection conn, int betId, String status, long payoutAmount) throws SQLException {
        try (PreparedStatement stmt = conn.prepareStatement(
                "UPDATE mce_arena_bets SET status = ?, payout_amount = ? WHERE id = ?")) {
            stmt.setString(1, status);
            stmt.setLong(2, payoutAmount);
            stmt.setInt(3, betId);
            stmt.executeUpdate();
        }
    }
}
