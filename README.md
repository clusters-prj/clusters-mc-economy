# FJE (Fujimiya? 経済システム)

MinecraftKaguya から切り出した経済システム一式。

| ディレクトリ | 内容 |
|---|---|
| `Web/fjew` | Web ダッシュボード / マーケットプレイス (Node.js, ポート 3200) |
| `Web/fjeapi` | 外部連携用 REST API (Node.js, ポート 3000) |
| `プラグイン/FJEconomy` | Paper プラグイン |
| `プラグイン/FJESkinBridge` | Geyser Extension (Paper ではない) |
| `仕様/` | DB・プラグイン・Web 等の仕様書 |

中央 MariaDB (`fjeconomy`) を全コンポーネントが共有する。スキーマ変更は Java 側 (`DatabaseManager`) と Web 側 (`server.js`) の両方に波及する。

## ビルド / 起動

```bash
mvn -B clean package          # プラグイン (Java 25 / FJESkinBridge は 21)
cd Web/fjew && npm install && node server.js
cd Web/fjeapi && npm install && node server.js
```

各 Web は `.env.example` を元に `.env` を用意する。
