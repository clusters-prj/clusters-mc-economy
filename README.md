# Clusters MC Economy

Minecraft サーバー向けの経済システム一式（Web ダッシュボード・マーケットプレイス・外部 API・Paper プラグイン）。

| ディレクトリ | 内容 |
|---|---|
| `Web/web` | Web ダッシュボード / マーケットプレイス / 外部連携 API (`/api/v1/*`) (Node.js, ポート 3200・ドメイン 1 つ) |
| `プラグイン/MCEconomy` | Paper プラグイン |
| `プラグイン/MCSkinBridge` | Geyser Extension (Paper ではない) |
| `仕様/` | DB・プラグイン・Web 等の仕様書 |

中央 MariaDB (`mceconomy`) を全コンポーネントが共有する。スキーマ変更は Java 側 (`DatabaseManager`) と Web 側 (`server.js`) の両方に波及する。

## ビルド / 起動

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
