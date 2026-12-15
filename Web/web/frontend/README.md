# フロント: Liquid Glass UI 版(全画面)

[Liquid Glass UI](https://liquidglass.onemorethink.dev)(React 19 + Tailwind CSS v4、WebGL2 描画、MIT)で作った、サイト全体のもう一つのフロント。
従来の静的HTML版(`../public/*.html`)と並べて持っていて、**管理画面の設定 `web.glass_ui`(`/admin/settings` →「Webサイト」)でサイト全体を切り替える**。
既存の API(同一オリジン・セッションCookie)をそのまま使うので、API やDBは共通。

- ライブラリは shadcn の registry から取得したファイルを `src/components/liquid-glass/` に**そのまま**置いている(「COPY VERBATIM」の方針。見た目は props と class だけで変える)。`@ui-sdk/core` / `@ui-sdk/react` に依存。ライセンス表記: [`NOTICE.md`](NOTICE.md)
- ルーターは依存なしの自前(`src/lib/router.tsx`、History API)。画面ごとに分割して読み込む(最初に開く画面のぶんだけ取得)。
- alert / confirm / prompt の代わりは `src/lib/dialogs.tsx`(ガラスのモーダル)。

## 構成

| 場所 | 内容 |
|---|---|
| `src/App.tsx` | URL → 画面の対応表(`ROUTES`)とプロバイダー |
| `src/lib/` | `router`(ルーター) / `api`(fetch の薄いラッパー) / `session`(ログイン状態・サイト設定) / `dialogs` / `market`(種別ラベル) |
| `src/ui/` | `Shell`(一般向けの枠・下部タブ) / `AdminShell`(管理画面の枠・専用ナビ) / `ui`(カード・ボタン・入力・モーダルなど) |
| `src/pages/` | 画面(従来のページと1対1) |

画面を足すときは、`src/pages/` に作り、`src/App.tsx` の `ROUTES` と、サーバー側 `server.js` の `GLASS_PAGES` の両方に URL を足す。

## 従来のまま残している画面

- **設計図プレビュー**(`/marketplace-preview`): three.js の3D表示で、別タブで開く独立ツールのため。
- **API仕様書**(`/api-docs`): Swagger UI。

## ビルド

```bash
cd Web/web/frontend
npm ci
npm run build      # → ../glass-dist/ (gitignore。Express が配信する)
npm run typecheck
```

ローカルで見るだけなら `npm run dev`(`/api` は `localhost:3200` へプロキシ)。

## ビルドとデプロイ

- GitHub Actions(`.github/workflows/build-frontend.yml`)が push/PR で型チェック＋ビルドし、`web-glass.tar.gz` を artifact として保存する。
- 本番(VM 105)には Node のビルド環境は要らない。tar.gz を `Web/web/` で展開して `glass-dist/` を置くだけ
  (ファイルは都度読まれるので、`glass-dist/` の差し替えに再起動は不要。サーバーコードを更新したときだけ `pm2 restart`)。
- 継続的に使うなら、jar と同じ Reposilite 配布(`-latest` 固定名)にする。

## オン/オフ(管理画面)

`/admin/settings` →「Webサイト」→「Liquid Glass 版メイン画面を使う」(`web.glass_ui`、既定オフ)。

- **オン**: `server.js` の `GLASS_PAGES` の各URLと `/` が、**転送せずに**ガラス版(SPA)を返す。URL は変わらない。JS/CSS は `/glass/assets/` から。
- **オフ**: すべて従来どおり。`/glass/` は管理者だけが確認用に開ける。一般ユーザーは `/main` に戻される。
- **逃げ道**: どのURLでも `?classic=1` を付けると従来表示になり、Cookie(`mce_classic`)で1日のあいだ保たれる(全ページ)。`?classic=0` で解除。ガラス版のフッターにも「従来の表示で開く」リンクがある。
- `glass-dist/` が無いサーバーでは、オンにしても従来表示のまま(サイトを壊さない)。
- ログイン状態の出し分けは、ガラス版の画面側(未ログインなら `/login` へ)と、各APIの認証が行う。`/glass/assets/` はログイン前の静的な部品なので、オンの間は誰でも取得できる(残高などのデータはAPIがログインを要求する)。

## テスト

`npm run test:ui`(画面。API は仮データ)と `npm run test:e2e`(実サーバー+本物のDB+実ブラウザの通し)。前提・実行方法は [`../test/README.md`](../test/README.md)。

## 既知の注意点

- WebGL2 が無い環境では、各コンポーネントが素のCSS表現にフォールバックする(ライブラリの仕様)。
- JS は最初の画面ぶんで約 470 kB(gzip 160 kB)+ 画面ごとの追加分。従来の静的ページ(Tailwind CDN)より重い。
- 下部タブは 5 個まで(スマホ幅に収まる上限)。設定・ログアウトはヘッダー(スマホのログアウトは設定画面の下)。
- ガラスは影・縁のぶん要素の外側まで canvas を描くので、`#root` で横方向をクリップしている(`src/index.css`)。
