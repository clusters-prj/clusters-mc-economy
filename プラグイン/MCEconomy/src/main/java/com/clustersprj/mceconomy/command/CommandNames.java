package com.clustersprj.mceconomy.command;

import com.clustersprj.mceconomy.MCEconomy;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandMap;
import org.bukkit.command.PluginCommand;
import org.bukkit.configuration.ConfigurationSection;

import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * コマンド名を config.yml の {@code commands} で変えられるようにする。
 *
 * <p>plugin.yml には、内部の名前（キー: mce / mceadmin / shop / mcgovernment / skin / tools）で登録してある。
 * ここでは、起動の最後に、config.yml の {@code commands.<キー>.name} / {@code aliases} に合わせて、
 * コマンドの名前と別名を付け替える。名前を変えると、元の名前は使えなくなる。
 * 実行の処理（Executor）はキーで結びつけてあるので、名前を変えても、動きは変わらない。
 *
 * <p>名前の変更はコマンドの登録を作り直すので、反映には<b>サーバーの再起動</b>が必要（/mce reload では変わらない）。
 * メッセージの中の「/mce pay」などは、{@link #slash(String)} で、いまの名前に合わせて出す。
 */
public final class CommandNames {

    /** 内部のキーと、plugin.yml での既定の名前。 */
    public static final List<String> KEYS = List.of("mce", "mceadmin", "shop", "mcgovernment", "skin", "tools");

    /** Minecraft のコマンド名として無難な範囲（小文字の英数字・_ ・-）。 */
    private static final Pattern VALID = Pattern.compile("^[a-z0-9_-]{1,32}$");

    private static volatile CommandNames instance;

    private final MCEconomy plugin;
    /** キー → いまの名前（スラッシュなし）。 */
    private final Map<String, String> names = new LinkedHashMap<>();
    /** コマンドの実体 → キー（名前を変えたあとも、どのコマンドか分かるように）。 */
    private final Map<Command, String> keyByCommand = new IdentityHashMap<>();

    public CommandNames(MCEconomy plugin) {
        this.plugin = plugin;
        for (String key : KEYS) names.put(key, key);
        instance = this;
    }

    /** どこからでも使える参照（メッセージを組み立てる側用）。未初期化なら既定の名前で返る。 */
    public static String slashOf(String key) {
        CommandNames n = instance;
        return "/" + (n == null ? key : n.names.getOrDefault(key, key));
    }

    /** 「/いまの名前」。 */
    public String slash(String key) {
        return "/" + names.getOrDefault(key, key);
    }

    /** コマンドの実体から内部のキーを返す（名前を変えていても同じ）。見つからなければ、名前そのもの。 */
    public String keyOf(Command command) {
        String k = keyByCommand.get(command);
        return k != null ? k : command.getName().toLowerCase(Locale.ROOT);
    }

    /**
     * config.yml に合わせて、コマンド名・別名を付け替える。すべての Executor を設定し終えたあとに呼ぶ。
     * 設定が不正（使えない文字・他のコマンドと重複）なときは、その項目だけ既定のまま警告を出す。
     */
    public void apply() {
        ConfigurationSection root = plugin.getConfig().getConfigurationSection("commands");
        CommandMap commandMap = Bukkit.getCommandMap();
        Map<String, Command> known = commandMap.getKnownCommands();

        // まず、全部の実体を押さえる(名前を変えると getCommand(キー) では引けなくなる)
        Map<String, PluginCommand> cmds = new LinkedHashMap<>();
        for (String key : KEYS) {
            PluginCommand c = plugin.getCommand(key);
            if (c != null) {
                cmds.put(key, c);
                keyByCommand.put(c, key);
            }
        }

        // 設定を読み、使えるものだけ採用する。名前は、全コマンドを通して重複させない
        Map<String, String> wantName = new LinkedHashMap<>();
        Map<String, List<String>> wantAliases = new LinkedHashMap<>();
        java.util.Set<String> used = new java.util.HashSet<>();
        for (String key : cmds.keySet()) {
            ConfigurationSection sec = root == null ? null : root.getConfigurationSection(key);
            String name = sec == null ? key : sec.getString("name", key).trim().toLowerCase(Locale.ROOT);
            List<String> aliases = sec == null ? defaultAliases(cmds.get(key)) : new ArrayList<>(sec.getStringList("aliases"));
            if (!VALID.matcher(name).matches()) {
                plugin.getLogger().warning("commands." + key + ".name「" + name + "」は使えません(半角の英数字と _ - のみ、32文字まで)。既定の「" + key + "」を使います");
                name = key;
            }
            if (!used.add(name)) {
                plugin.getLogger().warning("commands." + key + ".name「" + name + "」は他のコマンドと重複しています。既定の「" + key + "」を使います");
                name = key;
                used.add(name);
            }
            List<String> okAliases = new ArrayList<>();
            for (String a : aliases) {
                String al = a == null ? "" : a.trim().toLowerCase(Locale.ROOT);
                if (!VALID.matcher(al).matches()) {
                    plugin.getLogger().warning("commands." + key + ".aliases「" + a + "」は使えません。無視します");
                } else if (!used.add(al)) {
                    plugin.getLogger().warning("commands." + key + ".aliases「" + al + "」は他のコマンドと重複しています。無視します");
                } else {
                    okAliases.add(al);
                }
            }
            wantName.put(key, name);
            wantAliases.put(key, okAliases);
        }

        for (Map.Entry<String, PluginCommand> e : cmds.entrySet()) {
            String key = e.getKey();
            PluginCommand cmd = e.getValue();
            String name = wantName.get(key);
            List<String> aliases = wantAliases.get(key);
            boolean same = cmd.getName().equals(name) && new ArrayList<>(cmd.getAliases()).equals(aliases);
            names.put(key, name);
            if (same) continue; // 変えないものは、触らない(既定のままなら、plugin.yml どおり)

            // 登録をいったん外して付け替え、登録し直す
            known.values().removeIf(c -> c == cmd);
            cmd.unregister(commandMap);
            cmd.setName(name);
            cmd.setLabel(name);
            cmd.setAliases(aliases);
            cmd.setUsage(cmd.getUsage().replaceFirst("^/" + java.util.regex.Pattern.quote(key), "/" + name));
            commandMap.register(plugin.getName().toLowerCase(Locale.ROOT), cmd);
            if (commandMap.getCommand(name) != cmd) {
                plugin.getLogger().warning("コマンド「/" + name + "」は、他のプラグインが先に使っています。「/" + plugin.getName().toLowerCase(Locale.ROOT) + ":" + name + "」で使えます");
            }
            plugin.getLogger().info("コマンド /" + key + " → /" + name + (aliases.isEmpty() ? "" : " (別名: " + String.join(", ", aliases) + ")"));
        }
    }

    private static List<String> defaultAliases(Command c) {
        return c == null ? Collections.emptyList() : new ArrayList<>(c.getAliases());
    }
}
