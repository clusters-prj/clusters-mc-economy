// 管理画面共通のナビゲーション。<main> の先頭に差し込み、現在のページを強調する。
(function () {
    const items = [
        { href: '/admin', label: '管理トップ' },
        { href: '/admin/government', label: '政府' },
        { href: '/admin/shops', label: 'ショップ' },
        { href: '/arena-admin', label: 'アリーナ' },
        { href: '/build-admin', label: '建築量集計' },
        { href: '/tool-admin', label: 'ツール' },
        { href: '/admin/settings', label: '設定' }
    ];
    // 管理画面(/admin 配下・*-admin)でだけ出す。ショップ画面は /shops と /admin/shops で同じページを使うため、ここで判定する
    if (!window.location.pathname.startsWith('/admin') && !window.location.pathname.endsWith('-admin')) return;
    const main = document.querySelector('main');
    if (!main) return;
    const nav = document.createElement('nav');
    nav.className = 'flex flex-nowrap gap-2 text-xs font-bold overflow-x-auto whitespace-nowrap -mx-4 px-4 pb-1';
    nav.setAttribute('aria-label', '管理メニュー');
    const here = window.location.pathname.replace(/\/+$/, '') || '/';
    nav.innerHTML = items.map((it) => {
        const active = it.href === here;
        const cls = active ? 'bg-gray-800 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50';
        return `<a href="${it.href}" class="px-3 py-1.5 rounded-full shrink-0 ${cls}"${active ? ' aria-current="page"' : ''}>${it.label}</a>`;
    }).join('');
    main.insertBefore(nav, main.firstChild);
})();
