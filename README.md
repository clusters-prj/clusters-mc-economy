# Clusters MC Economy

MinecraftKaguya から切り出した経済システム一式。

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
cd Web/web && npm install && node server.js
cd Web/web/frontend && npm ci && npm run build   # Liquid Glass 版フロント → Web/web/glass-dist/ (任意。管理画面の設定で切り替え)
```

各 Web は `.env.example` を元に `.env` を用意する。
