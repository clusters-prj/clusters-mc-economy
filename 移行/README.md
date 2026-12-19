# 旧(FJ…)から新(MC…)への移行

旧 `MinecraftKaguya`(fjew / fjeapi / FJEconomy / FJESkinBridge)で動いているサーバーを、このリポジトリに切り替える手順。
**データベースは消さない。** テーブル名を付け替えるだけで、中身(残高・ショップ・台帳・APIキーなど)はそのまま引き継ぐ。
先に「複製したDBで試運転」をして、問題がなければ本番を切り替える。戻したくなったら、元に戻す SQL がある。

## 何が変わるか

| 旧 | 新 | 備考 |
|---|---|---|
| テーブル `fje_*`(14個) | `mce_*` | `移行/fje-to-mce.sql` で付け替え。構造は同一(テストで確認済み) |
| Web: fjew(3200) + fjeapi(3000) | `Web/web` 1本(3200) | API も同じプロセス。外部APIは `/api/v1/*` |
| プラグイン `FJEconomy` | `MCEconomy` | jar 名・設定フォルダ(`plugins/MCEconomy/`)・`plugin.yml` の名前が変わる |
| Geyser 拡張 `FJESkinBridge` | `MCSkinBridge` | 配置済みなら jar を差し替える(未配置なら不要) |
| `/fj` `/fjeadmin` `/fjegovernment` | `/mce` `/mceadmin` `/mcgovernment` | 旧名は `config.yml` の `commands` の `aliases` に入れれば、残せる |
| 権限 `fj.*` | `mce.*` | LuckPerms などで付け替え(下の表) |
| APIキー(`fjp_…`) | そのまま使える | キーは、ハッシュで照合するので、先頭の文字は無関係。新規発行は `mcp_…` |
| `POST /api/internal/keys/*` | `POST /api/v1/internal/keys/*` | `X-Management-Secret` で呼んでいる外部プログラムがあれば、パスを変える |
| `.env` の `MARKETPLACE_TAX_RATE` / `MARKETPLACE_TAX_ROUNDING` | 廃止 | マーケットの税も、ショップと同じ共有設定(`economy.tax_rate` / `rounding_method`)に統一 |
| サイト名・ロゴ(旧の画面の名前) | 既定は「MCペイ」 | 旧の名前を使い続けるなら、`/admin/settings` の「Webサイト」で、ロゴの囲み文字・続きの文字・タブのアイコンを設定する |
| 税率・通貨名・メッセージなど(`config.yml`) | 共有DB(`mce_settings`)と管理画面 `/admin/settings` | **移さないと既定値に戻る**(下の「設定の引き継ぎ」) |

DB 名・ユーザー名(`fjeconomy` など)は、変えなくてよい。`config.yml` の `database.url` / `.env` の `DB_*` を、そのままにする。

### 権限の対応

`fj.use` → `mce.use` / `fj.pay` → `mce.pay` / `fj.admin` → `mce.admin` / `fj.reload` → `mce.reload` /
`fj.shop.create|delete|manage` → `mce.shop.create|delete|manage` / `fj.government` → `mce.government` /
`fj.government.set` → `mce.government.set` / `fj.arena.bypass` → `mce.arena.bypass`

### 設定の引き継ぎ(重要)

新しい Web は、起動時に、全部の設定を**既定値**で `mce_settings` に入れる。新しいプラグインは、その値で `config.yml` を上書きする。
何もしないと、旧 `config.yml` で変えていた税率・初期残高・通貨名・メッセージなどが、既定値に戻る。
次のツールで、旧 `config.yml` の値を SQL にして、流し込む(実行はしない。中身を確かめてから流す)。

```bash
node 移行/settings-from-config.js <旧の config.yml> > settings.sql
```

標準エラー出力に、「既定値と違うもの」の一覧が出る。**値が不正で移せなかったもの**が出たら、管理画面で手で直す。
DB接続情報・サーバーID・コマンド名は、共有設定ではなく、`config.yml` 側(下の手順 B-5)。

旧の設定には、表示名に旧名称(例: 通貨名「FJ Credits」、メッセージの接頭辞)が入っていることがある。移行後に、管理画面で変えられる。

## A. 試運転(本番に影響しない)

1. 本番DBのバックアップを取り、**別の名前のDB**に復元する。
   ```bash
   mysqldump -h <DBホスト> -u <ユーザー> -p --single-transaction fjeconomy > fjeconomy-backup.sql
   mariadb -h <DBホスト> -u <ユーザー> -p -e "CREATE DATABASE fjeconomy_trial CHARACTER SET utf8mb4"
   mariadb -h <DBホスト> -u <ユーザー> -p fjeconomy_trial < fjeconomy-backup.sql
   ```
2. 複製のDBで、テーブル名を付け替える。
   ```bash
   mariadb -h <DBホスト> -u <ユーザー> -p fjeconomy_trial < 移行/fje-to-mce.sql
   ```
   最後に「まだ残っている旧テーブル」が 0 行、「新テーブル」が 14 行並べば成功。
3. 新しい Web を、複製のDBに繋いで起動する(本番の Web とは別のポートで)。Docker なら `.env` の `DB_DATABASE=fjeconomy_trial` など。DBが Docker の外にあるときは、`docker-compose.external-db.yml`(Web だけを起動する)を使い、`.env` に `DB_HOST` を書く: `docker compose -f docker-compose.external-db.yml up -d --build`
4. 設定を流し込む: `mariadb … fjeconomy_trial < settings.sql` → `/admin/settings` で、値を確かめる。
5. 確認する(下のチェックリスト)。ゲーム内の確認が要るなら、別の Paper サーバーに新プラグインを入れて、複製のDBに繋ぐ。**本番のサーバーに、試運転のプラグインを繋がない。**

## B. 本番の切り替え(メンテナンスの時間。目安 30分)

1. **お知らせ**を出し、旧の Web(`pm2 stop fjew fjeapi` など)と、旧プラグインの入った Paper(128 / 129 / 130)を**止める**。
2. 本番DBの**バックアップ**を取る(A-1 の mysqldump)。
3. `mariadb … fjeconomy < 移行/fje-to-mce.sql`
4. 新しい Web を起動する → **`settings.sql` を流し込む** → `/admin/settings` で確認する。
   (Web を先に起動するのは、`mce_settings` テーブルを作らせるため。**この間、プラグインは止めたまま**にする)
5. 各 Paper サーバーで:
   - `plugins/` の旧 jar(`fj-economy-*.jar`)を**削除**し、新しい `mc-economy-*.jar` を置く(新旧を併存させない)。
   - `plugins/MCEconomy/config.yml` を作る: 旧の `plugins/FJEconomy/config.yml` を**コピー**して置くと、DB接続情報・`server.id` を、そのまま使える。足りない項目(`commands` など)は、起動時に補われる。
   - `plugins/FJEconomy/tools/*.yml` があれば、`plugins/MCEconomy/tools/` へコピーする。
   - 旧コマンド名を残したいなら、`config.yml` の `commands` の `aliases` に入れる(例: `mce` に `fj`・`fje`、`mceadmin` に `fjeadmin`、`mcgovernment` に `fjegov`・`fjegovernment`)。反映には再起動。
   - 起動する。ログの「✓ …を初期化しました」が並び、エラーがないことを確かめる。
6. 権限を付け替える(上の表)。**付け替えるまで、`/mce pay` などが使えない**ので、お知らせの前に済ませておくとよい。
7. Cloudflare Tunnel など、外向きの設定を直す: 旧 `fjeapi` のホスト名(ポート 3000)は、新しい Web(3200)に向ける。1つのドメインにまとめるなら、旧ホスト名は廃止する。
8. 動作確認(下のチェックリスト)をして、メンテナンスを終える。

**旧の Web・旧の jar・旧のフォルダは、1週間くらい消さずに残す**(戻せるように)。

## C. 元に戻す

新しい Web とプラグインを止める → `mariadb … fjeconomy < 移行/mce-to-fje.sql` → 旧の jar・旧の Web を戻して起動。
(新しい版で書き込まれたデータも、そのまま旧の名前に戻る。`mce_settings` / `web_user_identities` は、旧版が読まないので、残っても害はない)

## 動作確認チェックリスト

- [ ] Web: ログインできる(パスワード / Google / Discord)。管理者で `/admin` が開く
- [ ] メイン画面の残高・連携アカウント、履歴の表示が、移行前と同じ
- [ ] 送金できる(Web)。政府への送金が、政府画面の収入(個人からの送金)に出る
- [ ] ショップ画面(`/shops`)に、在庫と売上が出る
- [ ] マーケットの出品が見える。購入の税率が、意図した値(`/admin/settings` の `economy.tax_rate`)になっている
- [ ] 法人口座と、発行済みの APIキーで、`/api/v1/wallet/me` が通る
- [ ] `/admin/settings` の値が、旧 `config.yml` と同じ(税率・初期残高・通貨名・メッセージ)
- [ ] ゲーム内: `/mce bal`・`/mce pay`・`/mce link`、ショップの購入、`/skin`・`/tools`
- [ ] ゲーム内: 管理者の `/mceadmin`・`/mcgovernment`、アリーナ・建築ポイント(使っている場合)
- [ ] 古い APIキーを使う外部プログラムが、引き続き動く
