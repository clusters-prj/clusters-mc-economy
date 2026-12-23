function renderLinkStatus(user) {
    const accounts = user.accounts || [];
    const java = accounts.find(acc => (acc.type || '').toLowerCase() === 'java');
    const bedrock = accounts.find(acc => (acc.type || '').toLowerCase() === 'bedrock');

    document.getElementById('javaStatus').innerText = java ? '連携済み' : '未連携';
    document.getElementById('javaStatus').className = java
        ? 'inline-block text-xs font-bold px-2 py-1 rounded-full bg-green-100 text-green-700'
        : 'inline-block text-xs font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-700';

    document.getElementById('bedrockStatus').innerText = bedrock ? '連携済み' : '未連携';
    document.getElementById('bedrockStatus').className = bedrock
        ? 'inline-block text-xs font-bold px-2 py-1 rounded-full bg-green-100 text-green-700'
        : 'inline-block text-xs font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-700';

    document.getElementById('javaDetail').innerHTML = java
        ? `<p class="text-sm text-gray-700 font-bold">${window.mce.escapeHtml(java.player_name)}</p><p class="text-xs text-gray-500 font-mono mt-1">UUID: ${window.mce.escapeHtml(java.uuid)}</p><p class="text-xs text-gray-500 mt-1">残高: ¥${window.mce.formatYen(java.balance)}</p>`
        : '<p class="text-sm text-gray-500">Java版は未連携です。</p>';

    document.getElementById('bedrockDetail').innerHTML = bedrock
        ? `<p class="text-sm text-gray-700 font-bold">${window.mce.escapeHtml(bedrock.player_name)}</p><p class="text-xs text-gray-500 font-mono mt-1">UUID: ${window.mce.escapeHtml(bedrock.uuid)}</p><p class="text-xs text-gray-500 mt-1">残高: ¥${window.mce.formatYen(bedrock.balance)}</p>`
        : '<p class="text-sm text-gray-500">統合版は未連携です。</p>';

    const listEl = document.getElementById('linkedAccountList');
    listEl.innerHTML = '';
    if (accounts.length === 0) {
        listEl.innerHTML = '<p class="text-sm text-gray-500">連携済みアカウントはありません。メインページで連携コードを入力してください。</p>';
        return;
    }

    for (const acc of accounts) {
        const row = document.createElement('div');
        row.className = 'flex justify-between items-center text-xs bg-gray-50 rounded-xl px-3 py-2';
        row.innerHTML = `
            <div>
                <p class="font-bold text-gray-700">${window.mce.escapeHtml(acc.player_name)} <span class="text-gray-400 font-normal">(${acc.type})</span></p>
                <p class="text-gray-400 font-mono">${window.mce.escapeHtml(acc.uuid)}</p>
            </div>
            <div class="text-right">
                <p class="text-gray-600">¥${window.mce.formatYen(acc.balance)}</p>
                <button class="text-[10px] text-red-500 hover:text-red-700 font-bold unlinkBtn">連携を解除</button>
            </div>
        `;
        row.querySelector('.unlinkBtn').addEventListener('click', async () => {
            if (!confirm(`「${acc.player_name}」の連携を解除しますか？\nゲーム内の残高は変わりません。購入したスキンやツールは、連携し直すまで使えません。`)) return;
            const { res, data } = await window.mce.fetchJson(`/api/auth/link/${acc.uuid}`, { method: 'DELETE' });
            if (!res.ok) return alert(data.error || '連携を解除できませんでした');
            await loadSettings();
        });
        listEl.appendChild(row);
    }
}

async function loadApiKeys(uuid, container) {
    container.innerHTML = '<p class="text-xs text-gray-400">読み込み中...</p>';
    try {
        const { res, data } = await window.mce.fetchJson(`/api/corporate-accounts/${uuid}/api-keys`);
        if (!res.ok) throw new Error(data.error || 'APIキー一覧の取得に失敗しました');

        if (data.length === 0) {
            container.innerHTML = '<p class="text-xs text-gray-400">発行済みのAPIキーはありません。</p>';
            return;
        }

        container.innerHTML = '';
        for (const key of data) {
            const row = document.createElement('div');
            row.className = 'flex justify-between items-center text-xs bg-white rounded-lg px-2 py-1.5 border border-gray-100';
            row.innerHTML = `
                <span class="font-mono text-gray-500">${window.mce.escapeHtml(key.key_name)} ****${window.mce.escapeHtml(key.key_hint)}</span>
                <button class="text-red-500 hover:text-red-700 font-bold revokeKeyBtn">失効</button>
            `;
            row.querySelector('.revokeKeyBtn').addEventListener('click', async () => {
                if (!confirm('このAPIキーを失効しますか？')) return;
                const { res: delRes, data: delData } = await window.mce.fetchJson(`/api/corporate-accounts/${uuid}/api-keys/${key.id}`, { method: 'DELETE' });
                if (!delRes.ok) {
                    alert(delData.error || '失効に失敗しました');
                    return;
                }
                loadApiKeys(uuid, container);
            });
            container.appendChild(row);
        }
    } catch (err) {
        container.innerHTML = `<p class="text-xs text-red-500">${window.mce.escapeHtml(err.message)}</p>`;
    }
}

function renderCorpAccounts(user) {
    const corpAccounts = user.corporate_accounts || [];
    const listEl = document.getElementById('corpAccountList');
    listEl.innerHTML = '';

    if (corpAccounts.length === 0) {
        listEl.innerHTML = '<p class="text-sm text-gray-500">法人口座はまだありません。</p>';
        return;
    }

    for (const acc of corpAccounts) {
        const row = document.createElement('div');
        row.className = 'bg-gray-50 rounded-xl px-3 py-2 space-y-2';
        row.innerHTML = `
            <div class="flex justify-between items-center text-xs">
                <div>
                    <p class="font-bold text-gray-700">${window.mce.escapeHtml(acc.player_name)}</p>
                    <p class="text-gray-400 font-mono">${window.mce.escapeHtml(acc.uuid)}</p>
                    <p class="text-gray-400 mt-0.5">送金時の宛先名: <span class="font-mono text-gray-500">${window.mce.escapeHtml(acc.pay_name)}</span></p>
                </div>
                <div class="flex items-center gap-2">
                    <span class="text-gray-600">¥${window.mce.formatYen(acc.balance)}</span>
                    <button class="text-[10px] text-red-500 hover:text-red-700 font-bold deleteCorpBtn">削除</button>
                </div>
            </div>
            <div class="border-t border-gray-200 pt-2">
                <div class="flex justify-between items-center mb-1">
                    <span class="text-[10px] font-bold text-gray-400">APIキー</span>
                    <button class="text-[10px] mce-navbtn issueKeyBtn">新規発行</button>
                </div>
                <div class="apiKeyList space-y-1"></div>
            </div>
        `;

        const apiKeyListEl = row.querySelector('.apiKeyList');
        row.querySelector('.issueKeyBtn').addEventListener('click', async () => {
            const { res, data } = await window.mce.fetchJson(`/api/corporate-accounts/${acc.uuid}/api-keys`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key_name: 'Web発行' })
            });
            if (!res.ok) {
                alert(data.error || 'APIキーの発行に失敗しました');
                return;
            }
            prompt('新しいAPIキーです。この画面を閉じると二度と表示されません。コピーして安全に保管してください。', data.api_key);
            loadApiKeys(acc.uuid, apiKeyListEl);
        });

        row.querySelector('.deleteCorpBtn').addEventListener('click', async () => {
            if (!confirm(`法人口座「${acc.player_name}」を削除しますか？残高が残っている場合は削除できません。`)) return;
            const { res, data } = await window.mce.fetchJson(`/api/corporate-accounts/${acc.uuid}`, { method: 'DELETE' });
            if (!res.ok) {
                alert(data.error || '削除に失敗しました');
                return;
            }
            await loadSettings();
        });

        listEl.appendChild(row);
        loadApiKeys(acc.uuid, apiKeyListEl);
    }
}

async function loadSettings() {
    try {
        const user = await window.mce.requireAuth();
        if (!user) return;
        renderLinkStatus(user);
        renderCorpAccounts(user);
    } catch (err) {
        console.error('設定情報取得エラー:', err);
        alert('連携状態の取得に失敗しました: ' + err.message);
    }
}

document.getElementById('toMainBtn').addEventListener('click', () => {
    window.location.href = '/main';
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
    const { data } = await window.mce.fetchJson('/api/auth/logout', { method: 'POST' });
    if (data.success) window.location.href = '/login';
});

document.getElementById('reloadStatusBtn').addEventListener('click', loadSettings);

document.getElementById('submitLink').addEventListener('click', async () => {
    const code = document.getElementById('linkCode').value;
    const { data } = await window.mce.fetchJson('/api/auth/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
    });

    if (data.success) {
        alert(data.message);
        document.getElementById('linkCode').value = '';
        await loadSettings();
    } else {
        alert('連携失敗: ' + data.error);
    }
});

document.getElementById('createCorpAccountBtn').addEventListener('click', async () => {
    const nameEl = document.getElementById('corpAccountName');
    const name = nameEl.value.trim();
    if (!name) {
        alert('口座名を入力してください');
        return;
    }

    const { data } = await window.mce.fetchJson('/api/corporate-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
    });

    if (data.success) {
        alert(`法人口座「${name}」を作成しました\n送金時の宛先名: ${data.account.pay_name}`);
        nameEl.value = '';
        await loadSettings();
    } else {
        alert('作成失敗: ' + data.error);
    }
});

window.mce.onReloadNeeded(loadSettings);

// 退会。パスワードか、外部ログインでの本人確認(?reauth=ok で戻ってくる)が要る
(async () => {
    const reauth = new URLSearchParams(location.search).get('reauth');
    const verified = reauth === 'ok';
    if (reauth !== null) {
        const box = document.getElementById('deleteAccount');
        const result = document.getElementById('reauthResult');
        box.open = true;
        result.hidden = false;
        result.classList.add(verified ? 'text-green-700' : 'text-red-500');
        result.textContent = verified ? '本人確認ができました。10分以内に手続きを終えてください。'
            : reauth === 'mismatch' ? 'ログイン中のアカウントとは別のアカウントでした。' : '本人確認ができませんでした。もう一度お試しください。';
        document.getElementById('deletePasswordBox').hidden = verified;
        history.replaceState({}, '', '/settings');
        box.scrollIntoView();
    }
    document.getElementById('deleteAccountBtn').addEventListener('click', async () => {
        const password = document.getElementById('deletePassword').value;
        if (!verified && !password) return alert('パスワードを入力してください');
        if (!confirm('本当に退会しますか？この操作は取り消せません。')) return;
        const { res, data } = await window.mce.fetchJson('/api/auth/delete-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(verified ? {} : { password })
        });
        if (!res.ok) return alert(data.error || '退会できませんでした');
        alert('退会しました。ご利用ありがとうございました。');
        window.location.href = '/login';
    });
    const [{ data: me }, { data: cfg }] = await Promise.all([window.mce.fetchJson('/api/user/me'), window.mce.fetchJson('/api/auth/providers')]);
    for (const p of (cfg.providers || []).filter((x) => (me.login_providers || []).includes(x.id))) {
        const a = document.createElement('a');
        a.href = `/api/auth/oauth/${p.id}/start?reauth=1`;
        a.className = 'block text-xs font-bold text-brand-700 underline';
        a.textContent = `パスワードの代わりに、${p.label} で本人確認する`;
        document.getElementById('reauthLinks').appendChild(a);
    }
})();
// テスト連携(開発用・管理者のみ。サーバー側で ENABLE_TEST_LINK=true のときだけ有効)
(async () => {
    const box = document.querySelector('[data-test-link]');
    if (!box) return;
    const { data: me } = await window.mce.fetchJson('/api/user/me');
    if (!me || !me.test_link) return;
    box.hidden = false;
    box.querySelectorAll('[data-test-link-type]').forEach((btn) => btn.addEventListener('click', async () => {
        const { data } = await window.mce.fetchJson('/api/admin/test-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: btn.dataset.testLinkType })
        });
        if (!data.success) return alert('発行失敗: ' + data.error);
        document.getElementById('linkCode').value = data.code;
        alert(`テスト用プレイヤー「${data.player_name}」(${data.type})を作りました。コード ${data.code} を入力欄に入れました。「連携する」を押してください(${data.expires_in_minutes}分間有効)。`);
    }));
})();
