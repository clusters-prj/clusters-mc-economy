# Web 仕様書（mce-web）

1 つの Node.js (Express) アプリ（mce-web）が共有 MariaDB（[DB.md](DB.md)）を直接読み書きする。Minecraft サーバーとの連携は DB 経由のみ。

| アプリ | 場所 | ポート | 役割 |
|---|---|---|---|
| mce-web | `Web/web` | 3200 固定 | 一般向けダッシュボード・送金・マーケットプレイス・アリーナ・管理画面、および外部連携 API（`/api/v1/*`、`ext-api.js`）。**ドメインは 1 つ** |

起動は `npm install` → `node server.js`。接続情報は `.env`（gitignore 済み）。本番では pm2 などで常駐させる（プロセス名の例: `mce-web`）。

## 1. mce-web

### 1.1 環境変数

| 変数 | 必須 | 内容 |
|---|---|---|
| `SESSION_SECRET` | 必須 | セッション署名。購入証明書コードの HMAC 鍵も兼ねる |
| `APP_BASE_URL` | 必須 | 公開 URL（CORS の許可 Origin もここから決まる） |
| `SMTP_HOST` ほか `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `FROM_EMAIL` | `SMTP_HOST` が必須 | 認証・再設定メール |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | - | Google / Discord ログイン（[§1.4](#14-認証アカウント連携)）。両方そろった会社だけ有効。`APP_BASE_URL` が前提 |
| `ADMIN_EMAILS` | - | 管理者のメールアドレス（カンマ区切り）。管理系 API の `requireAdmin` はこれで判定 |
| `MINESKIN_API_KEY` | - | スキン署名（mineskin.org）。無くても動くがレート制限が厳しい |
| `GTM_ID` | - | Google Tag Manager |
| `TRUST_PROXY` | - | 手前のリバースプロキシの段数（既定 1）。レート制限が接続元を見分けるために使う |
| DB 接続情報 | 必須 | `dotenv` で読む |

税率・通貨単位・コミュニティリンク等の運用設定は環境変数ではなく共有DBの `mce_settings`（[§1.9](#19-設定管理画面と共有設定)）。

未設定だと起動時に落ちるのは `SESSION_SECRET` / `APP_BASE_URL` / `SMTP_HOST`。

### 1.2 共通仕様
- セッション: ファイルストア（`sessions/`）、TTL 24 時間、Cookie は `secure` / `httpOnly` / `sameSite=lax`。HTTPS 前提でリバースプロキシ（Cloudflare Tunnel 等）配下を想定（プロキシの段数は環境変数 `TRUST_PROXY`。既定 1。直接公開なら 0）。パスワードを再設定すると、その人のセッションをすべて破棄する。
- 認可: 要ログインは `requireAuth`、管理は `requireAdmin`（`ADMIN_EMAILS`）。
- レート制限: ログイン 15 分 5 回 / 登録 1 時間 3 回 / パスワード再設定申請 1 時間 3 回 / 再設定実行 30 分 5 回 / 連携 10 分 10 回 / メール認証 10 分 20 回 / 建築集計 10 分 20 回 / 購入証明書検証 10 分 30 回。
- 金額は `BigInt`（`parseAmount` は `^-?\d+$` のみ受理）。想定外のエラーは `sendServerError` で汎用メッセージに丸め、DB 情報を漏らさない（業務エラーの `throw new Error` は 400 でメッセージをそのまま返す。DB エラーは返さず、デッドロックなどは 409 でやり直しを案内する。`sendActionError`）。
- 複数残高を動かす処理はトランザクション（`beginTransaction` / `commit` / `rollback`）。残高の行のロック・引き落とし・加算・送金先の解決は `money.js` を使う。残高を SELECT で確かめてから引き落とすだけの処理は、同時実行で残高がマイナスになるので書かない。
- 1 回の取引額の上限は 2,147,483,647（`mce_transactions.price_total` が INT のため）。
- 操作可能な口座 = 連携済みの Minecraft アカウント + 自分が作った（削除されていない）法人口座（`getOwnedUuids`）。

### 1.3 画面

`/`（トップ）、ログイン、パスワード再設定、メイン（残高・送金・法人口座）、履歴、設定、`arena`、`admin`（管理トップ）、`admin/settings`（設定）、`arena-admin`、`build-admin`、`tool-admin`、`pet-shop`、`marketplace`、`marketplace-item`、`marketplace-sell`、`my-collection`、`marketplace-certificate`、`marketplace-preview`、`marketplace-verify`。

### 1.4 認証・アカウント連携

| API | 内容 |
|---|---|
| `POST /api/auth/register` | メール + パスワードで仮登録し、認証メールを送る（`email_verifications`） |
| `GET /api/auth/verify` | トークン検証で `web_users` を作成 |
| `POST /api/auth/login` / `logout` | ログイン / ログアウト |
| `POST /api/auth/forgot-password` / `reset-password` | 再設定（`password_resets`） |
| `GET /api/auth/providers` | ログイン画面用。有効な外部ログインの一覧と、メール送信が設定されているか（`mail`） |
| `GET /api/auth/oauth/:provider/start` / `callback` | Google / Discord でのログイン（OAuth 2.0 認可コードフロー、`oauth.js`） |
| `POST /api/auth/link` | ゲーム内 `/mce link` の 6 桁コードを消費して `account_links` に紐付け |
| `DELETE /api/auth/link/:uuid` | 自分の連携を解除する（残高・購入したものは UUID に付いたまま残る） |
| `POST /api/auth/delete-account` | 退会。`password`、または 10 分以内の外部ログインでの本人確認（`/api/auth/oauth/:provider/start?reauth=1`）が必要。15 分 5 回まで |

外部ログインのルール:
- 各社が **確認済み** と返したメールアドレスだけを信用する（未確認は `oauth_error=unverified` で拒否）。`state` をセッションと照合し、成功時はセッションを作り直す。
- ユーザーの特定は `web_user_identities`（provider + 各社のユーザーID）→ 無ければ同じメールアドレスの `web_users` に結びつけ → 無ければ新規作成（パスワードは推測不能な値。使うなら「パスワード再設定」）。Discord は `web_users.discord_id` も入る。
- 管理者は `ADMIN_EMAILS` のメールアドレスで決まる。最初の管理者は、そのメールアドレスで外部ログインするか、`node create-admin.js <メール> [パスワード]` で作る。
- メール送信に失敗したときの登録は、`503` と案内メッセージを返し、仮登録は残さない。

連携のルール:
- コードは `link_codes` にあり、有効期限内であること。連携対象の UUID が `mce_balances` に存在すること。
- 1 つの Minecraft アカウントは 1 つの Web アカウントにしか紐付けられない。
- 1 つの Web アカウントに紐付けられるのは **Java 版 1 つ + 統合版 1 つまで**（UUID が `00000000-0000-0000-` で始まる、またはプレイヤー名が `.` で始まるものを Bedrock とみなす）。

退会のルール（`account-deletion.js`。設定画面と、管理者用の `node delete-account.js <メール> [--yes]` が共用）:
- `web_users` の行は消さず、メールを `deleted-<id>@deleted.invalid` に、パスワードを推測不能な値に置き換えて `deleted_at` を立てる。行を消すと、購入者が参照している出品や、法人口座の削除済みの記録まで連鎖して消えるため。
- `account_links`・`web_user_identities`・`email_verifications`・`password_resets`・全端末のセッションを消す。同じメールアドレスで登録し直すと、別の新しいアカウントになる。
- 残高が 0 でない法人口座があれば断る。残高 0 の法人口座は閉鎖し、API キーも消す。
- 出品は、売れたものは `status='removed'` にして購入者が使い続けられるようにし、1 度も売れていないものはファイルごと消す。
- ゲーム側のデータ（残高・ショップ・取引履歴。取引の説明文も含む）は変えない。

### 1.5 ユーザー・法人口座・送金

| API | 内容 |
|---|---|
| `GET /api/user/me` | メール・Discord ID・連携アカウントと残高・法人口座 |
| `POST /api/corporate-accounts` | 法人口座の作成（名前 100 文字以内、**1 アカウント 5 個まで**） |
| `DELETE /api/corporate-accounts/:uuid` | 法人口座の削除（**残高 0 のときのみ**。API キーを削除し `deleted_at` を立てる論理削除） |
| `POST/GET /api/corporate-accounts/:uuid/api-keys`、`DELETE …/api-keys/:keyId` | 外部 API キーの発行・一覧・失効（自分の法人口座のみ。生キーは発行時に 1 度だけ表示） |
| `POST /api/wallet/send` | 送金（`from_uuid` は自分の口座のみ、`to_player` は名前または UUID、整数の正の額） |

法人口座の内部名は、実在プレイヤーの名前と衝突・なりすましを避けるため `あ<連番><表示名>`（`mce_balances.player_name`）になる。送金先の解決は `player_name` または UUID で行い、**削除済み法人口座は送金先に解決されない**。送金は `mce_transactions` に `server_id = WEB`、`item_id = WEB_PAYPAY` で記録（税なし）。

### 1.6 経済データ・管理

| API | 認可 | 内容 |
|---|---|---|
| `GET /api/economy/balance/:uuid` | 公開設定がオンなら誰でも（既定は本人・管理者） | 残高 |
| `GET /api/economy/ranking` | 公開設定がオンなら誰でも（既定は管理者） | 長者番付 |
| `GET /api/shops`, `/api/shops/owner/:uuid` | 公開 | ショップ一覧 |
| `GET /api/transactions`, `/api/transactions/player/:uuid` | 公開設定がオンなら誰でも（既定は本人・管理者。全件の一覧は管理者のみ） | 取引履歴 |
| `GET /api/wallet/history` | 要ログイン | 自分の取引履歴 |
| `GET /api/analytics/shop/:uuid` | 公開設定がオンなら誰でも（既定は本人・管理者） | 店別の売上分析 |
| `GET /api/admin/economy/summary` | 管理者 | 通貨総量・国庫・税収の概況 |
| `GET /api/admin/government/ledger` | 管理者 | 政府台帳 |

「公開設定」は、共有設定 `web.public_economy_api`（既定オフ）。オフの間は、未ログインなら 401、他人のデータなら 403 を返す（`requireEconomyRead`）。

アリーナ API は [アリーナ.md](アリーナ.md)、建築集計 API は [建築ポイント.md](建築ポイント.md) を参照。

### 1.7 マーケットプレイス

Web 上でデジタルデータ・ツールを売買する擬似 NFT 市場。購入ごとに `marketplace_nfts` に 1 行を発行（mint）する。

出品種別: `world_data` / `skin` / `media` / `blueprint`（設計図。3D プレビューあり）/ `tool`（[スキン・ツール.md](スキン・ツール.md)）。エディション: `unique`（1 点物）/ `limited`（限定数）/ `unlimited`。出品状態: `active` / `paused` / `removed`。

| API | 内容 |
|---|---|
| `GET /api/marketplace/listings`、`my-listings`、`my-collection`、`listings/:id`、`listings/:id/blueprint` | 一覧・自分の出品・所有コレクション・詳細・設計図 JSON |
| `POST /api/marketplace/listings` | 出品（スキンは 64×64 検証と署名、ツールは `tool_code` 指定） |
| `PATCH /api/marketplace/listings/:id/status` | 出品の公開 / 停止 / 削除 |
| `POST /api/marketplace/listings/:id/purchase` | 購入 |
| `POST /api/marketplace/nfts/:nftId/use` / `unuse` | スキンの使用 / 解除 |
| `GET /api/marketplace/nfts/:nftId/download` | 所有者のみのダウンロード・閲覧 |
| `GET …/nfts/:nftId/certificate`、`certificate/verify` | 購入証明書の発行・検証 |
| `GET /api/marketplace/tool-catalog`、`/api/admin/tool-catalog` | ツールカタログ |

購入処理（1 トランザクション）:
1. 購入元は自分の口座（未指定なら最初に連携した口座）。出品行を `FOR UPDATE` でロック。
2. 自分自身の出品は不可。署名の無いスキン、`tool_code` の無いツールは不可。`unique` は 1 回、`limited` は `max_editions` まで。
3. 税額を計算（設定 `economy.tax_rate` / `economy.rounding_method`）。出品者には `価格 − 税額`、政府口座に税額を加算し、台帳 `TAX_IN`（説明 `<タイトル> (MKT_<id>) from <購入者名>`）を記録。
4. `minted_count` を compare-and-set で +1（行ロックとの二重ガード）、NFT を発行（`serial_number = minted_count + 1`）、`marketplace_transfers` に `from_uuid = NULL` で記録、`mce_transactions` に `server_id = WEB`、`item_id = MKT_<listing_id>` で記録。

購入証明書: NFT ID と日付（JST）から `SESSION_SECRET` を鍵とした HMAC で 6 桁コードを毎回計算する。DB には保存せず、日付が変わるとコードが失効する（スクリーンショットの使い回し防止）。

### 1.8 ペットショップ

CustomMobs プラグイン（別リポジトリ）が所有する `cm_pet_catalog` / `cm_pet_claims` を使う。カタログは `GET /api/pets/catalog`（公開）、購入は `POST /api/pets/purchase`。購入額は**全額を国庫の収入**にして台帳 `PET_SHOP_IN` を記録し、`mce_transactions` は `item_id = PET_<mob_type>`（owner = 政府）。受け取りはゲーム内の `/cmob claim`。これらのテーブルは Java 側が作るので、Paper サーバーが一度も起動していない環境ではエラーになる。

### 1.9 設定管理画面と共有設定

管理者向けの入口は `/admin`（管理トップ）。一般向けの各ページのヘッダーには、管理者にだけ「管理」リンクが出る（`GET /api/user/me` の `is_admin`。`ADMIN_EMAILS` との一致で判定する、表示のためだけの値。権限は各管理 API の `requireAdmin` が強制する）。アリーナ・建築量集計・ツールカタログ・設定へのリンクと、経済サマリー・政府台帳を表示する。各管理ページには共通ナビ（`js/admin-nav.js`）が付く。権限は従来どおり `ADMIN_EMAILS`。

`/admin/settings` は、**全サーバー・Web 共通の設定**を共有 DB の `mce_settings` に保存して編集する画面。

- 設定の定義（キー・型・既定値・説明）は `Web/web/settings.js` の `SCHEMA` が唯一の一覧。起動時に未登録のキーだけ既定値を投入する。
- キーは MCEconomy の `config.yml` と同じドット記法（例: `economy.tax_rate`）。MCEconomy は `SettingsSync` が 30 秒ごと（`/mce reload` 時も）に `mce_settings` を読み、**`config.yml` の同名の値を上書き**する。型は `config.yml` 側の値に合わせる。
- Web 専用のキーは `web.*`（コミュニティサイトの名前・URL、フッターに出すソースコードの URL `web.source_url`、`web.glass_ui`）。Java は無視する。
- `web.glass_ui`（既定オフ）: Liquid Glass 版フロント（`Web/web/frontend` をビルドした `glass-dist/`）でサイト全体を切り替える。オンで `/` と `server.js` の `GLASS_PAGES` の各URLが、転送せずにガラス版（SPA）を返す。どのURLでも `?classic=1` で従来表示（Cookie で1日保持、`?classic=0` で解除）。オフの間 `/glass/` は管理者だけが開ける。`glass-dist/` が無いサーバーではオンでも従来表示のまま。設計図プレビューと API 仕様書は従来ページのまま。詳細は `Web/web/frontend/README.md`。
- 対象外（各自の `.env` / `config.yml` のまま）: DB 接続情報、SMTP、`SESSION_SECRET`、`ADMIN_EMAILS`、`API_MANAGEMENT_SECRET`、`server.id`、ログ設定など、秘密またはサーバーごとに異なるもの。
- API: `GET /api/admin/settings`（定義＋現在値）、`PUT /api/admin/settings`（`{values: {key: value}}`。1 件でも不正なら全体を保存しない）。値は型・範囲を検証する。
- `apply: 'restart'` の設定（`build_reward.query_poll_seconds`）は Minecraft サーバーの再起動で反映される。

### 1.10 政府の管理画面と台帳（`/admin/government`）

`Web/web/admin-routes.js` が API を持つ（すべて管理者のみ）。台帳（`mce_government_ledger`）の金額は常に正の値で、**入金か出金かは `type` で決まる**（`LEDGER_TYPES`）。

| 区分 | type | 向き |
|---|---|---|
| 税収 | `TAX_IN` | 入金 |
| ペットショップ収入 | `PET_SHOP_IN` | 入金 |
| 資金追加 | `FUND_ADD` | 入金 |
| 個人からの送金 | `TRANSFER_IN` | 入金 |
| 資金の引き出し | `FUND_WITHDRAW` | 出金 |
| 給付 | `FUND_DISTRIBUTE` | 出金 |
| 建築ポイント付与 | `BUILD_REWARD` | 出金 |

種類を増やしたら `LEDGER_TYPES` にも足す（足さない種類も台帳には出るが、収支の集計には入らない）。

- `GET /api/admin/government/overview`: 残高と直近 30 日の収入・支出。
- `GET /api/admin/government/stats?days=7|30|90`: 日別の収入/支出と種類別の内訳（グラフ用）。
- `GET /api/admin/government/ledger/search`: 種類（`type` または `direction=in|out`）・期間（`from` / `to`。日付だけの `to` はその日を含む）・キーワード（`q`、説明の部分一致）・`page`（50 件ずつ）。結果の収入/支出の合計も返す。
- `GET /api/admin/government/ledger/export.csv`: 同じ条件で CSV（UTF-8 BOM 付き、最大 5 万行。`= + - @` で始まるセルは `'` を前置して数式として実行されないようにする）。
- `POST /api/admin/government/funds`: `{action: add|withdraw|distribute, amount, reason, to_player?}`。ゲーム内 `/mcgovernment add / withdraw / distribute` と同じ記帳（`FUND_ADD` / `FUND_WITHDRAW` / `FUND_DISTRIBUTE`）。
  - 政府口座の行を `FOR UPDATE` でロックしたトランザクションで、残高チェックと更新を行う（同時に出金しても残高を超えない）。
  - 理由は必須（100 文字まで）。台帳の説明の末尾に `[Web: <実行者のメール>]` が付く。金額は 1 以上 1 兆以下の整数。
  - 給付先は名前または UUID。削除済みの法人口座・政府口座自身は選べない。同名が複数あるときは UUID で指定する。
  - 10 分あたり 20 回までのレート制限。画面では実行前に確認ダイアログを出す。
- **一括給付**（`POST /api/admin/government/bulk/preview` / `bulk/execute`）: 政府口座から複数のプレイヤーへ、まとめて `FUND_DISTRIBUTE` で給付する。
  - 入力は `mode`（`list` / `all`）・共通の `reason`（必須・100 文字まで）。`list` は `rows: [{to, amount?, reason?}]`（最大 500 行。`to` は名前（大文字小文字不問）または UUID。`amount` / `reason` を省いた行は共通の `amount` / `reason` を使う）。`all` は `amount`（1 人あたり）で、**政府口座と法人口座を除く、登録されている全アカウント**（Java 版・統合版それぞれ。最大 5000 人）が対象。
  - **下見**（`preview`）は書き込まない。全行を検証し、行ごとの結果（解決した名前・金額・エラー）と、件数・合計・政府の残高・実行後の残高・`ok` を返す。エラーは「給付先が空 / 金額が不正 / プレイヤーが見つからない / 同名が複数（UUID で指定） / 重複」。削除済みの法人口座・政府口座は選べない。
  - **実行**（`execute`）は**全部成功するか、何もしないか**。政府口座の行を `FOR UPDATE` でロックし、サーバー側で検証し直したうえで、1 つのトランザクションで「政府の減算・受取人全員の加算・台帳（受取人ごとに 1 行）」を行う。1 行でも問題がある、または合計が残高を超えるときは何も実行しない。下見のときの `expected_total` / `expected_count` と一致しなければ 409（対象や金額が下見のあとで変わったとき）。
  - 台帳の説明は `To: <名前> - <理由> [Web一括 #<一括ID>: <実行者のメール>]`。同じ一括 ID で、1 回の操作ぶんをまとめて探せる。
  - 10 分あたり 10 回までのレート制限。画面（ガラス版・従来版とも）は、リストの貼り付け / CSV 読み込み → 下見 → 確認ダイアログ → 実行の順。入力を変えると下見は無効になる。

### 1.11 ショップの閲覧（`/shops`・`/admin/shops`）

ゲーム内で作られたショップ（`mce_shops`）と、その売上を見る画面。`Web/web/shop-routes.js`。

- **自分のショップ**（`/shops`、`GET /api/shops/mine?days=7|30|90`）: ログイン中のユーザーの連携アカウントと、削除されていない法人口座（`accounts.js` の `getOwnedUuids`）が持つショップだけ。ショップ一覧（価格・在庫・期間内の販売）、概要（ショップ数・売上・手取り・納めた税・在庫の総額）、日別の売上、売れ筋、直近の販売（最新20件。期間に関係なく）。**他人のショップ・売上は見えない**。管理者でも、ここは自分のぶんだけ。
- **全体（政府）**（`/admin/shops`、管理者のみ）:
  - `GET /api/admin/shops`: 全ショップ（削除済み法人口座のものも含む）。絞り込み（`q` = オーナー名・アイテム・UUID の部分一致、`server_id`、`item`、`stock=out`）・並べ替え（`sort` = revenue / sales / stock / price / item / owner）・50件ずつのページ送り・期間（`days`）。件数・オーナー数・在庫の合計・在庫なしの数も返す。
  - `GET /api/admin/shops/stats`: 全体の統計。売上・税収・手取り・日別・売れ筋アイテム・売上の多いオーナー・サーバー別（ショップ数・在庫なし・販売回数・売上・税）。
  - `GET /api/admin/shops/export.csv`: 一覧の CSV（UTF-8 BOM つき、最大 5 万行、`= + - @` で始まるセルは数式にならないよう保護）。
- **「ショップ販売」の見分け方**: 売上の記録（`mce_transactions`）には、送金・マーケット購入・ペット・建築ポイント・アリーナの賞金なども入っている。ショップ販売は、`server_id` が `WEB` / `ARENA` / `API_BOT` ではなく、`item_id` が `PAY` / `BUILD_REWARD` / `WEB_PAYPAY` / `BOT_TRANSFER` / `MKT_*` / `PET_*` / `ARENA_*` ではなく、買い手とオーナーが別のもの（`SALE_WHERE`）。新しい種類の取引を足したら、ここに足す。
- **ショップごとの売上**: 売上の記録にはショップ（NPC）の識別子が無いので、「オーナー + アイテム + サーバー」で集計する。同じオーナーが同じサーバーに同じアイテムの店を複数持つと、それらは同じ数字になる（合計は記録から直接数えるので重複しない）。
- 画面はガラス版（`Shops.tsx` / `AdminShops.tsx`）と従来版（`shops.html` + `js/shops.js`。`/shops` と `/admin/shops` で同じページを使い、URL で切り替える）。入口は、メイン画面の「マイショップ」と、管理トップ・管理ナビの「ショップ」。

## 2. 外部 API（`/api/v1/*`、`ext-api.js`）

旧 mce-api（`Web/api`、ポート 3000）は mce-web に統合した。ドメイン・プロセスとも 1 つ。

法人口座の所有者が mce-web で発行した API キーで、残高照会・取引履歴・送金を自動化するための API。

### 2.1 共通仕様
- キー形式: `mcp_` + 48 桁の hex。発行時にのみ表示され、DB には SHA-256 ハッシュと末尾 4 桁（`key_hint`）だけを保存する。認証は `Authorization: Bearer mcp_...`。成功ごとに `last_used_at` を更新する。
- レート制限: 1 分あたり 60 リクエスト（`apiLimiter`）。
- CORS は `/api/v1` に対してだけ `*`（GET / POST / DELETE / OPTIONS）。
- 管理用に `.env` の `API_MANAGEMENT_SECRET` が必要（未設定なら管理エンドポイントは無効）。
- エラーは `sendServerError` で汎用メッセージに丸める。金額は `BigInt`（`parseAmount`）。

### 2.2 エンドポイント

| 区分 | API | 認証 |
|---|---|---|
| 公開（ショップ以外は `web.public_economy_api` がオンのときだけ） | `GET /api/economy/balance/:uuid`、`/api/economy/ranking`、`/api/shops`、`/api/shops/owner/:uuid`、`/api/transactions`、`/api/transactions/player/:uuid`、`/api/analytics/shop/:uuid`（mce-web 本体のルート。仕様書は `/api-docs`） | なし |
| キー認証 | `GET /api/v1/wallet/me`（残高） | API キー |
| キー認証 | `GET /api/v1/wallet/transactions`（直近 50 件） | API キー |
| キー認証 | `GET /api/v1/wallet/analytics`（日別売上 30 日） | API キー |
| キー認証 | `POST /api/v1/wallet/send`（`to_player`, `amount`） | API キー |
| 管理 | `POST /api/v1/internal/keys/generate`、`GET /api/v1/internal/keys`、`DELETE /api/v1/internal/keys/:id` | `X-Management-Secret` ヘッダ |

- 送金は `mce_transactions` に `server_id = API_BOT`、`item_id = BOT_TRANSFER` で記録する（税なし）。
- 管理シークレットの比較は SHA-256 に潰してから `timingSafeEqual` で行う（時間差攻撃対策）。

## 3. 既知の差異・注意点

- 統合前の mce-api は `/api/admin/economy/summary` と `/api/admin/government/ledger` を認証なしで公開していたが、統合後は mce-web 本体の管理者認証つきルートだけになった（外部から匿名で見たい場合は別途公開ルートを作る）。
- API キーの送金先は名前・UUID 指定のみで、自分宛て以外の制限は無い。
- アリーナのベットは「最初に連携した UUID」固定の口座から引き落とされる（[アリーナ.md](アリーナ.md)）。
