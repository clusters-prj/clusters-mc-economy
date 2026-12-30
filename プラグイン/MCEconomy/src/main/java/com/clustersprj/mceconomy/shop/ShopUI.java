package com.clustersprj.mceconomy.shop;

import com.clustersprj.mceconomy.MCEconomy;
import com.clustersprj.mceconomy.economy.EconomyManager;
import net.kyori.adventure.text.minimessage.MiniMessage;
import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.Player;
import org.bukkit.entity.Villager;
import org.bukkit.event.EventPriority;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.persistence.PersistentDataType;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * 統合版(Geyser)ユーザーの操作性にも配慮したチェスト型ショップUI
 */
public class ShopUI implements Listener {

    private final MCEconomy plugin;
    private final ShopManager shopManager;
    private final EconomyManager economyManager;
    private final String GUI_TITLE = ChatColor.DARK_BLUE + "ショップ";
    private final NamespacedKey shopNpcKey;
    private final NamespacedKey shopPriceKey;

    public ShopUI(MCEconomy plugin) {
        this.plugin = plugin;
        this.shopManager = plugin.getShopManager();
        this.economyManager = plugin.getEconomyManager(); // 既存のインスタンスを使用するように修正
        this.shopNpcKey = new NamespacedKey(plugin, "shop_npc_uuid");
        this.shopPriceKey = new NamespacedKey(plugin, "shop_price");
    }

    /**
     * 村人を右クリックした際にショップを開く
     */
    @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
    public void onEntityInteract(PlayerInteractEntityEvent event) {
        Player player = event.getPlayer();

        // メインハンド（右クリック）のみを処理対象とし、オフハンドでの重複処理を防ぐ
        if (event.getHand() != EquipmentSlot.HAND) return;

        if (!(event.getRightClicked() instanceof Villager)) return;

        UUID npcUuid = event.getRightClicked().getUniqueId();
        if (!shopManager.isShopNpc(npcUuid)) return;

        // 店のNPCなので、通常の取引画面は出さない。店の内容はDBから読み、読み終わったら開く
        event.setCancelled(true);
        if (plugin.getDbTasks().isMovingItems(player.getUniqueId())) return;
        plugin.getDbTasks().command(player, () -> {
            ShopManager.Shop shop = shopManager.getShop(npcUuid, plugin.getConfigManager().getServerId());
            if (shop == null) {
                send(player, "<red>ショップが見つかりません。");
                return;
            }
            plugin.getDbTasks().later(() -> {
                if (player.isOnline() && !player.isDead()) openShopGui(player, shop);
            });
        });
    }

    private void send(Player player, String message) {
        player.sendMessage(MiniMessage.miniMessage().deserialize(plugin.getConfigManager().getMessagePrefix() + message));
    }

    private void openShopGui(Player player, ShopManager.Shop shop) {
        // 3列(27スロット)のチェスト型GUIを作成
        Inventory gui = Bukkit.createInventory(null, 27, GUI_TITLE);

        // 背景埋め: 統合版での誤操作防止とデザイン向上のため
        ItemStack filler = new ItemStack(Material.GRAY_STAINED_GLASS_PANE);
        ItemMeta fillerMeta = filler.getItemMeta();
        if (fillerMeta != null) {
            fillerMeta.setDisplayName(" ");
            filler.setItemMeta(fillerMeta);
        }
        for (int i = 0; i < 27; i++) {
            gui.setItem(i, filler);
        }

        // 販売アイテムの生成
        Material mat = Material.matchMaterial(shop.getItemMaterial());
        if (mat == null) mat = Material.BARRIER;

        ItemStack shopItem = new ItemStack(mat);
        ItemMeta meta = shopItem.getItemMeta();
        if (meta != null) {
            meta.setDisplayName(ChatColor.GOLD + "" + ChatColor.BOLD + "商品を注文する");
            
            List<String> lore = new ArrayList<>();
            lore.add(ChatColor.GRAY + "アイテム: " + ChatColor.WHITE + mat.name());
            lore.add(""); // 空行を追加
            lore.add(ChatColor.WHITE + "価格: " + ChatColor.YELLOW + economyManager.formatMoney(shop.getPrice())); // formatMoneyで表示
            lore.add(ChatColor.WHITE + "在庫: " + ChatColor.GREEN + shop.getStock() + " 個");
            lore.add("");
            lore.add(ChatColor.AQUA + "▶ クリックで購入を確定");
            
            // アイテムにNPCのUUIDをタグとして埋め込む (購入時にDBから最新情報を引くため)
            meta.getPersistentDataContainer().set(shopNpcKey, PersistentDataType.STRING, shop.getNpcUuid().toString());
            // 表示した価格。クリックしたときに値上げされていないか確かめる
            meta.getPersistentDataContainer().set(shopPriceKey, PersistentDataType.INTEGER, shop.getPrice());
            
            meta.setLore(lore);
            shopItem.setItemMeta(meta);
        }

        // 中央のスロット(13)に配置
        gui.setItem(13, shopItem);
        player.openInventory(gui);
    }

    @EventHandler
    public void onInventoryClick(InventoryClickEvent event) {
        if (!event.getView().getTitle().equals(GUI_TITLE)) return;

        // 全ての操作をキャンセル (アイテムを持ち出せないようにする)
        event.setCancelled(true);

        // クリックされたアイテムの有効性チェック
        if (event.getRawSlot() != 13) return;
        ItemStack clicked = event.getCurrentItem();
        if (clicked == null || clicked.getType() == Material.AIR) return;

        Player player = (Player) event.getWhoClicked();
        ItemMeta meta = clicked.getItemMeta();
        if (meta == null) return;

        String uuidStr = meta.getPersistentDataContainer().get(shopNpcKey, PersistentDataType.STRING);
        Integer shownPrice = meta.getPersistentDataContainer().get(shopPriceKey, PersistentDataType.INTEGER);
        if (uuidStr == null || shownPrice == null) return;
        Material shownMaterial = clicked.getType();

        UUID npcUuid = UUID.fromString(uuidStr);
        if (plugin.getArenaManager().isHoldingItemsOf(player)) {
            // 試合が終わると手持ちが元に戻るので、買ったものが消えてしまう
            send(player, "<red>アリーナの試合中は購入できません。");
            return;
        }
        if (plugin.getDbTasks().isMovingItems(player.getUniqueId())) return; // 前のクリックの処理中
        plugin.getDbTasks().runItems(player, () -> buy(player, npcUuid, shownMaterial, shownPrice));
    }

    /**
     * 1個購入します(メインスレッドの外で実行)。
     * 画面に出ていた商品・価格と今の内容が違えば、購入せずに画面を更新します
     */
    private void buy(Player player, UUID npcUuid, Material shownMaterial, int shownPrice) throws Exception {
        String serverId = plugin.getConfigManager().getServerId();
        ShopManager.Shop shop = shopManager.getShop(npcUuid, serverId);
        if (shop == null) {
            send(player, "<red>ショップが見つかりません。");
            return;
        }
        if (!shop.hasStock(1)) {
            send(player, "<red>現在、在庫がありません。");
            return;
        }

        // 付与するアイテムは代金を動かす前に確定させる
        Material itemMaterial = Material.matchMaterial(shop.getItemMaterial());
        if (itemMaterial == null) {
            send(player, "<red>このショップの商品設定が不正です。管理者に連絡してください。");
            plugin.getLogger().warning("Invalid material '" + shop.getItemMaterial() + "' for shop " + npcUuid);
            return;
        }

        if (itemMaterial != shownMaterial || shop.getPrice() != shownPrice) {
            send(player, "<yellow>商品か価格が変わりました。代金は引き落とされていません。新しい内容を確認してください。");
            refreshGui(player, shop);
            return;
        }

        long itemPrice = shop.getPrice();
        if (itemPrice == 0 && !plugin.getConfigManager().isFreeShopAllowed()) {
            send(player, "<red>このサーバーでは、価格0の店は利用できません。");
            return;
        }
        long playerBalance = economyManager.getBalance(player.getUniqueId());
        if (playerBalance < itemPrice) {
            send(player, "<red>お金が足りません！ (必要: " + economyManager.formatMoney(itemPrice) + ", 所持: " + economyManager.formatMoney(playerBalance) + ")");
            return;
        }

        String ownerName = Bukkit.getOfflinePlayer(shop.getOwnerUUID()).getName();
        if (ownerName == null) ownerName = shop.getOwnerUUID().toString();

        switch (economyManager.purchaseFromShop(player.getUniqueId(), player.getName(), ownerName, shop, 1)) {
            case SHOP_CHANGED -> {
                send(player, "<red>売り切れたか、商品や価格が変わりました。店を開き直してください。");
                return;
            }
            case FAILED -> {
                send(player, "<red>購入処理に失敗しました。代金は引き落とされていません。");
                plugin.getLogger().warning("Purchase transaction failed for shop " + npcUuid + " (buyer: " + player.getName() + ")");
                return;
            }
            case OK -> { }
        }

        if (plugin.getDbTasks().sync(() -> ShopStockItems.give(player, itemMaterial, 1))) {
            send(player, "<yellow>インベントリが満杯だったため、商品を足元にドロップしました。");
        }
        // 表示用の税額。購入処理と同じ計算を使う（config の rounding_method に従う）
        send(player, "<green>" + economyManager.formatMoney(itemPrice) + " で " + itemMaterial.name() + " を購入しました！ "
                + "<gray>(内税" + plugin.getConfigManager().getTaxRate() + "%: " + economyManager.formatMoney(economyManager.calculateTax(itemPrice)) + " が政府に納められました)");

        // 店の画面を開いたままなら、最新の在庫数に更新する
        ShopManager.Shop freshShop = shopManager.getShop(npcUuid, serverId);
        if (freshShop != null) refreshGui(player, freshShop);
    }

    /** 店の画面を開いたままなら、shop の内容で開き直します */
    private void refreshGui(Player player, ShopManager.Shop shop) {
        plugin.getDbTasks().later(() -> {
            if (player.isOnline() && player.getOpenInventory().getTitle().equals(GUI_TITLE)) openShopGui(player, shop);
        });
    }
}
