// ショップの閲覧(従来版)。URL で表示を切り替える: /shops = 自分のショップ / /admin/shops = 全体(管理者・政府)
const esc = (s) => window.mce.escapeHtml(s);
const el = (id) => document.getElementById(id);
const num = (v) => Number(v || 0);
const yen = (v) => window.mce.formatYen(num(v));
const fmtDate = (ts) => new Date(ts).toLocaleString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const ALL = window.location.pathname.replace(/\/+$/, '') === '/admin/shops';
let unit = '円';
let days = 30;
let page = 1;
let lastPages = 1;
let applied = { q: '', server_id: '', stock: '', sort: 'revenue' };

function stat(label, value, sub, tone) {
    const color = tone === 'good' ? 'text-emerald-600' : tone === 'bad' ? 'text-rose-600' : 'text-gray-800';
    return `<div class="bg-white rounded-2xl shadow-sm px-3 py-2.5"><p class="text-[11px] text-gray-400">${esc(label)}</p><p class="text-lg font-black ${color}">${esc(value)}</p>${sub ? `<p class="text-[10px] text-gray-400">${esc(sub)}</p>` : ''}</div>`;
}

function renderChart(series) {
    const W = 600, H = 170, padL = 6, padR = 6, padT = 14, padB = 22;
    const max = Math.max(1, ...series.map((d) => Math.max(num(d.revenue), num(d.net))));
    const innerW = W - padL - padR, innerH = H - padT - padB, slot = innerW / Math.max(1, series.length);
    const bw = Math.max(1.5, Math.min(14, slot / 2 - 1));
    const y = (v) => padT + innerH - (num(v) / max) * innerH;
    const xc = (i) => padL + i * slot + slot / 2;
    const bars = series.map((d, i) => `<g><title>${esc(`${d.date}  売上 ${yen(d.revenue)} / 手取り ${yen(d.net)} ${unit}`)}</title>
        <rect x="${(xc(i) - bw - 0.5).toFixed(1)}" y="${y(d.revenue).toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + innerH - y(d.revenue)).toFixed(1)}" rx="1.5" fill="#a78bfa"/>
        <rect x="${(xc(i) + 0.5).toFixed(1)}" y="${y(d.net).toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + innerH - y(d.net)).toFixed(1)}" rx="1.5" fill="#10b981"/></g>`).join('');
    const lab = (i) => (series[i] ? series[i].date.slice(5) : '');
    const mid = Math.floor(series.length / 2);
    el('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="売上の日別グラフ">
        <line x1="${padL}" x2="${W - padR}" y1="${padT + innerH}" y2="${padT + innerH}" stroke="#e5e7eb"/>
        <text x="${padL}" y="${padT - 3}" font-size="10" fill="#9ca3af">${esc(yen(max))} ${esc(unit)}</text>${bars}
        <text x="${xc(0).toFixed(1)}" y="${H - 6}" font-size="10" fill="#9ca3af">${lab(0)}</text>
        <text x="${xc(mid).toFixed(1)}" y="${H - 6}" font-size="10" fill="#9ca3af" text-anchor="middle">${lab(mid)}</text>
        <text x="${xc(series.length - 1).toFixed(1)}" y="${H - 6}" font-size="10" fill="#9ca3af" text-anchor="end">${lab(series.length - 1)}</text></svg>`;
}

function rankBars(rows) {
    if (rows.length === 0) return '<p class="text-xs text-gray-400">この期間の販売はありません</p>';
    const max = Math.max(1, ...rows.map((r) => num(r.revenue)));
    return rows.map((r, i) => `<div><div class="flex justify-between gap-2 text-xs"><b class="truncate">${i + 1}. ${esc(r.name)}</b><span class="text-gray-500 shrink-0">${yen(r.revenue)} ${esc(unit)}${r.sub ? ` ・ ${esc(r.sub)}` : ''}</span></div>
        <div class="h-1.5 bg-gray-100 rounded-full mt-1"><div class="h-1.5 rounded-full bg-violet-400" style="width:${Math.max(2, (num(r.revenue) / max) * 100).toFixed(1)}%"></div></div></div>`).join('');
}

function shopCard(sh, withOwner) {
    const stock = sh.stock <= 0 ? '<span class="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold">在庫なし</span>'
        : sh.stock < 10 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-bold">在庫 ${esc(sh.stock)}</span>`
            : `<span class="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-bold">在庫 ${esc(sh.stock)}</span>`;
    return `<li class="bg-gray-50 rounded-xl p-3">
        <div class="flex justify-between gap-2"><div class="min-w-0"><p class="text-sm font-black truncate">${esc(sh.item_material)}</p>
            <p class="text-[11px] text-gray-400">${esc(sh.server_id)}${withOwner ? ` ・ ${esc(sh.owner_name)}` : ''}</p></div>
            <p class="text-sm font-black text-brand-700 text-right shrink-0">${yen(sh.price)} ${esc(unit)}<span class="block text-[10px] font-normal text-gray-400">1個あたり</span></p></div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px]">${stock}<span class="text-gray-500">${days}日で ${esc(sh.sales)} 回 ・ ${yen(sh.qty)} 個 ・ 売上 ${yen(sh.revenue)} ${esc(unit)}</span></div>
        ${sh.last_sale ? `<p class="mt-1 text-[10px] text-gray-400">最終販売 ${fmtDate(sh.last_sale)}</p>` : ''}</li>`;
}

function query(extra = {}) {
    const p = new URLSearchParams({ days: String(days) });
    Object.entries(applied).forEach(([k, v]) => v.trim() && p.set(k, v.trim()));
    Object.entries(extra).forEach(([k, v]) => p.set(k, v));
    return p.toString();
}

async function loadMine() {
    const { res, data } = await window.mce.fetchJson(`/api/shops/mine?days=${days}`);
    el('loading').classList.add('hidden');
    if (!res.ok) return alert(data.error || 'ショップ情報の取得に失敗しました');
    if (data.shop_count === 0) return el('empty').classList.remove('hidden');
    el('empty').classList.add('hidden');
    const s = data.summary;
    el('stats').innerHTML = [
        stat('ショップ数', `${data.shop_count} 店`, data.out_of_stock ? `在庫なし ${data.out_of_stock} 店` : '在庫切れなし', data.out_of_stock ? 'bad' : ''),
        stat(`売上（${days}日）`, `${yen(s.revenue)} ${unit}`, `${s.sales} 回 ・ ${yen(s.qty)} 個`), stat('手取り', `${yen(s.net)} ${unit}`, '', 'good'),
        stat('納めた税', `${yen(s.tax)} ${unit}`), stat('在庫の総額', `${yen(data.stock_value)} ${unit}`, '価格 × 在庫'),
    ].join('');
    el('stats').className = 'grid grid-cols-2 md:grid-cols-5 gap-3';
    renderChart(data.daily);
    el('topItems').innerHTML = rankBars(data.top_items.map((i) => ({ name: i.item, revenue: i.revenue, sub: `${yen(i.qty)} 個` })));
    const multi = (data.accounts || []).length > 1;
    el('sideList').innerHTML = data.recent.length === 0 ? '<p class="text-xs text-gray-400">まだ販売がありません</p>'
        : `<ul class="divide-y text-xs">${data.recent.map((r) => `<li class="flex justify-between gap-3 py-2"><span class="min-w-0"><b>${esc(r.item_id)}</b> <span class="text-gray-400">× ${esc(r.amount)}</span>
            <span class="block text-[10px] text-gray-400">${fmtDate(r.timestamp)} ・ ${esc(r.server_id)} ・ 購入: ${esc(r.buyer_name || '不明')}${multi ? ` ・ 店主: ${esc(r.owner_name)}` : ''}</span></span>
            <span class="text-right shrink-0"><b>${yen(r.price_total)} ${esc(unit)}</b><span class="block text-[10px] text-emerald-600">手取り ${yen(r.net_profit)}</span></span></li>`).join('')}</ul>`;
    el('shopList').innerHTML = [...data.shops].sort((a, b) => num(b.revenue) - num(a.revenue)).map((sh) => shopCard(sh, multi)).join('');
    ['panels', 'stats', 'shopSection'].forEach((id) => el(id).classList.remove('hidden'));
    el('listSummary').textContent = '';
}

async function loadAll() {
    const [st, ls] = await Promise.all([
        window.mce.fetchJson(`/api/admin/shops/stats?days=${days}`),
        window.mce.fetchJson(`/api/admin/shops?${query({ page: String(page) })}`),
    ]);
    el('loading').classList.add('hidden');
    if (st.res.status === 403) { el('content').classList.add('hidden'); return el('forbidden').classList.remove('hidden'); }
    if (!st.res.ok || !ls.res.ok) return alert('ショップ情報の取得に失敗しました');
    const d = st.data, s = d.summary, l = ls.data;
    el('stats').innerHTML = [
        stat('ショップ数', `${d.shops} 店`, `オーナー ${d.owners} 人`), stat('在庫なし', `${d.out_of_stock} 店`, '', d.out_of_stock ? 'bad' : ''),
        stat('在庫の総額', `${yen(d.stock_value)} ${unit}`), stat(`売上（${days}日）`, `${yen(s.revenue)} ${unit}`, `${s.sales} 回 ・ ${yen(s.qty)} 個`),
        stat('税収（ショップ）', `${yen(s.tax)} ${unit}`, '政府に入った分'), stat('オーナーの手取り', `${yen(s.net)} ${unit}`, '', 'good'),
    ].join('');
    el('stats').className = 'grid grid-cols-2 md:grid-cols-6 gap-3';
    renderChart(d.daily);
    el('topItems').innerHTML = rankBars(d.top_items.map((i) => ({ name: i.item, revenue: i.revenue, sub: `${yen(i.qty)} 個` })));
    el('serversBox').classList.remove('hidden');
    el('serverList').innerHTML = d.servers.map((sv) => `<li class="flex justify-between gap-2 py-1.5"><span><b>${esc(sv.server)}</b> <span class="text-gray-400">${esc(sv.shops)} 店${sv.out_of_stock ? `（在庫なし ${esc(sv.out_of_stock)}）` : ''}</span></span><span class="text-gray-600">${esc(sv.sales)} 回 ・ ${yen(sv.revenue)} ${esc(unit)}</span></li>`).join('');
    el('sideTitle').textContent = '売上の多いオーナー';
    el('sideList').innerHTML = d.top_owners.length === 0 ? '<p class="text-xs text-gray-400">この期間の販売はありません</p>' : `<div class="space-y-2">${rankBars(d.top_owners.map((o) => ({ name: o.name, revenue: o.revenue, sub: `${o.sales} 回` })))}</div>`;
    // 一覧
    const sel = el('fServer');
    if (sel.options.length === 1) l.servers.forEach((sv) => sel.add(new Option(sv, sv)));
    el('csvLink').href = `/api/admin/shops/export.csv?${query()}`;
    el('csvLink').classList.remove('hidden');
    el('filter').classList.remove('hidden');
    el('listSummary').textContent = `${Number(l.total).toLocaleString()} 店 ・ オーナー ${l.owners} 人 ・ 在庫なし ${l.out_of_stock} 店 ・ 在庫の総額 ${yen(l.stock_value)} ${unit}`;
    el('shopList').innerHTML = l.shops.length === 0 ? '<li class="text-gray-400 py-4 col-span-2 text-center">該当するショップはありません</li>' : l.shops.map((sh) => shopCard(sh, true)).join('');
    lastPages = Math.max(1, Math.ceil(l.total / l.page_size));
    el('pageInfo').textContent = `${page} / ${lastPages}`;
    el('prevPage').disabled = page <= 1;
    el('nextPage').disabled = page >= lastPages;
    ['panels', 'stats', 'shopSection', 'pager'].forEach((id) => el(id).classList.remove('hidden'));
}

const load = () => (ALL ? loadAll() : loadMine());

document.querySelectorAll('.dayTab').forEach((b) => b.addEventListener('click', () => {
    days = Number(b.dataset.days);
    page = 1;
    document.querySelectorAll('.dayTab').forEach((x) => { x.className = `dayTab px-3 py-1 rounded-full ${Number(x.dataset.days) === days ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-500'}`; });
    load();
}));
el('filter').addEventListener('submit', (e) => {
    e.preventDefault();
    applied = { q: el('fQ').value, server_id: el('fServer').value, stock: el('fStock').value, sort: el('fSort').value };
    page = 1;
    load();
});
el('fReset').addEventListener('click', () => { el('filter').reset(); applied = { q: '', server_id: '', stock: '', sort: 'revenue' }; page = 1; load(); });
el('prevPage').addEventListener('click', () => { if (page > 1) { page--; load(); } });
el('nextPage').addEventListener('click', () => { if (page < lastPages) { page++; load(); } });

async function init() {
    const user = await window.mce.requireAuth();
    if (!user) return;
    const { data: cfg } = await window.mce.fetchJson('/api/site-config');
    unit = cfg.currencyName || '円';
    if (ALL) { el('pageTitle').textContent = 'ショップ（全体）'; el('backBtn').dataset.back = '/admin'; }
    else if (user.is_admin) el('scopeLink').classList.remove('hidden');
    load();
}
window.mce.onReloadNeeded(init);
