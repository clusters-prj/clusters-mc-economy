package com.clustersprj.mceconomy.listener;

import com.clustersprj.mceconomy.MCEconomy;
import com.clustersprj.mceconomy.arena.ArenaManager;
import com.clustersprj.mceconomy.economy.EconomyManager;
import com.clustersprj.mceconomy.LoginBonusManager;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.event.player.PlayerQuitEvent;

import java.util.UUID;

/**
 * プレイヤーの行動に関するイベントを監視し、経済システムや特典処理へ仲介するリスナークラスです。
 * <p>
 * 主にプレイヤーのログイン時におけるアカウントの自動生成や、
 * ログインボーナスのチェックおよび配布処理をトリガーする責務を持ちます。
 * </p>
 */
public class PlayerListener implements Listener {
    private final MCEconomy plugin;
    private final EconomyManager economyManager;
    private final LoginBonusManager loginBonusManager;
    private final ArenaManager arenaManager;

    /**
     * PlayerListener を構築します。
     * プラグインのメインクラスから経済マネージャーおよびログインボーナスマネージャーを取得します。
     *
     * @param plugin MCEconomy プラグインのメインクラスインスタンス
     */
    public PlayerListener(MCEconomy plugin) {
        this.plugin = plugin;
        // EconomyManager は MCEconomy から取得するように変更
        this.economyManager = plugin.getEconomyManager(); // MCEconomyにgetterを追加するか、直接インスタンスを渡す
        this.loginBonusManager = plugin.getLoginBonusManager();
        this.arenaManager = plugin.getArenaManager();
    }

    /**
     * プレイヤーがサーバーに参加した際に呼び出されるイベントハンドラです。
     * <p>
     * ログインしたプレイヤーの経済アカウントが存在するか確認し、なければ自動的に新規作成します。
     * その後、該当プレイヤーに対するログインボーナスの受給資格をチェックし、条件を満たしていれば付与します。
     * </p>
     * <p>
     * <strong>注意:</strong> 他のプラグインによるログイン制御（キックやキャンセルなど）が
     * 確定した後の最終的な状態を監視するため、イベント優先度は {@link EventPriority#MONITOR} に設定されています。
     * </p>
     *
     * @param event プレイヤーの参加イベントオブジェクト
     */
    @EventHandler(priority = EventPriority.MONITOR)
    public void onPlayerJoin(PlayerJoinEvent event) {
        UUID uuid = event.getPlayer().getUniqueId();
        String name = event.getPlayer().getName();
        plugin.getDbTasks().run(uuid, () -> {
            economyManager.ensurePlayerAccount(uuid, name);
            loginBonusManager.checkAndGrantLoginBonus(uuid, name);
            plugin.getLogger().info("プレイヤー " + name + " のアカウントを確認しました");
        });
    }

    /**
     * ログアウトの前に、購入や在庫の出し入れの途中なら終わらせます。
     * このあと本人のデータが保存されるので、間に合わないと品物が消えてしまいます。
     */
    @EventHandler(priority = EventPriority.LOWEST)
    public void onPlayerQuit(PlayerQuitEvent event) {
        plugin.getDbTasks().finishItems(event.getPlayer());
    }

    /**
     * プレイヤーが死亡した際に呼び出されるイベントハンドラです。
     * <p>
     * キルしたプレイヤーがいる場合、アリーナ監視イベントの対戦カード・座標条件に一致するかを
     * {@link ArenaManager} に判定させ、一致すれば賞金付与・ベット精算を行わせます。
     * </p>
     *
     * @param event プレイヤーの死亡イベントオブジェクト
     */
    @EventHandler(priority = EventPriority.MONITOR)
    public void onPlayerDeath(PlayerDeathEvent event) {
        Player victim = event.getEntity();
        Player killer = victim.getKiller();
        arenaManager.checkKillTrigger(killer, victim);
    }

    /**
     * プレイヤーの移動を監視し、アリーナ範囲(円形)への出入りを {@link ArenaManager} に判定させます。
     * 対戦参加者以外の立ち入りはここでキャンセルされる可能性があります。
     *
     * @param event プレイヤーの移動イベントオブジェクト
     */
    @EventHandler(priority = EventPriority.HIGH)
    public void onPlayerMove(PlayerMoveEvent event) {
        arenaManager.handlePlayerMove(event);
    }

    /**
     * プレイヤー同士のダメージを監視し、アリーナ範囲(円形)内での対戦者同士のPvPを
     * WorldGuard等の地域フラグによる拒否より優先して許可します。
     *
     * @param event エンティティダメージイベントオブジェクト
     */
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onEntityDamageByEntity(EntityDamageByEntityEvent event) {
        arenaManager.handleEntityDamage(event);
    }
}
