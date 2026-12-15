// 政府の一括給付(ガラス版の画面): 貼り付け/CSVの解釈、下見、実行、全員モード
const posted = {};
const previewOk = (extra = {}) => ({
    mode: 'list', ok: true, count: 2, total: '1500', balance: '1000000', after: '998500', shortfall: false, error_count: 0, truncated: false,
    items: [{ index: 1, input: 'Taro', name: 'Taro', amount: '1000', reason: 'イベント賞金', error: null }, { index: 2, input: 'Hanako', name: 'Hanako', amount: '500', reason: '共通', error: null }], ...extra,
});
const base = {
    '/api/admin/government/overview': () => ({ exists: true, balance: 1000000, income_30d: 0, outflow_30d: 0 }),
    '/api/admin/government/stats': () => ({ days: 30, series: [{ date: '2026-12-01', income: 0, outflow: 0 }], breakdown: [] }),
    '/api/admin/government/ledger/search': () => ({ page: 1, page_size: 50, total: 0, income: 0, outflow: 0, types: [], rows: [] }),
};
const section = (pg) => pg.locator('section, div').filter({ has: pg.locator('h2:has-text("一括給付")') }).last();
const fillList = async (pg, text) => { await pg.locator('textarea').fill(text); await pg.locator('input[maxlength="100"]').last().fill('共通'); };
const body = (req) => JSON.parse(req.postData());
// 下見が出るまで待つ(描画が遅い環境でも安定させる)
const preview = (pg) => pg.waitForSelector('[data-testid="bulk-preview"]', { timeout: 15000 });

module.exports = {
    tests: [
        {
            name: 'リストの貼り付け: 見出し行・空行・#行・引用符・タブ・理由のカンマを正しく解釈して下見に渡す',
            path: '/admin/government',
            api: { ...base, 'POST /api/admin/government/bulk/preview': ({ req }) => { posted.preview = body(req); return previewOk(); } },
            run: async (pg) => {
                await fillList(pg, '﻿名前,金額,理由\n\n# コメント\nTaro,"1,000",イベント賞金\n"Han ""H"" ako"\t500\tA,B 付き\n11111111-1111-1111-1111-111111111111');
                await pg.click('button:has-text("下見する")');
                await preview(pg);
            },
            after: async () => {
                const b = posted.preview;
                return b.mode === 'list' && b.reason === '共通' && b.rows.length === 3
                    && b.rows[0].to === 'Taro' && b.rows[0].amount === '1000' && b.rows[0].reason === 'イベント賞金'
                    && b.rows[1].to === 'Han "H" ako' && b.rows[1].amount === '500' && b.rows[1].reason === 'A,B 付き'
                    && b.rows[2].to === '11111111-1111-1111-1111-111111111111' && b.rows[2].amount === undefined;
            },
            expect: ['対象', '2 人', '1,500 円', '実行後の残高', '998,500 円', 'この内容で実行する'],
            shot: 's5-bulk',
        },
        {
            name: 'CSVファイルを選ぶとリストに入る',
            path: '/admin/government',
            api: base,
            run: async (pg) => {
                require('node:fs').writeFileSync(require('node:os').tmpdir() + '/mce-bulk.csv', 'name,amount\nTaro,100\nHanako,200\n');
                await pg.setInputFiles('input[type=file][accept*=csv]', require('node:os').tmpdir() + '/mce-bulk.csv');
                await pg.waitForTimeout(300);
            },
            after: async (pg) => (await pg.locator('textarea').inputValue()).includes('Taro,100'),
        },
        {
            name: '問題のある行があると実行ボタンが押せず、理由が出る',
            path: '/admin/government',
            api: {
                ...base,
                'POST /api/admin/government/bulk/preview': () => previewOk({
                    ok: false, error_count: 1,
                    items: [{ index: 1, input: 'Nobody', name: null, amount: '10', reason: '共通', error: 'プレイヤーが見つかりません' }, { index: 2, input: 'Hanako', name: 'Hanako', amount: '500', reason: '共通', error: null }],
                }),
            },
            run: async (pg) => { await fillList(pg, 'Nobody,10\nHanako,500'); await pg.click('button:has-text("下見する")'); await preview(pg); },
            expect: ['問題のある行が 1 件あります', 'プレイヤーが見つかりません'],
            after: async (pg) => pg.locator('button:has-text("この内容で実行する")').isDisabled(),
        },
        {
            name: '残高不足(shortfall)では実行できない',
            path: '/admin/government',
            api: { ...base, 'POST /api/admin/government/bulk/preview': () => previewOk({ ok: false, shortfall: true, total: '2000000', after: '-1000000' }) },
            run: async (pg) => { await fillList(pg, 'Taro,1000000\nHanako,1000000'); await pg.click('button:has-text("下見する")'); await preview(pg); },
            expect: ['政府の残高を超えているので、実行できません'],
            after: async (pg) => pg.locator('button:has-text("この内容で実行する")').isDisabled(),
        },
        {
            name: '実行: 確認ダイアログのあと、下見の件数・合計を添えて送る',
            path: '/admin/government',
            api: {
                ...base,
                'POST /api/admin/government/bulk/preview': () => previewOk(),
                'POST /api/admin/government/bulk/execute': ({ req }) => { posted.exec = body(req); return { success: true, batch_id: 'abc123', count: 2, total: '1500', message: '2 人に、合計 1500 を給付しました' }; },
            },
            run: async (pg) => {
                await fillList(pg, 'Taro,1000\nHanako,500');
                await pg.click('button:has-text("下見する")'); await preview(pg);
                await pg.click('button:has-text("この内容で実行する")'); await pg.waitForTimeout(300);
                posted.confirmText = await pg.locator('[role=dialog]').innerText();
                await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(700);
            },
            after: async (pg) => posted.exec && posted.exec.expected_total === '1500' && posted.exec.expected_count === 2 && posted.exec.rows.length === 2
                && /2人に、合計 1,500 円 を給付します/.test(posted.confirmText) && /取り消せません/.test(posted.confirmText)
                && (await pg.evaluate(() => document.body.innerText)).includes('一括ID #abc123'),
        },
        {
            name: '入力を変えると、前の下見は消える(下見と実行がずれない)',
            path: '/admin/government',
            api: { ...base, 'POST /api/admin/government/bulk/preview': () => previewOk() },
            run: async (pg) => {
                await fillList(pg, 'Taro,1000');
                await pg.click('button:has-text("下見する")'); await preview(pg);
                await pg.locator('textarea').fill('Taro,2000'); await pg.waitForTimeout(200);
            },
            absent: ['この内容で実行する'],
        },
        {
            name: '全員モード: 人数つきの強い確認、金額は1人あたり',
            path: '/admin/government',
            api: {
                ...base,
                'POST /api/admin/government/bulk/preview': ({ req }) => { posted.allPreview = body(req); return previewOk({ mode: 'all', count: 250, total: '2500', after: '997500', truncated: true }); },
                'POST /api/admin/government/bulk/execute': ({ req }) => { posted.allExec = body(req); return { success: true, batch_id: 'ffffff', count: 250, total: '2500', message: '250 人に、合計 2500 を給付しました' }; },
            },
            run: async (pg) => {
                await pg.click('button:has-text("全員に同額")');
                await pg.locator('input[inputmode=numeric]').last().fill('10');
                await pg.locator('input[maxlength="100"]').last().fill('全員配布');
                await pg.click('button:has-text("下見する")'); await preview(pg);
                posted.hasTrunc = (await pg.evaluate(() => document.body.innerText)).includes('先頭の20人だけ表示');
                await pg.click('button:has-text("この内容で実行する")'); await pg.waitForTimeout(300);
                posted.allConfirm = await pg.locator('[role=dialog]').innerText();
                await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(600);
            },
            after: async () => posted.allPreview.mode === 'all' && posted.allPreview.amount === '10' && !posted.allPreview.rows
                && posted.hasTrunc && /プレイヤー全員（250人）に、1人あたり 10 円/.test(posted.allConfirm)
                && posted.allExec.expected_count === 250 && posted.allExec.expected_total === '2500',
        },
        {
            name: 'サーバーのエラー(状況が変わった等)をそのまま表示する',
            path: '/admin/government',
            api: {
                ...base,
                'POST /api/admin/government/bulk/preview': () => previewOk(),
                'POST /api/admin/government/bulk/execute': () => ({ __status: 409, body: { error: '下見のあとで状況が変わりました。もう一度「下見」から行ってください' } }),
            },
            run: async (pg) => {
                await fillList(pg, 'Taro,1000');
                await pg.click('button:has-text("下見する")'); await preview(pg);
                await pg.click('button:has-text("この内容で実行する")'); await pg.waitForTimeout(300);
                await pg.click('[role=dialog] button:has-text("実行する")'); await pg.waitForTimeout(600);
            },
            expect: ['下見のあとで状況が変わりました'],
            absent: ['この内容で実行する'],
        },
    ],
};
