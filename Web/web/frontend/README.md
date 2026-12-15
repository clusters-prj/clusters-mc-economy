# フロント試作: Liquid Glass UI 版メイン画面

[Liquid Glass UI](https://liquidglass.onemorethink.dev)(React 19 + Tailwind CSS v4、WebGL2 描画、MIT)を使った、
メイン画面(残高・送金)の試作。既存の静的HTMLページとは独立していて、`/glass/` に出る。

- 既存の API(`/api/user/me`、`/api/site-config`、`/api/wallet/send`)と同一オリジンのセッションCookieをそのまま使う
- ライブラリは shadcn の registry から取得したファイルを `src/components/liquid-glass/` に**そのまま**置いている
  (「COPY VERBATIM」の方針。見た目は props と class だけで変える)。`@ui-sdk/core` / `@ui-sdk/react` に依存
- ライセンス表記: [`NOTICE.md`](NOTICE.md)

## ビルド

```bash
cd Web/web/frontend
npm ci
npm run build      # → ../public/glass/ (gitignore。Express の静的配信で https://<ドメイン>/glass/ になる)
npm run typecheck
```

ローカルで見るだけなら `npm run dev`(`/api` は `localhost:3200` へプロキシ)。

## ビルドとデプロイ

- GitHub Actions(`.github/workflows/build-frontend.yml`)が push/PR で型チェック＋ビルドし、
  `web-glass.tar.gz` を artifact として保存する。
- 本番(VM 105)には Node のビルド環境は要らない。tar.gz を展開して `Web/web/public/glass/` に置くだけ
  (サーバー側のコード変更・再起動は不要。静的ファイルなので)。
- 継続的に使うことになったら、jar と同じ Reposilite 配布(`-latest` 固定名)にする予定。

## 既知の注意点

- WebGL2 が無い環境では、各コンポーネントが素のCSS表現にフォールバックする(ライブラリの仕様)。
- JS は約 580 kB (gzip 200 kB)。既存の静的ページ(Tailwind CDN)より重い。
- 下部タブは 5 個まで(スマホ幅に収まる上限)。設定はヘッダーのボタンに置いた。
