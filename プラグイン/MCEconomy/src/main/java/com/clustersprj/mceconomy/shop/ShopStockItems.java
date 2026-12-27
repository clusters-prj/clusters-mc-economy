package com.clustersprj.mceconomy.shop;

import org.bukkit.Material;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.PlayerInventory;

import java.util.Collection;
import java.util.List;

/**
 * ショップの在庫と、プレイヤーの手持ちアイテムを出し入れする処理です。
 * <p>
 * 在庫は「種類と個数」しか保存しないため、扱うのは付加情報のないアイテムだけです。
 * エンチャント・名前つき・使いかけのものを受け取ると、素の新品に化けてしまいます。
 * 対象は手持ち36マスで、防具とオフハンドは含みません。メインスレッドで呼んでください。
 * </p>
 */
public final class ShopStockItems {

    private ShopStockItems() {
    }

    /** 手持ちにある、付加情報のない material の個数 */
    public static int count(PlayerInventory inv, Material material) {
        ItemStack plain = new ItemStack(material);
        int total = 0;
        for (ItemStack item : inv.getStorageContents()) {
            if (plain.isSimilar(item)) total += item.getAmount();
        }
        return total;
    }

    /** 手持ちにあと何個入るか */
    public static int room(PlayerInventory inv, Material material) {
        ItemStack plain = new ItemStack(material);
        int max = plain.getMaxStackSize();
        int total = 0;
        for (ItemStack item : inv.getStorageContents()) {
            if (item == null || item.getType().isAir()) total += max;
            else if (plain.isSimilar(item)) total += Math.max(0, max - item.getAmount());
        }
        return total;
    }

    /**
     * 手持ちから quantity 個を取り除きます。足りないときは何もせず false を返します。
     */
    public static boolean take(PlayerInventory inv, Material material, int quantity) {
        if (quantity <= 0 || count(inv, material) < quantity) return false;
        ItemStack plain = new ItemStack(material);
        int left = quantity;
        for (int slot = 0; slot < inv.getStorageContents().length && left > 0; slot++) {
            ItemStack item = inv.getItem(slot);
            if (!plain.isSimilar(item)) continue;
            int used = Math.min(left, item.getAmount());
            left -= used;
            if (used == item.getAmount()) {
                inv.setItem(slot, null);
            } else {
                item.setAmount(item.getAmount() - used);
                inv.setItem(slot, item);
            }
        }
        return true;
    }

    /**
     * quantity 個を渡します。入りきらない分と、受け取れない状態(死亡中など)のときは足元に落とします。
     *
     * @return 足元に落としたものがあれば true
     */
    public static boolean give(Player player, Material material, int quantity) {
        int max = material.getMaxStackSize();
        boolean dropped = false;
        for (int left = quantity; left > 0; left -= max) {
            dropped |= give(player, new ItemStack(material, Math.min(left, max)));
        }
        return dropped;
    }

    /** {@link #give(Player, Material, int)} の、1スタック分 */
    public static boolean give(Player player, ItemStack item) {
        // 死亡中の手持ちは復活で消えるので、入れずに落とす
        Collection<ItemStack> leftover = player.isDead() || !player.isOnline()
                ? List.of(item) : player.getInventory().addItem(item).values();
        for (ItemStack drop : leftover) {
            player.getWorld().dropItemNaturally(player.getLocation(), drop);
        }
        return !leftover.isEmpty();
    }
}
