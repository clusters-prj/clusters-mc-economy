# Clusters MC Economy - 統合経済プラグイン

Paper Minecraft サーバー向けの完全独自設計の経済システムです。複数の Paper サーバーと Web が、1 つの MariaDB を共有して動く構成。

## 概要

- **リアルタイム同期**: 複数サーバー間で所持金を即座に同期
- **中央集約型DB**: MariaDB を唯一の真実として運用
- **整数管理**: 浮動小数点誤差を排除、1円単位で管理
- **自動課税**: 商品売買時に自動的に税金を徴収
- **非同期処理**: ゲームサーバーのメインスレッドをブロックしない
- **リロード対応**: config.ymlを変更して `/mceadmin reload` で設定を再読み込み可能

## 必要な環境

- **Paper**: 26.1.2 以上（`plugin.yml` の `api-version`。これより古い Paper では読み込まれません）
- **Java**: 使う Paper が求める版（Paper 26.1 系は 25）
- **MariaDB**: 10.7 以上（`UUID` 型を使うため。MySQL では動きません）
- **Maven**: 3.9 以上と JDK 25（自分でビルドするときだけ）

## セットアップ手順

### 1. データベースの準備

```sql
-- MariaDB にデータベースとユーザーを作成
CREATE DATABASE mceconomy CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ユーザーを作成（パスワードは変更してください）
CREATE USER 'mceconomy'@'%' IDENTIFIED BY 'your_password_here';
GRANT ALL PRIVILEGES ON mceconomy.* TO 'mceconomy'@'%';
FLUSH PRIVILEGES;
```

### 2. プラグインの入手

[Releases](https://github.com/clusters-prj/clusters-mc-economy/releases) に `mc-economy-<バージョン>.jar` があれば、それを使います。自分でビルドするときは、リポジトリのルートで実行します。

```bash
git clone https://github.com/clusters-prj/clusters-mc-economy.git
cd clusters-mc-economy
mvn -B clean package
```

`プラグイン/MCEconomy/target/mc-economy-<バージョン>.jar` ができます（`original-` で始まるほうは使いません）。
「Child module … does not exist」と出るときは、文字コードの設定が原因です。`export LC_ALL=C.UTF-8` を実行してからやり直してください。

### 3. インストール

jar を Paper サーバーの `plugins/` に置きます。

### 4. 設定ファイルの編集

サーバーを起動すると `plugins/MCEconomy/config.yml` が生成されます。

```yaml
database:
  url: "jdbc:mariadb://<DBホスト>:3306/mceconomy?characterEncoding=utf8mb4&serverTimezone=Asia/Tokyo"
  username: "mceconomy"
  password: "your_password_here"  # ← ここを設定したパスワードに変更
  
server:
  id: "mc1"  # サーバーID (mc1, mc2, mc3 など)
  name: "Main Server"

economy:
  tax_rate: 10.0  # 税率 (%)
  starting_balance: 1000  # 新規プレイヤーの初期資金
```

### 5. サーバーを再起動

設定を反映させるためサーバーを再起動します。

```
stop
# サーバーを再起動
```

### 6. プレイヤーに権限を付ける

**権限はすべて既定で付いていません**（OP も含む。例外は `mce.arena.bypass` だけ）。このままでは誰もコマンドを使えないので、権限プラグインで付けます。LuckPerms の例:

```
/lp group default permission set mce.use true
/lp group default permission set mce.pay true
/lp group admin permission set mce.admin true
/lp group admin permission set mce.reload true
```

| 権限 | できること |
|---|---|
| `mce.use` | 残高の確認など、基本のコマンド |
| `mce.pay` | 送金 |
| `mce.shop.create` / `mce.shop.delete` / `mce.shop.manage` | ショップの作成・削除・管理 |
| `mce.admin` / `mce.reload` | 残高の付与・没収・設定 / 設定の再読み込み |
| `mce.government` | 政府口座の管理 |
| `mce.government.set` | 政府口座の残高を直接書き換える（注意） |

## 使用コマンド

### プレイヤーコマンド

| コマンド | 説明 | 権限 |
|---------|------|------|
| `/mce balance` / `/mce bal` | 現在の残高を確認 | `mce.use` |
| `/mce pay <player> <amount>` | 他のプレイヤーに送金 | `mce.pay` |
| `/mce help` | ヘルプを表示 | `mce.use` |

### 管理者コマンド

| コマンド | 説明 | 権限 |
|---------|------|------|
| `/mceadmin give <player> <amount>` | プレイヤーにお金を付与 | `mce.admin` |
| `/mceadmin take <player> <amount>` | プレイヤーからお金を没収 | `mce.admin` |
| `/mceadmin set <player> <amount>` | プレイヤーのお金を直接設定 | `mce.admin` |
| `/mceadmin reload` | 設定をリロード | `mce.reload` |

## 設定ファイルの詳細

### database セクション

```yaml
database:
  url: "jdbc:mariadb://host:port/database"  # 接続URL
  username: "user"                          # ユーザー名
  password: "password"                      # パスワード
  pool_size: 10                            # コネクションプール最大数
  max_lifetime: 1800000                    # コネクション最大生存時間 (ms)
```

### server セクション

```yaml
server:
  id: "mc1"           # サーバーID（ユニークであること）
  name: "Main Server" # 表示用サーバー名
```

### currency セクション

```yaml
currency:
  symbol: "¥"              # 通貨記号
  name: "円"                 # 通貨名
  decimal_places: 0        # 小数点桁数（推奨: 0）
```

### economy セクション

```yaml
economy:
  tax_rate: 10.0           # 税率 (%)
  rounding_method: "HALF_UP"  # 端数処理 (HALF_UP or DOWN)
  starting_balance: 1000   # 新規プレイヤーの初期資金
  allow_negative: false    # 負債を許可するか
```

### shop セクション

```yaml
shop:
  default_stock: 100       # デフォルト在庫数
  allow_free: true         # 価格0(無料)の店を許可するか
  sync_prices: true        # Webからの価格同期を有効にするか
  sync_interval: 300       # 同期間隔 (秒)
```

### government セクション

```yaml
government:
  uuid: "00000000-0000-0000-0000-000000000001"  # 政府口座UUID
  name: "GOVERNMENT"                            # 政府口座名
```

### build_reward セクション（建築量ポイント）

CoreProtect のブロックログを集計し、建築量に応じてポイントを付与します。
**CoreProtect が導入されていない場合、この機能だけが自動的に無効化されます**（プラグイン自体は起動します）。

```yaml
build_reward:
  enabled: true
  interval_hours: 3          # 集計間隔。0時起点で区切るため 24 の約数を指定する
  points_per_block: 1        # 設置1ブロックあたりのポイント
  subtract_breaks: true      # 破壊数をスコアから差し引く（設置→破壊の繰り返し稼ぎ対策）
  min_blocks: 10             # この数未満はポイント付与なし（ログには残る）
  max_points_per_period: 3000  # 1期間あたりの上限（0で無制限）
  from_government: true      # ポイントの原資を国庫から支出する
  excluded_materials: []     # 集計から除外するブロック
  max_players: 500           # 集計対象にするプレイヤー数の上限
  query_poll_seconds: 10     # Web管理画面からの集計リクエストを拾う間隔
  max_lookup_days: 30        # Web管理画面から遡れる最大日数
```

運用上の注意：

- **WorldEdit による設置も集計対象**です。CoreProtect 側の `config.yml` で `worldedit: true`（既定値）になっている必要があります。
- 集計対象は `mce_balances` に登録済みのプレイヤーのうち、`last_update` が新しい順に `max_players` 件までです（CoreProtect の API はユーザー無指定の全体検索を許可していないため）。
- 複数のマイクラサーバーで **CoreProtect のデータベースを共有している場合**、各サーバーが同じログを数えて多重付与になります。その構成では 1 サーバーだけ `enabled: true` にしてください。
- Web管理画面（`/build-admin`）からの任意期間集計は**ランキング表示専用でポイントを付与しません**。リクエストは `mce_build_queries` を介して対象サーバーのプラグインが処理します。

## リロード方法

config.yml を編集した後、以下のコマンドで変更を反映させます：

```
/mceadmin reload
```

以下の項目が変更された場合、データベース接続が再確立されます：
- `database.url`
- `database.username`

それ以外の設定変更はメモリ内に即座に反映されます。

## データベーススキーマ

### mce_balances（プレイヤー残高）

プレイヤーと政府の所持金を管理するテーブル。

| 列 | 型 | 説明 |
|----|-----|------|
| uuid | VARCHAR(36) | プレイヤー/政府のUUID（主キー） |
| player_name | VARCHAR(16) | プレイヤー名 |
| balance | BIGINT | 所持金（整数） |
| last_update | TIMESTAMP | 最終更新時刻 |

### mce_shops（モブショップ）

NPC店主の設定と在庫を管理。

| 列 | 型 | 説明 |
|----|-----|------|
| npc_id | INT | NPC識別子（主キー） |
| server_id | VARCHAR(20) | サーバーID（主キー） |
| owner_uuid | VARCHAR(36) | 店主のUUID |
| item_material | VARCHAR(64) | アイテムID |
| price | INT | 販売価格（整数） |
| stock | INT | 在庫数 |

### mce_transactions（取引レシート）

すべての取引履歴を記録。

| 列 | 型 | 説明 |
|----|-----|------|
| id | INT | 記録ID（主キー、自動採番） |
| timestamp | DATETIME | 取引日時 |
| server_id | VARCHAR(20) | 発生サーバー |
| buyer_uuid | VARCHAR(36) | 購入者のUUID |
| owner_uuid | VARCHAR(36) | 店主のUUID |
| item_id | VARCHAR(64) | アイテムID |
| price_total | INT | 支払総額（整数） |
| tax_amount | INT | 徴収された税金（整数） |
| net_profit | INT | 店主の受取額（整数） |

### mce_government_ledger（政府財政台帳）

政府口座の全入出金を記録。

| 列 | 型 | 説明 |
|----|-----|------|
| id | INT | 記録ID（主キー、自動採番） |
| timestamp | DATETIME | 記録日時 |
| type | VARCHAR(20) | 種類（TAX_IN, EVENT_OUT等） |
| amount | BIGINT | 金額（整数） |
| description | TEXT | 説明 |

## トラブルシューティング

### データベース接続エラー

```
[ERROR] Database connection error: ...
```

**原因**: データベースの接続情報が正しくない可能性があります。

**確認事項**:
1. `config.yml` の `database.url`, `database.username`, `database.password` を確認
2. MariaDB/MySQL がデータベースサーバーで起動しているか確認
3. ユーザーにデータベースへのアクセス権限があるか確認

```bash
# MySQL コマンドラインで接続テスト
mysql -h <DBホスト> -u mceconomy -p mceconomy -e "SELECT 1"
```

### テーブル作成エラー

```
[ERROR] Table creation error: ...
```

**原因**: 既に同じテーブルが存在するか、権限不足の可能性があります。

**解決法**:
```sql
-- テーブルを削除してリセット（本番環境ではしないこと！）
DROP TABLE IF EXISTS mceconomy.mce_government_ledger;
DROP TABLE IF EXISTS mceconomy.mce_transactions;
DROP TABLE IF EXISTS mceconomy.mce_shops;
DROP TABLE IF EXISTS mceconomy.mce_balances;
```

その後サーバーを再起動してテーブルを再作成します。

### コマンドが実行できない

```
[ERROR] You don't have permission to perform this command
```

**原因**: プレイヤーが必要な権限を持っていません。

**解決法**: `permissions.yml` または権限プラグイン（LuckPerms等）で権限を付与します。

```yaml
permissions:
  mce.use:
    default: true
  mce.pay:
    default: true
  mce.admin:
    default: op
```

## マルチサーバー構成での運用

複数のサーバーで同じDBを使用する場合：

1. 各サーバーの `config.yml` で同じ `database.url` を指定
2. `server.id` をユニークに設定（mc1, mc2, mc3）
3. すべてのサーバーを同じMariaDBに接続

例:
```yaml
# server1
server:
  id: "mc1"
  name: "Main Server"

# server2
server:
  id: "mc2"
  name: "Survival Server"

# server3
server:
  id: "mc3"
  name: "Creative Server"
```

## セキュリティ上の推奨事項

- ✅ `config.yml` のパスワードを強力に設定
- ✅ MariaDB のリモートアクセスを制限（VPN/IPホワイトリスト）
- ✅ 定期的にデータベースをバックアップ
- ✅ `mce.admin` 権限を信頼できるプレイヤーのみに付与

## ライセンス

[AGPL-3.0](../../LICENSE)

## サポート

問題が発生した場合は、以下の情報を含めて報告してください：

- エラーメッセージ全文
- `plugins/MCEconomy/logs/economy.log` の関連部分
- サーバーのバージョン (Paper バージョン、Java バージョン)
- `config.yml` （パスワードを除く）
