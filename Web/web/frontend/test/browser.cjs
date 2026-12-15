// テスト用ブラウザの起動。ガラスは WebGL2 で描くので、ヘッドレスでは swiftshader(ソフトウェア描画)を使う。
// 手元に別リビジョンの Chromium しか無いときは、CHROMIUM_PATH でその実行ファイルを指定する(CI は `npx playwright install chromium`)。
const { chromium } = require('playwright');

const launch = () => chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
});

module.exports = { launch };
