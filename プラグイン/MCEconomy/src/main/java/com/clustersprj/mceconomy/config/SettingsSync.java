package com.clustersprj.mceconomy.config;

import com.clustersprj.mceconomy.MCEconomy;
import org.bukkit.scheduler.BukkitRunnable;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.Map;
import java.util.logging.Level;

/**
 * 共有DBの mce_settings テーブルから設定値を読み、{@link ConfigManager} の値を上書きするクラスです。
 * Web管理画面(/admin/settings)で変更した値が、全Minecraftサーバーへ自動的に反映されます。
 *
 * <p>DB接続情報・サーバーID・ログ設定など、サーバーごとに異なる/秘密の設定は対象外で、
 * 引き続き config.yml が唯一の設定元です。</p>
 */
public class SettingsSync {

    /** DBを確認する間隔(tick)。20tick = 1秒 */
    private static final long POLL_TICKS = 30 * 20L;

    private final MCEconomy plugin;
    private int lastCount = -1;

    public SettingsSync(MCEconomy plugin) {
        this.plugin = plugin;
    }

    /** 初回読み込みを行い、定期的な再読み込みを開始します（メインスレッドから呼ぶ）。 */
    public void start() {
        refresh();
        new BukkitRunnable() {
            @Override
            public void run() {
                refresh();
            }
        }.runTaskTimerAsynchronously(plugin, POLL_TICKS, POLL_TICKS);
    }

    /** DBの設定を読み直して反映します。失敗しても config.yml の値のまま動作を続けます。 */
    public void refresh() {
        Map<String, String> rows = new HashMap<>();
        try (Connection conn = plugin.getDatabaseManager().getConnection();
             PreparedStatement ps = conn.prepareStatement("SELECT setting_key, setting_value FROM mce_settings");
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                rows.put(rs.getString(1), rs.getString(2));
            }
        } catch (SQLException e) {
            plugin.getLogger().log(Level.WARNING, "共有設定(mce_settings)の読み込みに失敗しました。config.yml の値を使います", e);
            return;
        }
        int applied = plugin.getConfigManager().setOverrides(rows);
        if (applied != lastCount) {
            plugin.getLogger().info("共有設定(mce_settings)を " + applied + " 件反映しました");
            lastCount = applied;
        }
    }
}
