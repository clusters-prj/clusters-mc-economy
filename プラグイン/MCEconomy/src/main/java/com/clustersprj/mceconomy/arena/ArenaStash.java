package com.clustersprj.mceconomy.arena;

import org.bukkit.GameMode;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.Plugin;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;

/**
 * アリーナの試合中に預かる持ち物を、プレイヤー本人のセーブデータ(PersistentDataContainer)に保存します。
 * <p>
 * 手持ちと同じファイルに同時に書かれるため、サーバーがいつ落ちても
 * 「手持ちは試合前・預かりなし」か「手持ちは貸し出し装備・預かりあり」のどちらかになり、
 * 持ち物が消えたり増えたりしません。別のファイルやDBに置くと、この組がずれます。
 * </p>
 */
final class ArenaStash {

    private static final int FORMAT = 1;

    private final NamespacedKey key;

    ArenaStash(Plugin plugin) {
        this.key = new NamespacedKey(plugin, "arena_stash");
    }

    /** 預かっている内容 */
    record Contents(int eventId, GameMode gameMode, ItemStack[] items) {
    }

    boolean exists(Player player) {
        return player.getPersistentDataContainer().has(key, PersistentDataType.BYTE_ARRAY);
    }

    /** 手持ち(防具・オフハンドを含む)とゲームモードを書き込みます。手持ちはまだ変えません */
    void save(Player player, int eventId) throws IOException {
        ItemStack[] items = player.getInventory().getContents();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (DataOutputStream out = new DataOutputStream(bytes)) {
            out.writeInt(FORMAT);
            out.writeInt(eventId);
            out.writeUTF(player.getGameMode().name());
            out.writeInt(items.length);
            for (ItemStack item : items) {
                byte[] data = item == null || item.getType().isAir() ? new byte[0] : item.serializeAsBytes();
                out.writeInt(data.length);
                out.write(data);
            }
        }
        player.getPersistentDataContainer().set(key, PersistentDataType.BYTE_ARRAY, bytes.toByteArray());
    }

    /** 預かっている内容を読みます。なければ null */
    Contents load(Player player) throws IOException {
        PersistentDataContainer container = player.getPersistentDataContainer();
        byte[] bytes = container.get(key, PersistentDataType.BYTE_ARRAY);
        if (bytes == null) return null;
        try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(bytes))) {
            int format = in.readInt();
            if (format != FORMAT) throw new IOException("未対応の形式です: " + format);
            int eventId = in.readInt();
            GameMode gameMode = GameMode.valueOf(in.readUTF());
            ItemStack[] items = new ItemStack[in.readInt()];
            for (int i = 0; i < items.length; i++) {
                byte[] data = new byte[in.readInt()];
                in.readFully(data);
                if (data.length > 0) items[i] = ItemStack.deserializeBytes(data);
            }
            return new Contents(eventId, gameMode, items);
        }
    }

    void clear(Player player) {
        player.getPersistentDataContainer().remove(key);
    }
}
