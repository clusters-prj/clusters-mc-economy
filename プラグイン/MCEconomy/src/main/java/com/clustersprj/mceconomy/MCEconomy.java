package com.clustersprj.mceconomy;

import com.clustersprj.mceconomy.arena.ArenaManager;
import com.clustersprj.mceconomy.build.BuildRewardManager;
import com.clustersprj.mceconomy.command.CommandManager;
import com.clustersprj.mceconomy.command.CommandNames;
import com.clustersprj.mceconomy.command.GovernmentCommand;
import com.clustersprj.mceconomy.command.ShopCommand;
import com.clustersprj.mceconomy.command.SkinCommand;
import com.clustersprj.mceconomy.command.ToolsCommand;
import com.clustersprj.mceconomy.config.ConfigManager;
import com.clustersprj.mceconomy.config.SettingsSync;
import com.clustersprj.mceconomy.economy.EconomyManager;
import com.clustersprj.mceconomy.database.DatabaseManager;
import com.clustersprj.mceconomy.government.GovernmentManager;
import com.clustersprj.mceconomy.link.LinkManager;
import com.clustersprj.mceconomy.shop.ShopManager;
import com.clustersprj.mceconomy.shop.ShopUI; // 追加
import com.clustersprj.mceconomy.skin.SkinListener;
import com.clustersprj.mceconomy.skin.SkinManager;
import com.clustersprj.mceconomy.tool.ToolGUI;
import com.clustersprj.mceconomy.tool.ToolManager;
import com.clustersprj.mceconomy.tool.ToolPermissionListener;
import com.clustersprj.mceconomy.listener.PlayerListener;
import com.clustersprj.mceconomy.util.DbTasks;
import org.bukkit.Bukkit;
import org.bukkit.plugin.java.JavaPlugin;

import java.util.logging.Level;

public class MCEconomy extends JavaPlugin {

    private static MCEconomy instance;
    private ConfigManager configManager;
    private DatabaseManager databaseManager;
    private EconomyManager economyManager; // 追加
    private CommandManager commandManager;
    private CommandNames commandNames;
    private ShopManager shopManager; // 追加
    private GovernmentManager governmentManager;
    private LinkManager linkManager; // 追加
    private SkinManager skinManager; // 追加
    private ToolManager toolManager;
    private SettingsSync settingsSync;
    private ToolGUI toolGui;
    private LoginBonusManager loginBonusManager; // 追加
    private ArenaManager arenaManager; // 追加
    private DbTasks dbTasks;
    private BuildRewardManager buildRewardManager; // 追加

    @Override
    public void onEnable() {
        instance = this;

        getLogger().info("===================================");
        getLogger().info("Clusters MC Economy v" + getDescription().getVersion() + " を読み込み中...");
        getLogger().info("===================================");

        try {
            // Config loading
            this.configManager = new ConfigManager(this);
            configManager.loadConfig();
            getLogger().info("✓ 設定ファイルを読み込みました");

            // Database initialization
            this.databaseManager = new DatabaseManager(this, configManager);
            databaseManager.initialize();
            getLogger().info("✓ データベースに接続しました");

            this.dbTasks = new DbTasks(this);

            // Create tables
            databaseManager.createTables();
            getLogger().info("✓ テーブルを作成/確認しました");

            // 共有設定(mce_settings)を読み込み、config.yml の値を上書きする（以降30秒ごとに再読み込み）
            this.settingsSync = new SettingsSync(this);
            settingsSync.start();
            getLogger().info("✓ 共有設定を読み込みました");

            // EconomyManager initialization
            this.economyManager = new EconomyManager(this); // 追加
            getLogger().info("✓ 経済システムを初期化しました");

            // Command registration
            this.commandNames = new CommandNames(this);
            this.commandManager = new CommandManager(this);
            commandManager.registerCommands();
            getLogger().info("✓ コマンドを登録しました");

            // Shop system initialization
            this.shopManager = new ShopManager(this); // 追加
            shopManager.startNpcIndex();
            getLogger().info("✓ ショップシステムを初期化しました");

            // Shop command registration
            ShopCommand shopCommand = new ShopCommand(this, shopManager);
            getCommand("shop").setExecutor(shopCommand);
            getCommand("shop").setTabCompleter(shopCommand);
            getLogger().info("✓ ショップコマンドを登録しました");

            // Government system initialization
            this.governmentManager = new GovernmentManager(this);
            governmentManager.initialize();
            getLogger().info("✓ 政府システムを初期化しました");

            // Government command registration
            GovernmentCommand govCommand = new GovernmentCommand(this, governmentManager);
            getCommand("mcgovernment").setExecutor(govCommand);
            getCommand("mcgovernment").setTabCompleter(govCommand);
            getLogger().info("✓ 政府コマンドを登録しました");

            // LoginBonusManager initialization
            this.loginBonusManager = new LoginBonusManager(this); // 追加
            getLogger().info("✓ ログインボーナスシステムを初期化しました");

            // LinkManager initialization（Webアカウント連携）
            this.linkManager = new LinkManager(this);
            getLogger().info("✓ アカウント連携システムを初期化しました");

            // SkinManager initialization（マーケットプレイスのスキン購入・使用状態を共有DB経由で参照）
            this.skinManager = new SkinManager(this);
            getLogger().info("✓ スキン連携システムを初期化しました");

            // Skin command registration
            SkinCommand skinCommand = new SkinCommand(this, skinManager);
            getCommand("skin").setExecutor(skinCommand);
            getCommand("skin").setTabCompleter(skinCommand);
            getLogger().info("✓ スキンコマンドを登録しました");

            // ToolManager initialization（マーケットプレイスの便利アイテム購入状態を共有DB経由で参照）
            this.toolManager = new ToolManager(this);
            this.toolManager.syncCatalogFromFolder();
            this.toolGui = new ToolGUI(this);
            getLogger().info("✓ ツールアイテム連携システムを初期化しました");

            // Tools command registration
            getCommand("tools").setExecutor(new ToolsCommand(toolGui));
            getLogger().info("✓ ツールアイテムコマンドを登録しました");

            // ArenaManager initialization（アリーナ監視・優勝者予想ベット）
            this.arenaManager = new ArenaManager(this);
            arenaManager.startZoneWatcher();
            getLogger().info("✓ アリーナシステムを初期化しました");

            // BuildRewardManager initialization（CoreProtect の建築ログ集計・ポイント付与）
            this.buildRewardManager = new BuildRewardManager(this);
            buildRewardManager.start();
            getLogger().info("✓ 建築量ポイントシステムを初期化しました");

            // Event listener registration
            getServer().getPluginManager().registerEvents(new PlayerListener(this), this); // PlayerListenerのコンストラクタ変更に対応
            getServer().getPluginManager().registerEvents(new ShopUI(this), this); // ShopUIを登録
            getServer().getPluginManager().registerEvents(new SkinListener(this), this); // マーケットプレイススキンの適用
            getServer().getPluginManager().registerEvents(toolGui, this); // 購入アイテムGUI
            getServer().getPluginManager().registerEvents(new ToolPermissionListener(this), this); // ツール所有権限の付与
            getLogger().info("✓ イベントリスナーを登録しました");

            // コマンド名・別名を config.yml(commands)に合わせる。Executor を設定し終えたあとに行う(名前を変えると getCommand(キー) では引けなくなる)
            commandNames.apply();

            getLogger().info("===================================");
            getLogger().info("Clusters MC Economy が有効になりました");
            getLogger().info("===================================");

        } catch (Exception e) {
            getLogger().log(Level.SEVERE, "プラグイン初期化エラー", e);
            Bukkit.getPluginManager().disablePlugin(this);
        }
    }

    @Override
    public void onDisable() {
        getLogger().info("===================================");
        getLogger().info("Clusters MC Economy を無効化しています...");

        // DBを切断する前に、途中の処理(購入・在庫の出し入れなど)を終わらせる。
        // 持ち物を動かすので、アリーナの返却よりも先に行う
        if (dbTasks != null) {
            dbTasks.shutdown();
        }

        // DB切断より先に行う（記録できていない決着があれば、ここで記録する）
        if (arenaManager != null) {
            arenaManager.shutdown();
            getLogger().info("✓ アリーナ参加者の持ち物を返却しました");
        }

        if (databaseManager != null) {
            databaseManager.shutdown();
            getLogger().info("✓ データベース接続を切断しました");
        }

        getLogger().info("===================================");
        getLogger().info("Clusters MC Economy が無効になりました");
        getLogger().info("===================================");
    }

    // Static accessor
    public static MCEconomy getInstance() {
        return instance;
    }

    public ConfigManager getConfigManager() {
        return configManager;
    }

    public DatabaseManager getDatabaseManager() {
        return databaseManager;
    }

    public EconomyManager getEconomyManager() { // 追加
        return economyManager;
    }

    public ShopManager getShopManager() { // 追加
        return shopManager;
    }

    public CommandNames getCommandNames() {
        return commandNames;
    }

    public CommandManager getCommandManager() {
        return commandManager;
    }

    public GovernmentManager getGovernmentManager() {
        return governmentManager;
    }
    
    public LoginBonusManager getLoginBonusManager() { // 追加
        return loginBonusManager;
    }

    public LinkManager getLinkManager() {
        return linkManager;
    }

    public SkinManager getSkinManager() {
        return skinManager;
    }

    public ToolManager getToolManager() {
        return toolManager;
    }

    /** DBを使う処理を、メインスレッドの外で実行する窓口 */
    public DbTasks getDbTasks() {
        return dbTasks;
    }

    public ArenaManager getArenaManager() {
        return arenaManager;
    }

    public BuildRewardManager getBuildRewardManager() {
        return buildRewardManager;
    }

    /**
     * Reload plugin configuration and database
     * (DBを待つので、メインスレッドの外から呼ぶ。設定ファイルの読み込みだけはメインスレッドで行う)
     */
    public void reloadPlugin() {
        try {
            getLogger().info("Clusters MC Economy をリロード中...");

            // Reload config
            dbTasks.sync(() -> {
                configManager.loadConfig();
                return null;
            });
            getLogger().info("✓ 設定ファイルを再読み込みしました");

            if (settingsSync != null) {
                settingsSync.refresh();
                getLogger().info("✓ 共有設定を再読み込みしました");
            }

            // Reconnect database if needed
            // 各マネージャーはコンストラクタで databaseManager の参照を保持しているため、
            // ここでインスタンスを作り直すと全マネージャーが閉じたプールを掴んだままになり、
            // リロード後の全DB操作が失敗する。インスタンスは維持して中身だけ張り直す。
            if (configManager.isDatabaseConfigChanged() && databaseManager != null) {
                databaseManager.reconnect();
                getLogger().info("✓ データベース接続を再確立しました");
            }

            // plugins/MCEconomy/tools/*.yml の追加・変更をDBカタログへ反映する
            // (onEnable時にしか同期しないと、管理者がYAMLを置いてreloadしただけでは反映されないため)
            if (toolManager != null) {
                toolManager.syncCatalogFromFolder();
                getLogger().info("✓ ツールカタログを再同期しました");
            }

            getLogger().info("✓ Clusters MC Economy をリロードしました");

        } catch (Exception e) {
            getLogger().log(Level.SEVERE, "リロード中にエラーが発生しました", e);
            throw new RuntimeException("Reload failed", e);
        }
    }
}