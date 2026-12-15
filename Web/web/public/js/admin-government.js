// 政府の管理画面: 残高・収支グラフ・台帳(検索/CSV)・入金/出金/給付。
const esc = (s) => window.mce.escapeHtml(s);
const num = (v) => Number(v || 0);
let unit = '円';
let days = 30;
let page = 1;
let lastTotalPages = 1;
let op = 'add';
let pendingBody = null;

const OP_META = {
    add: { label: '入金', help: '政府口座に資金を追加します（通貨を新しく発行する操作です）。ゲーム内の /mcgovernment add と同じです。', verb: '追加' },
    withdraw: { label: '出金', help: '政府口座から資金を引き出します。残高が足りないと実行できません。ゲーム内の withdraw と同じです。', verb: '引き出し' },
    distribute: { label: '給付', help: '政府口座から指定したプレイヤーへ送ります。ゲーム内の distribute と同じです。削除済みの法人口座は選べません。', verb: '給付' },
};

const el = (id) => document.getElementById(id);
const fmtMoney = (v) => `${window.mce.formatYen(num(v))}`;
const fmtDate = (ts) => new Date(ts).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function setUnit(u) {
    unit = u;
    document.querySelectorAll('.unit').forEach((e) => { e.textContent = u; });
}

// ---- 概要 ----
async function loadOverview() {
    const { res, data } = await window.mce.fetchJson('/api/admin/government/overview');
    if (res.status === 403) return false;
    if (!res.ok) throw new Error(data.error || '概要の取得に失敗しました');
    el('govBalance').textContent = fmtMoney(data.balance);
    el('govIncome').textContent = fmtMoney(data.income_30d);
    el('govOutflow').textContent = fmtMoney(data.outflow_30d);
    el('noGov').classList.toggle('hidden', data.exists);
    return true;
}

// ---- グラフ(ライブラリなしのSVG) ----
function renderChart(series) {
    const W = 600, H = 170, padL = 6, padR = 6, padT = 14, padB = 22;
    const max = Math.max(1, ...series.map((d) => Math.max(num(d.income), num(d.outflow))));
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const slot = innerW / series.length;
    const bw = Math.max(1.5, Math.min(14, slot / 2 - 1));
    const y = (v) => padT + innerH - (num(v) / max) * innerH;
    let bars = '';
    series.forEach((d, i) => {
        const x = padL + i * slot + slot / 2;
        const tip = `${d.date}  収入 ${fmtMoney(d.income)} / 支出 ${fmtMoney(d.outflow)} ${unit}`;
        bars += `<g><title>${esc(tip)}</title>
            <rect x="${(x - bw - 0.5).toFixed(1)}" y="${y(d.income).toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + innerH - y(d.income)).toFixed(1)}" rx="1.5" fill="#10b981"/>
            <rect x="${(x + 0.5).toFixed(1)}" y="${y(d.outflow).toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + innerH - y(d.outflow)).toFixed(1)}" rx="1.5" fill="#f43f5e"/>
            <rect x="${(x - slot / 2).toFixed(1)}" y="${padT}" width="${slot.toFixed(1)}" height="${innerH}" fill="transparent"/></g>`;
    });
    const label = (i) => series[i] ? series[i].date.slice(5) : '';
    const xl = (i) => (padL + i * slot + slot / 2).toFixed(1);
    const mid = Math.floor(series.length / 2);
    el('chart').innerHTML = `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="収入と支出の日別グラフ">
            <line x1="${padL}" x2="${W - padR}" y1="${padT + innerH}" y2="${padT + innerH}" stroke="#e5e7eb"/>
            <line x1="${padL}" x2="${W - padR}" y1="${padT}" y2="${padT}" stroke="#f3f4f6" stroke-dasharray="3 3"/>
            <text x="${padL}" y="${padT - 3}" font-size="10" fill="#9ca3af">${esc(fmtMoney(max))} ${esc(unit)}</text>
            ${bars}
            <text x="${xl(0)}" y="${H - 6}" font-size="10" fill="#9ca3af" text-anchor="start">${label(0)}</text>
            <text x="${xl(mid)}" y="${H - 6}" font-size="10" fill="#9ca3af" text-anchor="middle">${label(mid)}</text>
            <text x="${xl(series.length - 1)}" y="${H - 6}" font-size="10" fill="#9ca3af" text-anchor="end">${label(series.length - 1)}</text>
        </svg>`;
}

function renderBreakdown(items) {
    const box = el('breakdown');
    if (items.length === 0) {
        box.innerHTML = '<p class="text-xs text-gray-400">この期間の取引はありません</p>';
        return;
    }
    const max = Math.max(...items.map((i) => num(i.total)), 1);
    box.innerHTML = items.map((i) => {
        const color = i.direction === 'in' ? 'bg-emerald-500' : i.direction === 'out' ? 'bg-rose-500' : 'bg-gray-400';
        const sign = i.direction === 'in' ? '+' : i.direction === 'out' ? '-' : '';
        return `<div>
            <div class="flex justify-between text-xs"><span class="font-bold text-gray-700">${esc(i.label)}</span><span class="text-gray-500">${sign}${fmtMoney(i.total)} ${esc(unit)}</span></div>
            <div class="h-1.5 bg-gray-100 rounded-full mt-1"><div class="h-1.5 rounded-full ${color}" style="width:${Math.max(2, (num(i.total) / max) * 100).toFixed(1)}%"></div></div>
        </div>`;
    }).join('');
}

async function loadStats() {
    const { res, data } = await window.mce.fetchJson(`/api/admin/government/stats?days=${days}`);
    if (!res.ok) return;
    renderChart(data.series);
    renderBreakdown(data.breakdown);
    document.querySelectorAll('.rangeTab').forEach((b) => {
        const active = Number(b.dataset.days) === days;
        b.className = `rangeTab px-3 py-1 rounded-full ${active ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-500'}`;
    });
}

// ---- 台帳 ----
function filterParams() {
    const p = new URLSearchParams();
    if (el('fType').value) p.set('type', el('fType').value);
    if (el('fFrom').value) p.set('from', el('fFrom').value);
    if (el('fTo').value) p.set('to', el('fTo').value);
    if (el('fQ').value.trim()) p.set('q', el('fQ').value.trim());
    return p;
}

let typesLoaded = false;
function fillTypes(types) {
    if (typesLoaded) return;
    typesLoaded = true;
    el('fType').innerHTML = '<option value="">すべての種類</option>' +
        '<option value="__in">収入のみ</option><option value="__out">支出のみ</option>' +
        types.map((t) => `<option value="${esc(t.type)}">${esc(t.label)}</option>`).join('');
}

// 「収入のみ/支出のみ」は type ではなく direction で送る
function buildQuery(extra = {}) {
    const p = filterParams();
    const t = p.get('type');
    if (t === '__in' || t === '__out') {
        p.delete('type');
        p.set('direction', t === '__in' ? 'in' : 'out');
    }
    Object.entries(extra).forEach(([k, v]) => p.set(k, v));
    return p.toString();
}

async function loadLedger() {
    const { res, data } = await window.mce.fetchJson(`/api/admin/government/ledger/search?${buildQuery({ page })}`);
    if (!res.ok) {
        el('ledgerSummary').textContent = data.error || '台帳の取得に失敗しました';
        return;
    }
    fillTypes(data.types);
    el('csvLink').href = `/api/admin/government/ledger/export.csv?${buildQuery()}`;
    lastTotalPages = Math.max(1, Math.ceil(data.total / data.page_size));
    el('ledgerSummary').textContent =
        `${data.total.toLocaleString()} 件 ・ 収入 +${fmtMoney(data.income)} / 支出 -${fmtMoney(data.outflow)} ${unit}`;
    el('pageInfo').textContent = `${page} / ${lastTotalPages}`;
    el('prevPage').disabled = page <= 1;
    el('nextPage').disabled = page >= lastTotalPages;
    el('ledgerList').innerHTML = data.rows.length === 0
        ? '<div class="py-4 text-gray-400 text-center">該当する記録はありません</div>'
        : data.rows.map((r) => {
            const color = r.direction === 'in' ? 'text-emerald-600' : r.direction === 'out' ? 'text-rose-600' : 'text-gray-700';
            const sign = r.direction === 'in' ? '+' : r.direction === 'out' ? '-' : '';
            return `<div class="py-2 flex justify-between gap-3">
                <div class="min-w-0">
                    <span class="font-bold text-gray-700">${esc(r.label)}</span>
                    <span class="text-gray-400 break-words">${esc(r.description || '')}</span>
                    <div class="text-[10px] text-gray-400">${fmtDate(r.timestamp)}</div>
                </div>
                <div class="font-black whitespace-nowrap ${color}">${sign}${fmtMoney(r.amount)} ${esc(unit)}</div>
            </div>`;
        }).join('');
}

// ---- 入金・出金・給付 ----
function setOp(next) {
    op = next;
    document.querySelectorAll('.opTab').forEach((b) => {
        const active = b.dataset.op === op;
        b.className = `opTab flex-1 py-2 rounded-lg ${active ? 'bg-white text-brand-700 shadow-sm' : 'text-gray-500'}`;
    });
    el('opHelp').textContent = OP_META[op].help;
    el('toRow').classList.toggle('hidden', op !== 'distribute');
    el('opMsg').textContent = '';
}

function showMsg(text, ok) {
    const m = el('opMsg');
    m.textContent = text;
    m.className = `text-xs min-h-[1rem] ${ok ? 'text-emerald-600' : 'text-red-600'}`;
}

function askConfirm() {
    const amountText = el('opAmount').value.replace(/[,\s]/g, '');
    const reason = el('opReason').value.trim();
    const to = el('opTo').value.trim();
    if (!/^\d+$/.test(amountText) || Number(amountText) <= 0) return showMsg('金額は1以上の整数で入力してください', false);
    if (!reason) return showMsg('理由を入力してください', false);
    if (op === 'distribute' && !to) return showMsg('給付先を入力してください', false);
    pendingBody = { action: op, amount: amountText, reason, ...(op === 'distribute' ? { to_player: to } : {}) };
    const amt = `${window.mce.formatYen(Number(amountText))} ${unit}`;
    const lines = {
        add: `政府口座に ${amt} を追加します。`,
        withdraw: `政府口座から ${amt} を引き出します。`,
        distribute: `${to} さんに ${amt} を給付します（政府口座から支払い）。`,
    };
    el('confirmBody').textContent = `${lines[op]}\n理由: ${reason}`;
    el('confirmModal').classList.remove('hidden');
    el('confirmCancel').focus();
}

async function runOp() {
    if (!pendingBody) return;
    const body = pendingBody;
    el('confirmOk').disabled = true;
    try {
        const { res, data } = await window.mce.fetchJson('/api/admin/government/funds', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        el('confirmModal').classList.add('hidden');
        if (!res.ok) return showMsg(data.error || (res.status === 429 ? '操作が多すぎます。しばらく待ってください' : '実行に失敗しました'), false);
        showMsg(data.message, true);
        ['opAmount', 'opReason', 'opTo'].forEach((id) => { el(id).value = ''; });
        page = 1;
        await Promise.all([loadOverview(), loadStats(), loadLedger()]);
    } finally {
        pendingBody = null;
        el('confirmOk').disabled = false;
    }
}

// ---- 一括給付 ----
let bulkMode = 'list';
let bulkPreview = null;

// 1行1人「名前またはUUID,金額,理由(省略可)」。カンマ/タブ区切り、引用符つきのセルも可。
// 空行・# で始まる行・先頭の見出し行(2列目に「金額」/amount)は無視する。
function splitBulkLine(line) {
    const out = []; let cur = ''; let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cur += ch;
        } else if (ch === '"' && cur === '') quoted = true;
        else if (ch === ',' || ch === '\t') { out.push(cur.trim()); cur = ''; }
        else cur += ch;
    }
    out.push(cur.trim());
    return out;
}
function parseBulkText(text) {
    const rows = [];
    text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const cols = splitBulkLine(line);
        if (rows.length === 0 && i < 3 && cols[1] !== undefined && !/^[\d,\s]+$/.test(cols[1]) && /金額|amount/i.test(cols[1])) return;
        const row = { to: cols[0] || '' };
        const amount = (cols[1] || '').replace(/[,\s]/g, '');
        if (amount) row.amount = amount;
        const reason = cols.slice(2).join(',').trim();
        if (reason) row.reason = reason;
        rows.push(row);
    });
    return rows;
}
function bulkBody() {
    return {
        mode: bulkMode,
        reason: el('bulkReason').value.trim(),
        amount: el('bulkAmount').value.replace(/[,\s]/g, ''),
        ...(bulkMode === 'list' ? { rows: parseBulkText(el('bulkText').value) } : {}),
    };
}
function bulkMsg(text, ok) {
    el('bulkMsg').textContent = text;
    el('bulkMsg').className = `text-xs min-h-[1rem] ${ok ? 'text-emerald-600' : 'text-red-600'}`;
}
function bulkInvalidate() { bulkPreview = null; el('bulkPreview').classList.add('hidden'); }
function setBulkMode(mode) {
    bulkMode = mode;
    document.querySelectorAll('.bulkTab').forEach((b) => {
        b.className = `bulkTab flex-1 py-2 rounded-lg ${b.dataset.mode === mode ? 'bg-white text-brand-700 shadow-sm' : 'text-gray-500'}`;
    });
    el('bulkListRow').classList.toggle('hidden', mode !== 'list');
    el('bulkAllHelp').classList.toggle('hidden', mode !== 'all');
    el('bulkAmountLabel').innerHTML = mode === 'all' ? '1人あたりの金額（<span class="unit"></span>）' : '共通の金額（<span class="unit"></span>・任意）';
    document.querySelectorAll('.unit').forEach((e) => { e.textContent = unit; });
    bulkInvalidate();
    bulkMsg('', true);
}
async function runBulkPreview() {
    const { res, data } = await window.mce.fetchJson('/api/admin/government/bulk/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bulkBody()) });
    if (!res.ok) { bulkInvalidate(); return bulkMsg(data.error || '下見に失敗しました', false); }
    bulkPreview = data;
    bulkMsg('', true);
    el('bulkSummary').innerHTML = [['対象', `${data.count} 人`], ['合計', `${window.mce.formatYen(num(data.total))} ${unit}`], ['政府の残高', `${window.mce.formatYen(num(data.balance))} ${unit}`], ['実行後の残高', `${window.mce.formatYen(num(data.after))} ${unit}`]]
        .map(([k, v]) => `<div class="bg-gray-50 rounded-xl px-3 py-2"><dt class="text-gray-400">${k}</dt><dd class="font-black">${esc(v)}</dd></div>`).join('');
    const warns = [];
    if (data.shortfall) warns.push('合計が政府の残高を超えているので、実行できません。');
    if (data.error_count > 0) warns.push(`問題のある行が ${data.error_count} 件あります。直してからもう一度下見してください（1行でも問題があると、実行されません）。`);
    el('bulkWarn').textContent = warns.join(' ');
    el('bulkWarn').classList.toggle('hidden', warns.length === 0);
    el('bulkItems').innerHTML = data.items.map((i) => `<li class="flex justify-between gap-3 py-1.5">
        <span class="min-w-0"><span class="text-gray-400 mr-2">${i.index}</span><b class="break-all">${esc(i.name || i.input || '(空)')}</b>
        ${i.error ? `<span class="block text-red-600">${esc(i.error)}</span>` : `<span class="block text-gray-400 break-words">${esc(i.reason)}</span>`}</span>
        <b class="whitespace-nowrap ${i.error ? 'text-red-600' : ''}">${i.amount ? `${window.mce.formatYen(num(i.amount))} ${esc(unit)}` : '-'}</b></li>`).join('');
    el('bulkTrunc').classList.toggle('hidden', !data.truncated);
    el('bulkExecBtn').disabled = !data.ok;
    el('bulkExecBtn').classList.toggle('opacity-50', !data.ok);
    el('bulkPreview').classList.remove('hidden');
}
async function runBulkExecute() {
    if (!bulkPreview || !bulkPreview.ok) return;
    const total = `${window.mce.formatYen(num(bulkPreview.total))} ${unit}`;
    const line = bulkMode === 'all'
        ? `プレイヤー全員（${bulkPreview.count}人）に、1人あたり ${window.mce.formatYen(num(el('bulkAmount').value.replace(/[,\s]/g, '')))} ${unit}（合計 ${total}）を給付します。`
        : `${bulkPreview.count}人に、合計 ${total} を給付します。`;
    if (!confirm(`${line}\n理由: ${el('bulkReason').value.trim()}\n実行後の政府の残高: ${window.mce.formatYen(num(bulkPreview.after))} ${unit}\n\n全員分が一度に反映され、取り消せません。1人でも問題があれば、何も実行されません。`)) return;
    el('bulkExecBtn').disabled = true;
    const { res, data } = await window.mce.fetchJson('/api/admin/government/bulk/execute', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bulkBody(), expected_total: bulkPreview.total, expected_count: bulkPreview.count }),
    });
    bulkInvalidate();
    if (!res.ok) return bulkMsg(data.error || '実行に失敗しました', false);
    bulkMsg(`${data.message}（一括ID #${data.batch_id}）`, true);
    ['bulkText', 'bulkAmount', 'bulkReason'].forEach((id) => { el(id).value = ''; });
    page = 1;
    await Promise.all([loadOverview(), loadStats(), loadLedger()]);
}
document.querySelectorAll('.bulkTab').forEach((b) => b.addEventListener('click', () => setBulkMode(b.dataset.mode)));
['bulkText', 'bulkAmount', 'bulkReason'].forEach((id) => el(id).addEventListener('input', () => { bulkInvalidate(); bulkMsg('', true); }));
el('bulkFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { el('bulkText').value = await f.text(); bulkInvalidate(); } });
el('bulkPreviewBtn').addEventListener('click', runBulkPreview);
el('bulkExecBtn').addEventListener('click', runBulkExecute);

// ---- 初期化 ----
el('backBtn').addEventListener('click', () => { window.location.href = '/admin'; });
el('logoutBtn').addEventListener('click', async () => {
    const { data } = await window.mce.fetchJson('/api/auth/logout', { method: 'POST' });
    if (data.success) window.location.href = '/login';
});
document.querySelectorAll('.rangeTab').forEach((b) => b.addEventListener('click', () => { days = Number(b.dataset.days); loadStats(); }));
document.querySelectorAll('.opTab').forEach((b) => b.addEventListener('click', () => setOp(b.dataset.op)));
el('opSubmit').addEventListener('click', askConfirm);
el('confirmCancel').addEventListener('click', () => { el('confirmModal').classList.add('hidden'); pendingBody = null; });
el('confirmModal').addEventListener('click', (e) => { if (e.target.id === 'confirmModal') { e.target.classList.add('hidden'); pendingBody = null; } });
el('confirmOk').addEventListener('click', runOp);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { el('confirmModal').classList.add('hidden'); pendingBody = null; } });
el('ledgerFilter').addEventListener('submit', (e) => { e.preventDefault(); page = 1; loadLedger(); });
el('fReset').addEventListener('click', () => { el('ledgerFilter').reset(); page = 1; loadLedger(); });
el('prevPage').addEventListener('click', () => { if (page > 1) { page--; loadLedger(); } });
el('nextPage').addEventListener('click', () => { if (page < lastTotalPages) { page++; loadLedger(); } });

async function init() {
    const user = await window.mce.requireAuth();
    if (!user) return;
    const allowed = await loadOverview();
    if (!allowed) {
        el('forbidden').classList.remove('hidden');
        return;
    }
    el('adminContent').classList.remove('hidden');
    const { data: cfg } = await window.mce.fetchJson('/api/site-config');
    setUnit(cfg.currencyName || '円');
    setOp('add');
    setBulkMode('list');
    await Promise.all([loadStats(), loadLedger()]);
}

window.mce.onReloadNeeded(init);
