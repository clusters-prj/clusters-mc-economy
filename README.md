# Clusters MC Economy

Minecraft サーバー向けの経済システム一式（Web ダッシュボード・マーケットプレイス・外部 API・Paper プラグイン）。

| ディレクトリ | 内容 |
|---|---|
| `Web/web` | Web ダッシュボード / マーケットプレイス / 外部連携 API (`/api/v1/*`) (Node.js, ポート 3200・ドメイン 1 つ) |
| `プラグイン/MCEconomy` | Paper プラグイン |
| `プラグイン/MCSkinBridge` | Geyser Extension (Paper ではない) |
| `仕様/` | DB・プラグイン・Web 等の仕様書 |

中央 MariaDB (`mceconomy`) を全コンポーネントが共有する。スキーマ変更は Java 側 (`DatabaseManager`) と Web 側 (`server.js`) の両方に波及する。

## 旧版(FJ…)から移行する

旧 `MinecraftKaguya`(fjew / fjeapi / FJEconomy)から切り替えるときは、[移行/README.md](移行/README.md)。テーブル名の付け替え SQL(元に戻す SQL つき)と、旧 `config.yml` の設定を引き継ぐツール、手順書がある。

## Docker で起動(DB 付き・いちばん簡単)

Web ダッシュボードと MariaDB を一度に起動する。Node や MariaDB を自分で入れる必要はない。**コマンドは必ずリポジトリのルート(`docker-compose.yml` があるフォルダ)で実行する**(`Web/web` の `.env` は Docker を使わない起動用で、別のファイル)。

```bash
cp .env.example .env
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .env   # 必須。.env の空の SESSION_SECRET= 行は消す
docker compose up -d --build
```

→ http://localhost:3200 (Liquid Glass 版フロントもイメージ内でビルドされる)

- テーブルは Web の起動時に自動で作られる(Minecraft 側の残高・ショップなどのテーブルも)。Paper サーバーのプラグインより先に Web だけを起動しても動くが、残高などのデータは、プラグインが動くまで空のまま。
- `.env` の `DB_PASSWORD` / `DB_ROOT_PASSWORD` は必ず変える。`ADMIN_EMAILS` に管理者のメールアドレス、`SMTP_*` にメール送信設定を書く。
- DB のデータ・セッション・マーケットプレイスのアップロードは Docker ボリューム(`db-data` など)に残る。`docker compose down` では消えない(`-v` を付けると消える)。
- Minecraft サーバー(プラグイン)から同じ DB に繋ぐときは、`.env` の `DB_PUBLISH=0.0.0.0:3306` にして、プラグイン側の `config.yml` の `database.url` を `jdbc:mariadb://<このPCのIP>:3306/mceconomy` にする(ファイアウォールで信頼できるIPだけに制限すること)。
- **テスト連携**(Minecraft サーバーなしで連携を試す): `.env` に `ENABLE_TEST_LINK=true` を書いて再起動。管理者でログインして連携画面(メイン/設定)を開くと、「Java 版で発行」「統合版で発行」が出る。押すと、テスト用のプレイヤー(残高10,000)と連携コードが作られ、入力欄に入るので、「連携する」を押すだけ。本番では `false`(既定)のままにする。
- 更新: `git pull && docker compose up -d --build`（`--build` を付けないと、古いイメージのまま動く）。ログ: `docker compose logs -f web`。
- 公開するときは、手前に HTTPS のリバースプロキシ(Cloudflare Tunnel / Caddy / nginx など)を置き、`APP_BASE_URL` を公開URLにする。

### ログイン方法(メールなしでも使える)と、最初の管理者

メールでの登録は SMTP 設定(`SMTP_*`)が必要。メールを使わない場合は **Google / Discord でログイン**できる(各社が確認済みと返したメールアドレスだけを信用する)。

1. 各社の管理画面でアプリを作り、クライアントIDとシークレットを `.env` に書く。**リダイレクトURI**に次を登録する(`APP_BASE_URL` と完全に一致させる):
   - Google (Google Cloud Console → API とサービス → 認証情報 → OAuth クライアント ID「ウェブ アプリケーション」): `<APP_BASE_URL>/api/auth/oauth/google/callback`
   - Discord (Developer Portal → OAuth2 → Redirects): `<APP_BASE_URL>/api/auth/oauth/discord/callback`
2. `.env` の `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` を埋め、`docker compose up -d`。設定したものだけ、ログイン画面にボタンが出る。
3. **最初の管理者**: `.env` の `ADMIN_EMAILS` に自分のメールアドレスを書いておき、そのメールアドレスの Google / Discord アカウントでログインすれば、管理者になる(`/admin`)。
4. 外部ログインを使えない場合は、コマンドで作る(メール確認なし):
   ```bash
   docker compose exec web node create-admin.js you@example.com        # パスワードは自動生成して表示
   docker compose exec web node create-admin.js you@example.com 'パスワード8文字以上'
   ```
   このメールアドレスも `ADMIN_EMAILS` に入れておくこと(入れ忘れると、コマンドが教えてくれる)。

## ビルド / 起動(Docker を使わない場合)

```bash
mvn -B clean package          # プラグイン (Java 25 / MCSkinBridge は 21)
cd Web/web && cp .env.example .env     # 初回だけ。.env に DB 接続情報・SESSION_SECRET などを書く(.env は Git に入らない)
cd Web/web && npm install && node server.js
cd Web/web/frontend && npm ci && npm run build   # Liquid Glass 版フロント → Web/web/glass-dist/ (任意。管理画面の設定で切り替え)
```

各 Web は `.env.example` を元に `.env` を用意する。

## テスト

Web のテスト(管理API・一括給付・Liquid Glass 版の切り替え・画面・実サーバーでの通し)は [`Web/web/test/README.md`](Web/web/test/README.md)。
MariaDB 10.7 以上が要る(`TEST_DB_*` で指定。テスト用DBは毎回作り直すので、名前は `_test` で終わるものだけ使える)。CI は `.github/workflows/test-web.yml`。

```bash
cd Web/web && npm ci && npm test                                  # 管理API・切り替え
cd Web/web/frontend && npm ci && npm run build && npm run test:ui && npm run test:e2e   # 画面・通し
```
