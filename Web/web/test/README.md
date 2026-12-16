# Web のテスト

| 何を | どこ | 実行 |
|---|---|---|
| 管理API(政府の概要・台帳・CSV・入金/出金/給付・**一括給付**・建築ポイントの付与実績) | `test/government.test.js`, `test/bulk-government.test.js` | `npm test` |
| **ショップの閲覧**(自分のぶんだけ見える・全体は管理者だけ・ショップ販売だけを数える) | `test/shops.test.js` | `npm test` |
| 実際に `server.js` を起動した、Liquid Glass 版の切り替え・ルーティング・`?classic=` | `test/glass-switch.test.js` | `npm test` |
| Liquid Glass 版の画面(API は仮データ。スマホ幅・PC幅) | `frontend/test/suites/*.cjs` | `cd frontend && npm run build && npm run test:ui [スイート名の一部]` |
| 実サーバー + 本物のDB + 実ブラウザの通し(ログイン→送金→出品→購入→証明書→政府→一括給付…) | `frontend/test/real-flow.cjs` | `cd frontend && npm run build && npm run test:e2e` |

## 前提

- **MariaDB 10.7 以上**(UUID 型を使うため)。接続先は環境変数で指定する:
  `TEST_DB_HOST`(127.0.0.1) / `TEST_DB_PORT`(3306) / `TEST_DB_USER`(root) / `TEST_DB_PASSWORD` / `TEST_DB_NAME`(mce_test)。
- ★ **テストは `TEST_DB_NAME` のデータベースを毎回 DROP して作り直す。** 誤って本番DBを消さないよう、名前が `_test` で終わらなければテストは中止する。本番DBには接続しない。
- DB のテーブルは、Java 側(`DatabaseManager#createTables`)のDDLを**ソースから取り出して**作る(手で複製しない)ので、スキーマを変えるとテストも追従する。Web 側だけが作るテーブルは `test/helpers.js` の `WEB_DDL` と、`server.js` 自身の起動時処理で作られる。
- 画面テストは Playwright を使う。`npx playwright install chromium` で Chromium を入れる(別リビジョンの Chromium が手元にあるなら `CHROMIUM_PATH` で実行ファイルを指定)。ガラスは WebGL2 で描くので、ヘッドレスでは swiftshader(ソフトウェア描画)を使い、**画面テストは時間がかかる**(全スイートで10分前後)。

## 書き方のメモ

- お金が動く処理は、必ず**「失敗したら何も変わらない」ことと「同時に実行しても残高を超えない」こと**をテストに入れる(`bulk-government.test.js` が見本)。
- 管理APIのテストは、認証を差し替えた小さな Express アプリ(`test/fixture.js`)に `registerAdminRoutes` を載せて行う。毎回同じ初期データになる(`seed`)。
- 画面テストの1件は `{ name, path, api, run, expect, absent, after }`。`api` はパス(または `"POST /パス"`)ごとの仮応答。`expect` は画面に出るべき文字、`after` は操作後の追加チェック(例: 送ったリクエストの中身)。横はみ出し・ブラウザのエラーは自動で失敗にする。
