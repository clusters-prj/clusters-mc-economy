function formatDate(ts) {
    return new Date(ts).toLocaleString('ja-JP', {
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}

async function loadSummary(unit) {
    const { res, data } = await window.mce.fetchJson('/api/admin/economy/summary');
    if (!res.ok) return;
    const fmt = (v) => `${window.mce.formatYen(v)} ${unit}`;
    document.getElementById('sumSupply').textContent = fmt(data.market_money_supply);
    document.getElementById('sumGov').textContent = fmt(data.government_reserve);
    document.getElementById('sumTax').textContent = fmt(data.total_tax_collected);
}

async function loadLedger(unit) {
    const { res, data } = await window.mce.fetchJson('/api/admin/government/ledger');
    const list = document.getElementById('ledgerList');
    if (!res.ok || !Array.isArray(data) || data.length === 0) {
        list.innerHTML = '<div class="py-3 text-gray-400">台帳はまだありません</div>';
        return;
    }
    list.innerHTML = data.slice(0, 20).map((r) => `
        <div class="py-2 flex justify-between gap-2">
            <div class="min-w-0">
                <span class="font-bold text-gray-700">${window.mce.escapeHtml(r.type)}</span>
                <span class="text-gray-400">${window.mce.escapeHtml(r.description || '')}</span>
                <div class="text-[10px] text-gray-400">${formatDate(r.timestamp)}</div>
            </div>
            <div class="font-bold whitespace-nowrap">${window.mce.formatYen(r.amount)} ${window.mce.escapeHtml(unit)}</div>
        </div>`).join('');
}

document.getElementById('backBtn').addEventListener('click', () => { window.location.href = '/main'; });
document.getElementById('logoutBtn').addEventListener('click', async () => {
    const { data } = await window.mce.fetchJson('/api/auth/logout', { method: 'POST' });
    if (data.success) window.location.href = '/login';
});

async function init() {
    const user = await window.mce.requireAuth();
    if (!user) return;
    const { res } = await window.mce.fetchJson('/api/admin/economy/summary');
    if (res.status === 403) {
        document.getElementById('forbidden').classList.remove('hidden');
        return;
    }
    document.getElementById('adminContent').classList.remove('hidden');
    const { data: cfg } = await window.mce.fetchJson('/api/site-config');
    const unit = cfg.currencyName || '円';
    loadSummary(unit);
    loadLedger(unit);
}

window.mce.onReloadNeeded(init);
