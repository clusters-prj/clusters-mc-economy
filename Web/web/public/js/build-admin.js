// 集計はマイクラ側プラグインが非同期で行うため、リクエスト登録後は完了までポーリングする
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

let pollTimer = null;

function formatDate(ts) {
    const d = new Date(ts);
    return d.toLocaleString('ja-JP', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
    });
}

// datetime-local の value（ローカル時刻の 2026-08-12T15:04）を生成する
function toDateTimeLocal(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function statusMeta(status) {
    switch (status) {
        case 'PENDING': return { label: '待機中', badge: 'bg-gray-100 text-gray-500' };
        case 'RUNNING': return { label: '集計中', badge: 'bg-blue-50 text-blue-600' };
        case 'DONE': return { label: '完了', badge: 'bg-green-50 text-green-600' };
        default: return { label: 'エラー', badge: 'bg-red-50 text-red-600' };
    }
}

// ---- ランキング表示(検索・並べ替え・棒グラフ・CSV) ----
let currentQuery = null;
let currentRanking = [];

const SORTERS = {
    score: (a, b) => b.score - a.score,
    blocks_placed: (a, b) => b.blocks_placed - a.blocks_placed,
    blocks_broken: (a, b) => b.blocks_broken - a.blocks_broken,
    player_name: (a, b) => String(a.player_name).localeCompare(String(b.player_name), 'ja'),
};
const MEDALS = ['bg-amber-400 text-white', 'bg-gray-300 text-white', 'bg-orange-300 text-white'];

function renderRankingList() {
    const sortKey = document.getElementById('rankSort').value;
    const keyword = document.getElementById('rankSearch').value.trim().toLowerCase();
    const sorted = [...currentRanking].sort(SORTERS[sortKey]);
    const max = Math.max(1, ...sorted.map((r) => Number(r[sortKey === 'player_name' ? 'score' : sortKey]) || 0));
    const metric = sortKey === 'player_name' ? 'score' : sortKey;

    const total = currentRanking.reduce((acc, r) => ({
        placed: acc.placed + Number(r.blocks_placed), broken: acc.broken + Number(r.blocks_broken), score: acc.score + Number(r.score),
    }), { placed: 0, broken: 0, score: 0 });
    document.getElementById('rankSummary').textContent =
        `${currentRanking.length}人 ・ 設置 ${window.mce.formatYen(total.placed)} / 破壊 ${window.mce.formatYen(total.broken)} / スコア合計 ${window.mce.formatYen(total.score)}`;

    const listEl = document.getElementById('ranking');
    listEl.innerHTML = '';
    sorted.forEach((row, index) => {
        if (keyword && !String(row.player_name).toLowerCase().includes(keyword)) return;
        const rank = index + 1; // 検索で絞っても順位は全体の順位のまま
        const medal = sortKey !== 'player_name' && rank <= 3 ? MEDALS[rank - 1] : 'bg-gray-100 text-gray-400';
        const width = Math.max(2, ((Number(row[metric]) || 0) / max) * 100);
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl shadow-sm p-3 space-y-2';
        card.innerHTML = `
            <div class="flex justify-between items-center">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="text-xs font-black w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${medal}">${sortKey === 'player_name' ? '' : rank}</span>
                    <div class="flex flex-col min-w-0">
                        <span class="text-sm font-bold text-gray-800 truncate">${window.mce.escapeHtml(row.player_name)}</span>
                        <span class="text-[10px] text-gray-400">設置 ${window.mce.formatYen(row.blocks_placed)} ・ 破壊 ${window.mce.formatYen(row.blocks_broken)}</span>
                    </div>
                </div>
                <span class="text-base font-black text-brand-700 shrink-0">${window.mce.formatYen(row.score)}</span>
            </div>
            <div class="h-1.5 bg-gray-100 rounded-full"><div class="h-1.5 rounded-full bg-brand-500" style="width:${width.toFixed(1)}%"></div></div>
        `;
        listEl.appendChild(card);
    });
}

// CSV: 先頭が = + - @ のセルは数式として実行されないよう ' を前置する
function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadRankingCsv() {
    if (!currentQuery || currentRanking.length === 0) return alert('ダウンロードできる結果がありません');
    const rows = [['順位', 'プレイヤー', '設置', '破壊', 'スコア']];
    [...currentRanking].sort(SORTERS.score).forEach((r, i) => rows.push([i + 1, r.player_name, r.blocks_placed, r.blocks_broken, r.score]));
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
    const safe = (t) => String(t).replace(/[^0-9A-Za-z]+/g, '');
    const name = `build-ranking_${currentQuery.server_id}_${safe(currentQuery.range_start).slice(0, 12)}-${safe(currentQuery.range_end).slice(0, 12)}.csv`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}

function renderRanking(query) {
    const meta = statusMeta(query.status);
    document.getElementById('resultSection').classList.remove('hidden');
    document.getElementById('resultStatus').textContent = meta.label;
    document.getElementById('resultStatus').className = `text-xs font-bold px-2 py-0.5 rounded-full ${meta.badge}`;
    document.getElementById('resultRange').textContent =
        `${query.server_id} ・ ${formatDate(query.range_start)} 〜 ${formatDate(query.range_end)}`;

    const noteEl = document.getElementById('resultNote');
    if (query.error_message) {
        noteEl.textContent = query.error_message;
        noteEl.classList.remove('hidden');
    } else {
        noteEl.classList.add('hidden');
    }

    currentQuery = query;
    currentRanking = query.ranking || [];
    document.getElementById('rankingTools').classList.toggle('hidden', currentRanking.length === 0);
    document.getElementById('rankingEmpty').classList.toggle(
        'hidden', currentRanking.length > 0 || query.status !== 'DONE');
    renderRankingList();
}

async function pollQuery(queryId, startedAt) {
    const { res, data } = await window.mce.fetchJson(`/api/admin/build/queries/${queryId}`);
    if (!res.ok) {
        alert(data.error || '集計結果の取得に失敗しました');
        return;
    }

    renderRanking(data);

    if (data.status === 'DONE' || data.status === 'ERROR') {
        loadQueries();
        return;
    }
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        document.getElementById('resultNote').textContent =
            'マイクラサーバーからの応答がありません。プラグインが起動しているか確認してください。';
        document.getElementById('resultNote').classList.remove('hidden');
        return;
    }
    pollTimer = setTimeout(() => pollQuery(queryId, startedAt), POLL_INTERVAL_MS);
}

async function loadServers() {
    const { res, data } = await window.mce.fetchJson('/api/admin/build/servers');
    if (!res.ok) return;

    const selectEl = document.getElementById('fServer');
    selectEl.innerHTML = '';
    const servers = data.length > 0 ? data : ['Town','Live','Beta'];
    for (const serverId of servers) {
        const option = document.createElement('option');
        option.value = serverId;
        option.textContent = serverId;
        selectEl.appendChild(option);
    }
}

async function loadQueries() {
    const { res, data } = await window.mce.fetchJson('/api/admin/build/queries');
    if (!res.ok) return;

    const listEl = document.getElementById('queryList');
    listEl.innerHTML = '';
    for (const query of data) {
        const meta = statusMeta(query.status);
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl shadow-sm p-3 flex justify-between items-center cursor-pointer hover:bg-gray-50 transition';
        card.innerHTML = `
            <div class="flex flex-col gap-0.5">
                <span class="text-xs font-bold text-gray-800">${window.mce.escapeHtml(query.server_id)}</span>
                <span class="text-[10px] text-gray-400">${formatDate(query.range_start)} 〜 ${formatDate(query.range_end)}</span>
            </div>
            <span class="text-xs font-bold ${meta.badge} px-2 py-0.5 rounded-full">${meta.label}</span>
        `;
        card.addEventListener('click', () => {
            clearTimeout(pollTimer);
            pollQuery(query.id, Date.now());
        });
        listEl.appendChild(card);
    }
}

document.getElementById('runBtn').addEventListener('click', async () => {
    const server_id = document.getElementById('fServer').value;
    const range_start = document.getElementById('fStart').value;
    const range_end = document.getElementById('fEnd').value;

    if (!server_id || !range_start || !range_end) {
        alert('対象サーバーと集計期間を入力してください');
        return;
    }

    try {
        const { res, data } = await window.mce.fetchJson('/api/admin/build/queries', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ server_id, range_start, range_end })
        });
        if (!res.ok) throw new Error(data.error || '集計リクエストの登録に失敗しました');

        clearTimeout(pollTimer);
        loadQueries();
        pollQuery(data.query_id, Date.now());
    } catch (err) {
        alert(err.message);
    }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
    const { data } = await window.mce.fetchJson('/api/auth/logout', { method: 'POST' });
    if (data.success) window.location.href = '/login';
});


// ---- 期間プリセット(ローカル時刻。週は月曜はじまり) ----
function applyPreset(name) {
    const now = new Date();
    const day = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0);
    const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 0);
    const sinceMonday = (now.getDay() + 6) % 7;
    let start; let end;
    switch (name) {
        case 'today': start = day(0); end = now; break;
        case 'yesterday': start = day(-1); end = endOfDay(day(-1)); break;
        case 'thisweek': start = day(-sinceMonday); end = now; break;
        case 'lastweek': start = day(-sinceMonday - 7); end = endOfDay(day(-sinceMonday - 1)); break;
        case 'thismonth': start = new Date(now.getFullYear(), now.getMonth(), 1); end = now; break;
        default: return;
    }
    document.getElementById('fStart').value = toDateTimeLocal(start);
    document.getElementById('fEnd').value = toDateTimeLocal(end);
}

// ---- 付与実績(定期集計の結果。mce_build_rewards) ----
let rewardPage = 1;
let rewardPages = 1;
let rewardServersLoaded = false;

function rewardQuery(extra = {}) {
    const p = new URLSearchParams();
    const set = (k, id) => { const v = document.getElementById(id).value.trim(); if (v) p.set(k, v); };
    set('server_id', 'rServer'); set('from', 'rFrom'); set('to', 'rTo'); set('q', 'rQ');
    Object.entries(extra).forEach(([k, v]) => p.set(k, v));
    return p.toString();
}

async function loadRewards() {
    const { res, data } = await window.mce.fetchJson(`/api/admin/build/rewards?${rewardQuery({ page: rewardPage })}`);
    if (!res.ok) {
        document.getElementById('rewardSummary').textContent = data.error || '付与実績の取得に失敗しました';
        return;
    }
    if (!rewardServersLoaded) {
        rewardServersLoaded = true;
        const sel = document.getElementById('rServer');
        data.servers.forEach((s) => {
            const o = document.createElement('option');
            o.value = s; o.textContent = s; sel.appendChild(o);
        });
    }
    document.getElementById('rewardCsv').href = `/api/admin/build/rewards/export.csv?${rewardQuery()}`;
    rewardPages = Math.max(1, Math.ceil(data.total / data.page_size));
    document.getElementById('rewardSummary').textContent =
        `${data.total.toLocaleString()} 件 ・ ${data.players}人 ・ 付与ポイント合計 ${window.mce.formatYen(Number(data.points))}`;
    document.getElementById('rPageInfo').textContent = `${rewardPage} / ${rewardPages}`;
    document.getElementById('rPrev').disabled = rewardPage <= 1;
    document.getElementById('rNext').disabled = rewardPage >= rewardPages;
    document.getElementById('rewardList').innerHTML = data.rows.length === 0
        ? '<div class="py-4 text-gray-400 text-center">該当する付与実績はありません</div>'
        : data.rows.map((r) => `
            <div class="py-2 flex justify-between gap-3">
                <div class="min-w-0">
                    <span class="font-bold text-gray-700">${window.mce.escapeHtml(r.player_name)}</span>
                    <span class="text-gray-400">${window.mce.escapeHtml(r.server_id)}</span>
                    <div class="text-[10px] text-gray-400">${formatDate(r.period_start)} 〜 ${formatDate(r.period_end)} ・ 設置 ${window.mce.formatYen(r.blocks_placed)} / 破壊 ${window.mce.formatYen(r.blocks_broken)} / スコア ${window.mce.formatYen(r.score)}</div>
                </div>
                <div class="font-black text-brand-700 whitespace-nowrap">+${window.mce.formatYen(Number(r.points_granted))}</div>
            </div>`).join('');
}

document.querySelectorAll('#presets [data-preset]').forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
document.getElementById('rankSearch').addEventListener('input', renderRankingList);
document.getElementById('rankSort').addEventListener('change', renderRankingList);
document.getElementById('rankCsv').addEventListener('click', downloadRankingCsv);
document.getElementById('rewardFilter').addEventListener('submit', (e) => { e.preventDefault(); rewardPage = 1; loadRewards(); });
document.getElementById('rReset').addEventListener('click', () => { document.getElementById('rewardFilter').reset(); rewardPage = 1; loadRewards(); });
document.getElementById('rPrev').addEventListener('click', () => { if (rewardPage > 1) { rewardPage--; loadRewards(); } });
document.getElementById('rNext').addEventListener('click', () => { if (rewardPage < rewardPages) { rewardPage++; loadRewards(); } });

async function init() {
    const user = await window.mce.requireAuth();
    if (!user) return;

    const { res } = await window.mce.fetchJson('/api/admin/build/queries');
    if (res.status === 403) {
        document.getElementById('forbidden').classList.remove('hidden');
        return;
    }
    document.getElementById('adminContent').classList.remove('hidden');

    const now = new Date();
    document.getElementById('fEnd').value = toDateTimeLocal(now);
    document.getElementById('fStart').value = toDateTimeLocal(new Date(now.getTime() - 24 * 60 * 60 * 1000));

    loadServers();
    loadQueries();
    loadRewards();
}

window.mce.onReloadNeeded(init);
