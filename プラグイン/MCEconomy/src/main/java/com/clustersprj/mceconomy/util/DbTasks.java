package com.clustersprj.mceconomy.util;

import com.clustersprj.mceconomy.MCEconomy;
import org.bukkit.Bukkit;
import org.bukkit.command.CommandSender;
import org.bukkit.command.RemoteConsoleCommandSender;
import org.bukkit.entity.Player;
import org.bukkit.plugin.IllegalPluginAccessException;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Level;

/**
 * DBを使う処理を、ゲームを動かしているメインスレッドの外で実行します。
 * <p>
 * メインスレッドでDBの返事を待つと、その間サーバー全体が止まります。
 * ここに渡した処理は、同じ人(コンソールは全体で1人と数える)のものは渡した順に1つずつ、
 * 別の人のものは並行して動きます。処理の中で持ち物や画面を触るところは {@link #sync} で囲んでください。
 * </p>
 * <p>
 * 持ち物を動かす処理は {@link #runItems} に渡します。その人がログアウトするときと
 * サーバーが止まるときは、終わるまで待つので、品物や代金だけが消えることはありません。
 * </p>
 */
public final class DbTasks {

    /** 処理の本体。例外はログに出して、その処理だけを終わらせる */
    @FunctionalInterface
    public interface Work {
        void run() throws Exception;
    }

    private static final UUID CONSOLE = new UUID(0, 0);
    private static final int THREADS = 4;
    /** ログアウト・停止のときに待つ上限。DBの接続待ち(10秒)より長くする */
    private static final long FINISH_TIMEOUT_MS = 15_000;

    private final MCEconomy plugin;
    private final ExecutorService pool;
    /** 人ごとの、最後に渡された処理 */
    private final Map<UUID, CompletableFuture<Void>> tails = new ConcurrentHashMap<>();
    /** 人ごとの、最後に渡された「持ち物を動かす」処理 */
    private final Map<UUID, CompletableFuture<Void>> itemTails = new ConcurrentHashMap<>();
    /** メインスレッドで実行する順番待ち。スケジューラが使えない停止中は、待つ側が自分で取り出す */
    private final LinkedBlockingQueue<FutureTask<?>> mainQueue = new LinkedBlockingQueue<>();
    private volatile boolean closed;

    public DbTasks(MCEconomy plugin) {
        this.plugin = plugin;
        AtomicInteger number = new AtomicInteger();
        this.pool = Executors.newFixedThreadPool(THREADS, task -> {
            Thread thread = new Thread(task, "MCEconomy-DB-" + number.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        });
    }

    /**
     * コマンドの処理を実行します。
     * <p>RCON は、コマンドが戻った時点までの出力しか返せないため、その場で実行します。</p>
     *
     * @return onCommand の戻り値にそのまま使えるよう、常に true
     */
    public boolean command(CommandSender sender, Work work) {
        Work reporting = reporting(sender, work);
        if (sender instanceof RemoteConsoleCommandSender) {
            guard(reporting);
        } else {
            submit(keyOf(sender), reporting, false);
        }
        return true;
    }

    /** 持ち物を動かすコマンドを実行します。{@link #command} と {@link #runItems} を合わせたもの */
    public boolean itemCommand(Player player, Work work) {
        submit(player.getUniqueId(), reporting(player, work), true);
        return true;
    }

    /** その人の処理として、順番に実行します */
    public void run(UUID player, Work work) {
        submit(player, work, false);
    }

    /** その人の持ち物を動かす処理として、順番に実行します */
    public void runItems(Player player, Work work) {
        submit(player.getUniqueId(), reporting(player, work), true);
    }

    /** 持ち物を動かす処理が、まだ終わっていないか */
    public boolean isMovingItems(UUID player) {
        return itemTails.containsKey(player);
    }

    /** メインスレッドで実行し、終わるまで待って結果を返します */
    public <T> T sync(Callable<T> action) throws Exception {
        if (Bukkit.isPrimaryThread()) return action.call();
        return enqueue(new FutureTask<>(action)).get();
    }

    /** メインスレッドで実行します。終わるのを待ちません */
    public void later(Runnable action) {
        enqueue(new FutureTask<>(() -> {
            guard(action::run);
            return null;
        }));
    }

    /** その人の持ち物を動かす処理が終わるまで待ちます(メインスレッドから、ログアウト時に呼ぶ) */
    public void finishItems(Player player) {
        CompletableFuture<Void> tail = itemTails.get(player.getUniqueId());
        if (tail != null && !await(List.of(tail))) {
            plugin.getLogger().severe(player.getName() + " のアイテムの処理が終わらないままログアウトしました。DBの状態を確認してください");
        }
    }

    /** 残っている処理をすべて終わらせて閉じます(メインスレッドから、DBを切断する前に呼ぶ) */
    public void shutdown() {
        closed = true;
        if (!await(new ArrayList<>(tails.values()))) {
            plugin.getLogger().severe("終わらなかったDBの処理があります。DBの状態を確認してください");
        }
        pool.shutdownNow();
        for (FutureTask<?> task; (task = mainQueue.poll()) != null; ) task.cancel(false);
    }

    private UUID keyOf(CommandSender sender) {
        return sender instanceof Player player ? player.getUniqueId() : CONSOLE;
    }

    private Work reporting(CommandSender sender, Work work) {
        return () -> {
            try {
                work.run();
            } catch (Exception | LinkageError e) {
                sender.sendMessage("§c処理中にエラーが発生しました。管理者に連絡してください");
                throw e;
            }
        };
    }

    private synchronized void submit(UUID key, Work work, boolean movesItems) {
        if (closed) return;
        CompletableFuture<Void> tail = tails.getOrDefault(key, CompletableFuture.completedFuture(null))
                .thenRunAsync(() -> guard(work), pool);
        track(tails, key, tail);
        if (movesItems) track(itemTails, key, tail);
    }

    private void track(Map<UUID, CompletableFuture<Void>> map, UUID key, CompletableFuture<Void> tail) {
        map.put(key, tail);
        tail.whenComplete((result, error) -> map.remove(key, tail)); // 後の処理が並んでいれば残る
    }

    private void guard(Work work) {
        try {
            work.run();
        } catch (Exception | LinkageError e) {
            plugin.getLogger().log(Level.SEVERE, "処理中にエラーが発生しました", e);
        }
    }

    private <T> FutureTask<T> enqueue(FutureTask<T> task) {
        mainQueue.add(task);
        try {
            plugin.getServer().getScheduler().runTask(plugin, this::drain);
        } catch (IllegalPluginAccessException e) {
            // 停止処理の中。shutdown() が取り出して実行する
        }
        return task;
    }

    private void drain() {
        for (FutureTask<?> task; (task = mainQueue.poll()) != null; ) task.run();
    }

    /** 終わるまで待ちます。待っている処理がメインスレッドの順番待ちをしていても進むよう、ここで実行します */
    private boolean await(Collection<CompletableFuture<Void>> futures) {
        CompletableFuture<Void> all = CompletableFuture.allOf(futures.toArray(new CompletableFuture[0]));
        long deadline = System.currentTimeMillis() + FINISH_TIMEOUT_MS;
        while (!all.isDone()) {
            if (System.currentTimeMillis() > deadline) return false;
            try {
                FutureTask<?> task = mainQueue.poll(20, TimeUnit.MILLISECONDS);
                if (task != null) task.run();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        drain();
        return true;
    }
}
