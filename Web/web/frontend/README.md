# フロント試作: Liquid Glass UI 版メイン画面

[Liquid Glass UI](https://liquidglass.onemorethink.dev)(React 19 + Tailwind CSS v4、WebGL2 描画、MIT)を使った、
メイン画面(残高・送金)の試作。既存の静的HTMLページとは独立していて、`/glass/` に出る。
管理画面の設定 `web.glass_ui`(`/admin/settings` の「Webサイト」)で、`/`(トップ)と `/main` をこの画面に切り替えられる(下記)。

- 既存の API(`/api/user/me`、`/api/site-config`、`/api/wallet/send`)と同一オリジンのセッションCookieをそのまま使う
- ライブラリは shadcn の registry から取得したファイルを `src/components/liquid-glass/` に**そのまま**置いている
  (「COPY VERBATIM」の方針。見た目は props と class だけで変える)。`@ui-sdk/core` / `@ui-sdk/react` に依存
- ライセンス表記: [`NOTICE.md`](NOTICE.md)

## ビルド

```bash
cd Web/web/frontend
npm ci
npm run build      # → ../glass-dist/ (gitignore。Express が https://<ドメイン>/glass/ で配信する)
npm run typecheck
```

ローカルで見るだけなら `npm run dev`(`/api` は `localhost:3200` へプロキシ)。

## ビルドとデプロイ

- GitHub Actions(`.github/workflows/build-frontend.yml`)が push/PR で型チェック＋ビルドし、
  `web-glass.tar.gz` を artifact として保存する。
- 本番(VM 105)には Node のビルド環境は要らない。tar.gz を `Web/web/` で展開して `glass-dist/` を置くだけ。
  (ファイルは都度読まれるので、`glass-dist/` の差し替えに再起動は不要。サーバーコードを更新したときだけ `pm2 restart`)

## オン/オフ(管理画面)

`/admin/settings` →「Webサイト」→「Liquid Glass 版メイン画面を使う」。

- オン: `/`(トップ)と `/main` が、**転送せずに**ガラス版の画面を返す(URLは `/` や `/main` のまま。JS/CSS は `/glass/assets/` から)。`/glass/` そのものは `/` に寄せる。`/main?classic=1` で従来表示(不具合時の逃げ道。ガラス版の下部にも「従来の表示で開く」リンクあり)
- オフ(既定): `/` は従来どおり `/login` へ、`/main` も従来表示。`/glass/` は管理者だけが確認用に開ける。一般ユーザーは `/main` に戻される
- `glass-dist/` が無いサーバーでは、オンにしても従来表示のまま
- 継続的に使うことになったら、jar と同じ Reposilite 配布(`-latest` 固定名)にする予定。

## 既知の注意点

- WebGL2 が無い環境では、各コンポーネントが素のCSS表現にフォールバックする(ライブラリの仕様)。
- JS は約 580 kB (gzip 200 kB)。既存の静的ページ(Tailwind CDN)より重い。
- 下部タブは 5 個まで(スマホ幅に収まる上限)。設定はヘッダーのボタンに置いた。
