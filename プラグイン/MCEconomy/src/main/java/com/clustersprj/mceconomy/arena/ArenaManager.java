package com.clustersprj.mceconomy.arena;

import com.clustersprj.mceconomy.MCEconomy;
import com.clustersprj.mceconomy.database.DatabaseManager;
import org.bukkit.Bukkit;
import org.bukkit.GameMode;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.entity.Player;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.player.PlayerMoveEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.PlayerInventory;

import java.io.IOException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;

/**
 * アリーナ監視イベント（Webで事前登録された対戦カードが指定座標・半径内でキルされたら
 * 政府から賞金を付与し、優勝者予想ベットを精算する）を扱うマネージャークラスです。
 */
public class ArenaManager {

    // 押し出し先を境界からどれだけ外側に置くか（ブロック）
    private static final double EJECT_MARGIN = 2.0;
    // 押し出し先の足場を探すとき、元のY座標から何ブロック下まで許容するか
    // （段差1〜数ブロックの地形で、いきなり山の頂上へ飛ばされないようにするため）
    private static final int EJECT_MAX_DROP = 4;

    private final MCEconomy plugin;
    private final DatabaseManager dbManager;
    private final ArenaStash stash;
    private final ArenaSettlement settlement;

    // ゾーン監視用キャッシュ（PlayerMoveEvent/EntityDamageByEntityEvent は高頻度なのでDBを毎回叩かない）
    private final Map<Integer, CachedEvent> activeEventsCache = new ConcurrentHashMap<>();
    // イベント一覧を1度でもDBから読めたか。読める前は「試合が終わった」と判断できないので、持ち物を返さない
    private boolean cacheReady = false;
    // 一覧を読み出している最中か
    private boolean refreshing = false;
    // 読み出した一覧から除く試合（決着済み。DBにはまだ反映されていないかもしれない）
    private Set<Integer> decided = new HashSet<>();
    // 読み出せない預かりデータがあるプレイヤー（0.5秒ごとに同じエラーを出さないため）
    private final Set<UUID> brokenStashes = new HashSet<>();
    // 立ち入り拒否メッセージの連投防止（プレイヤーUUID -> 最終送信時刻）
    private final Map<UUID, Long> blockedWarnings = new ConcurrentHashMap<>();

    public ArenaManager(MCEconomy plugin) {
        this.plugin = plugin;
        this.dbManager = plugin.getDatabaseManager();
        this.stash = new ArenaStash(plugin);
        this.settlement = new ArenaSettlement(plugin);
    }

    /**
     * アリーナイベントのキャッシュを定期更新するスケジューラと、
     * 範囲内に居るプレイヤーを定期的に走査するスケジューラを開始します。
     * <p>
     * キャッシュ更新はWeb管理画面での新規作成・キャンセルを検知し、ゾーン監視の状態を最新に保ちます。
     * 走査の方は {@link PlayerMoveEvent} を取りこぼした場合（テレポート、ログイン、
     * ノックバック、その場から動かない等）の保険として、範囲内に残っている部外者を押し出します。
     * </p>
     */
    public void startZoneWatcher() {
        applyActiveEvents(loadActiveEvents());
        plugin.getServer().getScheduler().runTaskTimer(plugin, this::refreshActiveEventsCache, 100L, 100L); // 5秒ごと
        plugin.getServer().getScheduler().runTaskTimer(plugin, this::sweepPlayersInZones, 20L, 10L); // 0.5秒ごと
        // 前回払い切れなかった賞金・配当を払う。起動直後と、その後1分ごと
        plugin.getServer().getScheduler().runTaskTimerAsynchronously(plugin, settlement::run, 40L, 1200L);
    }

    /**
     * オンラインプレイヤー全員を走査し、アリーナ範囲内に居る者を処理します。
     * 参加者なら入場処理を、部外者なら範囲外へ押し出します。
     * 試合が終わっているのに持ち物を預かったままの人には、ここで返します。
     */
    private void sweepPlayersInZones() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            returnItemsIfMatchEnded(player);
            Location loc = player.getLocation();
            for (CachedEvent arenaEvent : activeEventsCache.values()) {
                if (!isWithinRadius(arenaEvent, loc)) continue;

                if (arenaEvent.participants.contains(player.getUniqueId())) {
                    enterMatch(player, arenaEvent); // 初回のみ退避処理が走る
                } else if (!isAllowedToBypass(player)) {
                    player.teleport(findEjectLocation(arenaEvent, loc));
                    warnBlocked(player, arenaEvent);
                }
                break;
            }
        }
    }

    private boolean isAllowedToBypass(Player player) {
        return player.hasPermission("mce.arena.bypass") || player.isOp();
    }

    private static final class CachedEvent {
        int id;
        String name;
        String world;
        double x, y, z, radius;
        String loadout; // 1行1アイテムの「MATERIAL:個数」。無ければnull
        Set<UUID> participants = new HashSet<>();
    }

    /**
     * ACTIVEなアリーナイベント一覧をDBから取得し(別スレッド)、ゾーン監視用キャッシュを更新します(メインスレッド)。
     * キャッシュから外れた（解決/キャンセルされた）イベントの参加者には、次の走査で持ち物を返します。
     */
    private void refreshActiveEventsCache() {
        if (refreshing) return; // DBが遅く、前回の読み出しがまだ終わっていない
        refreshing = true;

        // 決着の記録が終わっていない試合は、DBではまだ ACTIVE に見えるので除く。
        // 読み出しの最中に決着した試合は checkKillTrigger がここに加える
        decided = settlement.pendingEventIds();
        if (!decided.isEmpty()) runSettlementAsync();

        plugin.getServer().getScheduler().runTaskAsynchronously(plugin, () -> {
            Map<Integer, CachedEvent> latest = loadActiveEvents();
            plugin.getDbTasks().later(() -> {
                refreshing = false;
                applyActiveEvents(latest);
            });
        });
    }

    /** @return 読み出せなければ null */
    private Map<Integer, CachedEvent> loadActiveEvents() {
        Map<Integer, CachedEvent> latest = new HashMap<>();
        try (Connection conn = dbManager.getConnection()) {
            try (PreparedStatement stmt = conn.prepareStatement(
                    "SELECT id, name, world, center_x, center_y, center_z, radius, loadout FROM mce_arena_events WHERE status = 'ACTIVE'");
                 ResultSet rs = stmt.executeQuery()) {
                while (rs.next()) {
                    CachedEvent e = new CachedEvent();
                    e.id = rs.getInt("id");
                    e.name = rs.getString("name");
                    e.world = rs.getString("world");
                    e.x = rs.getDouble("center_x");
                    e.y = rs.getDouble("center_y");
                    e.z = rs.getDouble("center_z");
                    e.radius = rs.getDouble("radius");
                    e.loadout = rs.getString("loadout");
                    latest.put(e.id, e);
                }
            }

            if (!latest.isEmpty()) {
                try (PreparedStatement stmt = conn.prepareStatement(
                        "SELECT event_id, minecraft_uuid FROM mce_arena_participants WHERE event_id IN (" +
                        String.join(",", latest.keySet().stream().map(String::valueOf).toArray(String[]::new)) + ")");
                     ResultSet rs = stmt.executeQuery()) {
                    while (rs.next()) {
                        CachedEvent e = latest.get(rs.getInt("event_id"));
                        if (e != null) {
                            e.participants.add(UUID.fromString(rs.getString("minecraft_uuid")));
                        }
                    }
                }
            }
        } catch (SQLException | RuntimeException e) {
            plugin.getLogger().log(Level.WARNING, "アリーナイベントキャッシュ更新エラー", e);
            return null;
        }
        return latest;
    }

    private void applyActiveEvents(Map<Integer, CachedEvent> latest) {
        if (latest == null) return; // 読めなかったときは、前の内容のまま続ける
        latest.keySet().removeAll(decided);
        activeEventsCache.clear();
        activeEventsCache.putAll(latest);
        cacheReady = true;
    }

    private void runSettlementAsync() {
        plugin.getServer().getScheduler().runTaskAsynchronously(plugin, settlement::run);
    }

    /**
     * サーバー停止・プラグイン無効化時の後始末です。DBを切断する前に呼んでください。
     * <p>
     * オンラインの参加者に持ち物を返し、記録できていない決着があれば記録します。
     * オフラインや死亡中の人の持ち物は本人のセーブデータに残っているので、次にログインしたときに返ります。
     * </p>
     */
    public void shutdown() {
        for (Player player : Bukkit.getOnlinePlayers()) {
            if (stash.exists(player) && !player.isDead()) returnItems(player);
        }
        if (settlement.hasPending()) settlement.run();
    }

    /**
     * killer が victim を倒した際に呼び出され、ACTIVEなアリーナイベントの対戦カード・
     * 発生位置に一致するものがあれば、そのイベントを解決（賞金付与＋ベット精算）します。
     *
     * @param killer キルしたプレイヤー（nullの場合は何もしない）
     * @param victim 死亡したプレイヤー
     */
    public void checkKillTrigger(Player killer, Player victim) {
        if (killer == null || victim == null) return;
        if (killer.getUniqueId().equals(victim.getUniqueId())) return;

        for (CachedEvent event : activeEventsCache.values()) {
            if (!event.participants.contains(killer.getUniqueId())) continue;
            if (!event.participants.contains(victim.getUniqueId())) continue;
            if (!isWithinRadius(event, victim.getLocation())) continue;

            // 記録と支払いは、ゲームを止めないよう非同期で行う。失敗しても再試行される
            if (settlement.submit(new ArenaSettlement.Result(event.id, event.name, killer.getUniqueId(), killer.getName()))) {
                activeEventsCache.remove(event.id);
                decided.add(event.id);
                runSettlementAsync();
            }
        }
    }

    private boolean isWithinRadius(CachedEvent event, Location loc) {
        return isWithinRadius(loc, event.world, event.x, event.y, event.z, event.radius);
    }

    // 円柱判定（Y座標は無視し、水平距離のみで判定する）
    // 段差や崖からの落下でも、着地点の高さに関わらず水平位置だけで境界を判定するため。
    // WorldGuardの円形リージョンが表現できないのと同じ「XZ平面の円」を再現している。
    private boolean isWithinRadius(Location loc, String world, double x, double y, double z, double radius) {
        if (loc.getWorld() == null || !loc.getWorld().getName().equals(world)) return false;
        double dx = loc.getX() - x;
        double dz = loc.getZ() - z;
        return (dx * dx + dz * dz) <= (radius * radius);
    }

    // ==========================================
    // ゾーン監視: 立ち入り制限・サバイバル化・インベントリ退避
    // ==========================================

    /**
     * プレイヤーの移動を監視し、アリーナ範囲(円形)への出入りを制御します。
     * <p>
     * 対戦参加者が範囲内に入った場合はサバイバル化＋インベントリ退避を行い、
     * 参加者以外（かつ {@code mce.arena.bypass} 権限を持たない者）の立ち入りは押し戻します。
     * </p>
     *
     * @param event Bukkitのプレイヤー移動イベント。立ち入り拒否時は直接キャンセルします。
     */
    public void handlePlayerMove(PlayerMoveEvent event) {
        if (activeEventsCache.isEmpty()) return;
        Location to = event.getTo();
        if (to == null) return;

        Player player = event.getPlayer();
        for (CachedEvent arenaEvent : activeEventsCache.values()) {
            if (!isWithinRadius(arenaEvent, to)) continue;

            if (arenaEvent.participants.contains(player.getUniqueId())) {
                enterMatch(player, arenaEvent); // 初回のみ退避処理が走る
            } else if (!isAllowedToBypass(player)) {
                // 侵入した瞬間だけでなく、範囲内にいる限り毎回外へ押し出す
                // （落下や勢いで一度入られると以降スキップされてしまうのを防ぐ）
                event.setTo(findEjectLocation(arenaEvent, to));
                warnBlocked(player, arenaEvent);
            }
            return;
        }
    }

    /**
     * 指定地点から見て、アリーナ範囲の外側へ押し出した位置を返します。
     * <p>
     * 中心から見た放射方向（＝境界までの最短経路）にそのまま出すので、
     * 円周のどの角度から侵入されても最短距離で範囲外へ出ます。
     * Y座標は押し出し先の地形に合わせて足場のある高さを探し直します
     * （そのままのYだと壁や山の内部に埋まり、サーバー側に押し戻されて
     * 結果的に範囲内へ戻されてしまうため）。
     * </p>
     */
    private Location findEjectLocation(CachedEvent event, Location loc) {
        double dx = loc.getX() - event.x;
        double dz = loc.getZ() - event.z;
        double distance = Math.sqrt(dx * dx + dz * dz);

        // 中心にぴったり重なっている場合は適当な方向へ逃がす
        if (distance < 0.001) {
            dx = 1.0;
            dz = 0.0;
            distance = 1.0;
        }

        double targetDistance = event.radius + EJECT_MARGIN; // 境界のすぐ外側
        double newX = event.x + (dx / distance) * targetDistance;
        double newZ = event.z + (dz / distance) * targetDistance;

        World world = loc.getWorld();
        double safeY = findStandableY(world, newX, newZ, loc.getY());
        return new Location(world, newX, safeY, newZ, loc.getYaw(), loc.getPitch());
    }

    /**
     * 指定XZで立てる高さ（足元が固体で、体2ブロック分が通り抜けられる高さ）を探します。
     * <p>
     * 元のYの少し下までを先に見て、見つからなければ上へ探していきます。
     * 段差程度なら元の高さのまま／少し下に降りるだけで済み、壁や山の中に
     * 埋まる位置だった場合はその上の地面まで持ち上げられます。
     * </p>
     *
     * @return 足を置く高さ。適切な足場が見つからない場合は地表の高さ
     */
    private double findStandableY(World world, double x, double z, double preferredY) {
        int bx = (int) Math.floor(x);
        int bz = (int) Math.floor(z);
        int minY = world.getMinHeight() + 1;
        int maxY = world.getMaxHeight() - 2;
        int startY = Math.max(minY, Math.min(maxY, (int) Math.floor(preferredY)));

        // 元の高さから少し下まで（段差を降りる程度の範囲）
        for (int y = startY; y >= Math.max(minY, startY - EJECT_MAX_DROP); y--) {
            if (isStandable(world, bx, y, bz)) return y;
        }
        // 見つからなければ上方向（壁・山の内部に埋まっているケース）
        for (int y = startY + 1; y <= maxY; y++) {
            if (isStandable(world, bx, y, bz)) return y;
        }
        // 空中に浮いた土地なども考慮し、最後は地表へ
        return world.getHighestBlockYAt(bx, bz) + 1.0;
    }

    /**
     * 足元が固体で、体2ブロック分が空いていて安全に立てるかを判定します。
     */
    private boolean isStandable(World world, int x, int y, int z) {
        Block ground = world.getBlockAt(x, y - 1, z);
        if (!ground.getType().isSolid()) return false;
        if (isDangerous(ground.getType())) return false;

        Block feet = world.getBlockAt(x, y, z);
        Block head = world.getBlockAt(x, y + 1, z);
        if (!feet.isPassable() || !head.isPassable()) return false;
        return !isDangerous(feet.getType()) && !isDangerous(head.getType());
    }

    private boolean isDangerous(Material material) {
        return material == Material.LAVA
                || material == Material.FIRE
                || material == Material.SOUL_FIRE
                || material == Material.MAGMA_BLOCK
                || material == Material.CAMPFIRE
                || material == Material.SOUL_CAMPFIRE;
    }

    /**
     * 立ち入り拒否メッセージを送ります（毎tick押し出されるためチャット連投を防ぐ）。
     */
    private void warnBlocked(Player player, CachedEvent event) {
        long now = System.currentTimeMillis();
        Long lastWarned = blockedWarnings.get(player.getUniqueId());
        if (lastWarned != null && now - lastWarned < 3000L) return;

        blockedWarnings.put(player.getUniqueId(), now);
        player.sendMessage("§c[アリーナ] §f対戦中のため立ち入りできません（「" + event.name + "」）");
    }

    /**
     * プレイヤー同士のダメージを監視し、アリーナ範囲(円形)内では対戦者同士のPvPを
     * WorldGuard等の地域フラグに関係なく許可します（WorldGuardは円形リージョンを扱えないため）。
     *
     * @param event Bukkitのエンティティダメージイベント
     */
    public void handleEntityDamage(EntityDamageByEntityEvent event) {
        if (!event.isCancelled()) return; // 元々許可されているならそのまま
        if (activeEventsCache.isEmpty()) return;
        if (!(event.getEntity() instanceof Player) || !(event.getDamager() instanceof Player)) return;

        Player victim = (Player) event.getEntity();
        Player damager = (Player) event.getDamager();

        for (CachedEvent arenaEvent : activeEventsCache.values()) {
            if (!arenaEvent.participants.contains(victim.getUniqueId())) continue;
            if (!arenaEvent.participants.contains(damager.getUniqueId())) continue;
            if (!isWithinRadius(arenaEvent, victim.getLocation())) continue;
            if (!isWithinRadius(arenaEvent, damager.getLocation())) continue;

            event.setCancelled(false);
            return;
        }
    }

    private void enterMatch(Player player, CachedEvent event) {
        if (stash.exists(player) || player.isDead()) return; // 既に預かっている
        // 購入や在庫の出し入れの途中なら、終わるのを待つ（0.5秒ごとに呼ばれるので、次の機会に入る）
        if (plugin.getDbTasks().isMovingItems(player.getUniqueId())) return;

        // カーソルやクラフト枠にあるアイテムを手持ちに戻してから預かる
        player.closeInventory();
        try {
            stash.save(player, event.id);
        } catch (IOException | RuntimeException e) {
            // 預かれないまま手持ちを消すと失われるので、何もしない
            if (brokenStashes.add(player.getUniqueId())) {
                plugin.getLogger().log(Level.SEVERE, "アリーナ: " + player.getName() + " の持ち物を預かれませんでした", e);
            }
            return;
        }

        PlayerInventory inv = player.getInventory();
        inv.clear();
        player.setGameMode(GameMode.SURVIVAL);
        giveLoadout(player, event);
        player.sendMessage("§6[アリーナ] §f「" + event.name + "」の対戦エリアに入りました。持ち物は試合終了後に返却されます。");
    }

    /**
     * イベントに設定された初期装備を配布します。防具は対応スロットへ、盾は左手へ自動で装備し、
     * それ以外はインベントリへ入れます。不正なアイテムIDの行は警告ログを出して読み飛ばします。
     */
    private void giveLoadout(Player player, CachedEvent event) {
        if (event.loadout == null || event.loadout.isBlank()) return;

        PlayerInventory inv = player.getInventory();
        for (String line : event.loadout.split("\\R")) {
            String[] parts = line.trim().split(":");
            Material material = Material.matchMaterial(parts[0]);
            if (material == null || material.isAir() || !material.isItem()) {
                plugin.getLogger().warning("アリーナ初期装備に不正なアイテムIDがあります(" + event.name + "): " + line);
                continue;
            }
            int amount = 1;
            if (parts.length > 1) {
                try {
                    amount = Math.max(1, Integer.parseInt(parts[1].trim()));
                } catch (NumberFormatException ignored) {
                    // 個数が読めなければ1個として扱う
                }
            }
            ItemStack item = new ItemStack(material, Math.min(amount, material.getMaxStackSize()));

            String name = material.name();
            if (name.endsWith("_HELMET") && isEmpty(inv.getHelmet())) {
                inv.setHelmet(item);
            } else if (name.endsWith("_CHESTPLATE") && isEmpty(inv.getChestplate())) {
                inv.setChestplate(item);
            } else if (name.endsWith("_LEGGINGS") && isEmpty(inv.getLeggings())) {
                inv.setLeggings(item);
            } else if (name.endsWith("_BOOTS") && isEmpty(inv.getBoots())) {
                inv.setBoots(item);
            } else if (material == Material.SHIELD && isEmpty(inv.getItemInOffHand())) {
                inv.setItemInOffHand(item);
            } else {
                inv.addItem(item);
            }
        }
    }

    private boolean isEmpty(ItemStack item) {
        return item == null || item.getType().isAir();
    }

    /** 持ち物を預かっている間(試合中)か。手持ちは貸し出しの初期装備なので、店の在庫などに移させてはいけない */
    public boolean isHoldingItemsOf(Player player) {
        return stash.exists(player);
    }

    /**
     * 預かっている持ち物を、試合が終わっていれば返します。
     * <p>
     * 死亡中は返しません。死亡処理が手持ちを空にするため、返したものまで消えてしまいます。
     * 復活したあとの走査で返します。ログアウト・再起動をまたいだ人も、ログイン後の走査で返ります。
     * </p>
     */
    private void returnItemsIfMatchEnded(Player player) {
        if (!cacheReady || !stash.exists(player) || player.isDead()) return;
        if (plugin.getDbTasks().isMovingItems(player.getUniqueId())) return;
        if (brokenStashes.contains(player.getUniqueId())) return;
        try {
            ArenaStash.Contents contents = stash.load(player);
            if (contents == null || activeEventsCache.containsKey(contents.eventId())) return; // 試合中
        } catch (IOException | RuntimeException e) {
            reportBroken(player, e);
            return;
        }
        returnItems(player);
    }

    private void returnItems(Player player) {
        ArenaStash.Contents contents;
        try {
            contents = stash.load(player);
        } catch (IOException | RuntimeException e) {
            reportBroken(player, e);
            return;
        }
        if (contents == null) return;

        player.closeInventory(); // カーソルに持った貸し出し装備が、返却後に残らないように
        player.getInventory().setContents(contents.items());
        player.setGameMode(contents.gameMode());
        stash.clear(player);
        player.sendMessage("§6[アリーナ] §f試合が終了しました。持ち物を返却しました。");
    }

    /** 読み出せなくても、預かりデータは消さずに残す */
    private void reportBroken(Player player, Exception e) {
        if (brokenStashes.add(player.getUniqueId())) {
            plugin.getLogger().log(Level.SEVERE, "アリーナ: " + player.getName() + " の預かった持ち物を読み出せませんでした(データは残してあります)", e);
        }
    }
}
