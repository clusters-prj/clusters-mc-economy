let loaded = {}; // key -> 読み込み時点の値

function fieldHtml(item) {
    const id = `f_${item.key.replace(/\./g, '_')}`;
    const esc = window.mce.escapeHtml;
    const base = 'w-full border rounded-xl px-3 py-2 text-sm';
    let input;
    if (item.type === 'bool') {
        input = `<select id="${id}" data-key="${esc(item.key)}" class="${base}">
            <option value="true"${item.value === 'true' ? ' selected' : ''}>オン</option>
            <option value="false"${item.value === 'false' ? ' selected' : ''}>オフ</option>
        </select>`;
    } else if (item.type === 'enum') {
        input = `<select id="${id}" data-key="${esc(item.key)}" class="${base}">${item.options.map((o) =>
            `<option value="${esc(o)}"${o === item.value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else if (item.type === 'int' || item.type === 'number') {
        const step = item.type === 'int' ? '1' : '0.01';
        const min = item.min !== null ? ` min="${item.min}"` : '';
        const max = item.max !== null ? ` max="${item.max}"` : '';
        input = `<input id="${id}" data-key="${esc(item.key)}" type="number" step="${step}"${min}${max} value="${esc(item.value)}" class="${base}">`;
    } else {
        input = `<input id="${id}" data-key="${esc(item.key)}" type="text" value="${esc(item.value)}" class="${base}">`;
    }
    const meta = [];
    if (item.description) meta.push(esc(item.description));
    if (item.apply === 'restart') meta.push('<span class="text-amber-600">反映にはサーバー再起動が必要</span>');
    if (item.updated_by) meta.push(`最終更新: ${esc(item.updated_by)}`);
    return `
        <div class="space-y-1">
            <label for="${id}" class="text-xs font-bold text-gray-600">${esc(item.label)}
                <span class="font-normal text-gray-300 ml-1">${esc(item.key)}</span></label>
            ${input}
            ${meta.length ? `<div class="text-[11px] text-gray-400">${meta.join(' / ')}</div>` : ''}
        </div>`;
}

function render(groups) {
    loaded = {};
    const form = document.getElementById('settingsForm');
    form.innerHTML = groups.map((g) => {
        g.items.forEach((it) => { loaded[it.key] = it.value; });
        // メッセージ(項目が多い)は折りたたむ
        const open = g.id === 'messages' ? '' : ' open';
        return `<details${open} class="bg-white rounded-2xl shadow-sm p-4">
            <summary class="text-sm font-bold text-gray-700 cursor-pointer">${window.mce.escapeHtml(g.label)}</summary>
            <div class="mt-3 space-y-4">${g.items.map(fieldHtml).join('')}</div>
        </details>`;
    }).join('');
}

async function load() {
    const { res, data } = await window.mce.fetchJson('/api/admin/settings');
    if (res.status === 403) {
        document.getElementById('forbidden').classList.remove('hidden');
        return false;
    }
    if (!res.ok) throw new Error(data.error || '設定の取得に失敗しました');
    document.getElementById('adminContent').classList.remove('hidden');
    render(data.groups);
    return true;
}

function setMsg(text, ok) {
    const el = document.getElementById('saveMsg');
    el.textContent = text;
    el.className = `text-xs text-center mt-2 min-h-[1rem] ${ok ? 'text-green-600' : 'text-red-600'}`;
}

document.getElementById('saveBtn').addEventListener('click', async () => {
    const values = {};
    document.querySelectorAll('#settingsForm [data-key]').forEach((el) => {
        if (el.value !== loaded[el.dataset.key]) values[el.dataset.key] = el.value;
    });
    if (Object.keys(values).length === 0) return setMsg('変更はありません', true);
    const btn = document.getElementById('saveBtn');
    btn.disabled = true;
    try {
        const { res, data } = await window.mce.fetchJson('/api/admin/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ values })
        });
        if (!res.ok) return setMsg(data.error || '保存に失敗しました', false);
        await load();
        setMsg(`${data.changed.length} 件を保存しました（Minecraft 側は最大30秒で反映）`, true);
    } catch (err) {
        setMsg(err.message, false);
    } finally {
        btn.disabled = false;
    }
});

document.getElementById('backBtn').addEventListener('click', () => { window.location.href = '/admin'; });
document.getElementById('logoutBtn').addEventListener('click', async () => {
    const { data } = await window.mce.fetchJson('/api/auth/logout', { method: 'POST' });
    if (data.success) window.location.href = '/login';
});

async function init() {
    const user = await window.mce.requireAuth();
    if (!user) return;
    try { await load(); } catch (err) { setMsg(err.message, false); }
}

window.mce.onReloadNeeded(init);
