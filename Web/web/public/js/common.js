window.mce = {
    async fetchJson(url, options = {}) {
        console.log('fetchJson呼び出し:', url);
        const res = await fetch(url, options);
        console.log('fetchJsonレスポンス:', url, res.status);
        let data = {};
        try {
            data = await res.json();
        } catch (_) {
            data = {};
        }
        return { res, data };
    },

    async getCurrentUser() {
        const { res, data } = await this.fetchJson('/api/user/me');
        if (res.status === 401) return null;
        if (!res.ok) throw new Error(data.error || 'ユーザー情報の取得に失敗しました');
        this._userFetched = true;
        this.showAdminLink(data);
        return data;
    },

    // 管理者にだけ、ヘッダーに「管理」リンク(/admin)を出す。
    // 管理画面そのものには専用ナビがあるので出さない。表示の有無は見た目だけの話で、権限は各管理APIが判定する。
    showAdminLink(user) {
        if (!user || !user.is_admin) return;
        const here = window.location.pathname;
        if (here.startsWith('/admin') || here.endsWith('-admin')) return;
        const inner = document.querySelector('.mce-header__inner');
        if (!inner || inner.querySelector('[data-admin-link]')) return;
        const make = (extra) => {
            const a = document.createElement('a');
            a.href = '/admin';
            a.textContent = '管理';
            a.dataset.adminLink = '';
            a.className = `mce-navbtn ${extra}`.trim();
            return a;
        };
        const logout = document.getElementById('logoutBtn');
        const group = logout ? logout.parentElement : null;
        if (group && group !== inner) {
            group.insertBefore(make(''), logout);
            // メイン画面のように、ナビのグループがスマホ幅では隠れている(hidden md:flex)場合は、
            // スマホ幅用にヘッダー右端へもう1つ出す
            if (group.classList.contains('hidden')) inner.appendChild(make('md:hidden'));
        } else if (logout) {
            // ヘッダー直下に「戻る+タイトル」と「ログアウト」だけがあるページ: そのまま挿すと中央に浮くので、
            // ログアウトと一緒に右寄せのグループへ入れる
            const wrap = document.createElement('div');
            wrap.className = 'flex items-center gap-1';
            inner.insertBefore(wrap, logout);
            wrap.append(make(''), logout);
        } else {
            inner.appendChild(make(''));
        }
    },

    async requireAuth() {
        const user = await this.getCurrentUser();
        if (!user) {
            window.location.href = '/login';
            return null;
        }
        return user;
    },

    formatYen(value) {
        return Number(value || 0).toLocaleString();
    },

    // innerHTML のテンプレートへ埋め込む値は必ずこれを通すこと。
    // アリーナのイベント名など、管理画面から自由入力された文字列がそのまま
    // 各ユーザーの画面で innerHTML として展開されると、
    // <img src=x onerror=...> のようなタグが実行されてしまう（蓄積型XSS）。
    escapeHtml(value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    // bfcache(戻る/進むでページがJSごと復元される挙動)から復帰した際に
    // 再取得処理(reloadFn)を呼び直すための共通ヘルパー。
    // 通常のDOMContentLoadedだけだとbfcache復元時に発火しないため、
    // pageshowイベントでevent.persistedを見て再取得する。
    // また、Rocket Loader等でスクリプト実行が遅延し、登録時点で
    // すでにDOMContentLoadedが発火済みになっているケースにも対応する。
    onReloadNeeded(reloadFn) {
        if (document.readyState === 'loading') {
            // window ではなく document に変更
            document.addEventListener('DOMContentLoaded', reloadFn);
        } else {
            reloadFn();
        }
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                reloadFn();
            }
        });
    },

    // ログイン画面等と同じ書式(stroke="currentColor" viewBox="0 0 24 24")のアウトラインアイコン。
    // 外部アイコンフォント/ライブラリを追加せず、インラインSVGだけで完結させる。
    _bottomNavIconPaths: {
        home: 'M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25',
        clock: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z',
        bag: 'M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007z',
        paw: 'M7.2 9a1.6 1.6 0 100-3.2A1.6 1.6 0 007.2 9zm4.8-2.2a1.6 1.6 0 100-3.2 1.6 1.6 0 000 3.2zm4.8 2.2a1.6 1.6 0 100-3.2 1.6 1.6 0 000 3.2zM12 19.7c-2.9 0-5.3-1.9-5.3-4.2S9.1 11.3 12 11.3s5.3 1.9 5.3 4.2-2.4 4.2-5.3 4.2z',
        sword: 'M6 18 18 6M14.5 3.5l4 4-2 2-4-4 2-2zM4.5 19.5l2-2',
        cog: 'M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.28zM15 12a3 3 0 11-6 0 3 3 0 016 0z'
    },

    _bottomNavIcon(name) {
        const d = this._bottomNavIconPaths[name];
        return `<svg class="mce-bottom-nav__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"></path></svg>`;
    },

    // スマホ用の下部固定タブバー。PC(md以上)ではCSS側で非表示にする(.mce-bottom-nav)。
    // ヘッダーに6個ボタンを横並びさせると詰まってしまうため、主要セクションへの導線はここに集約する。
    // ログイン前のページ(login/reset-password)では表示しない。
    renderBottomNav() {
        const hiddenOn = ['/login', '/reset-password'];
        if (hiddenOn.includes(window.location.pathname)) return;
        // 管理画面は専用のナビ(admin-nav.js)を持つので、一般向けのタブバーは出さない
        const here = window.location.pathname;
        if (here.startsWith('/admin') || here.endsWith('-admin')) return;

        const items = [
            { href: '/main', icon: 'home', label: 'ホーム' },
            { href: '/history', icon: 'clock', label: '履歴' },
            { href: '/marketplace', icon: 'bag', label: 'マーケット' },
            { href: '/pet-shop', icon: 'paw', label: 'ペット' },
            { href: '/arena', icon: 'sword', label: 'アリーナ' },
            { href: '/settings', icon: 'cog', label: '設定' }
        ];

        const nav = document.createElement('nav');
        nav.className = 'mce-bottom-nav';
        nav.setAttribute('aria-label', '主要ナビゲーション');
        nav.innerHTML = items.map(item => {
            const isActive = window.location.pathname === item.href;
            return `<a href="${item.href}" class="mce-bottom-nav__item${isActive ? ' is-active' : ''}">` +
                `${this._bottomNavIcon(item.icon)}<span>${item.label}</span></a>`;
        }).join('');

        document.body.appendChild(nav);
        document.body.classList.add('mce-has-bottom-nav');
    }
};

window.mce.renderBottomNav();

// サイト設定(管理画面の設定 web.community_* / web.discord_url / currency.name)をサーバーから取得して画面へ反映する
//  - フッターのコミュニティサイト・Discord のリンクは、URL が設定されているときだけ表示
//  - [data-currency-name] の中身を通貨単位に差し替え
document.addEventListener('DOMContentLoaded', async () => {
    const link = document.querySelector('[data-community-link]');
    const discord = document.querySelector('[data-discord-link]');
    const currencyEls = document.querySelectorAll('[data-currency-name]');
    const linkCmdEls = document.querySelectorAll('[data-link-command]');
    const glassEls = document.querySelectorAll('[data-glass-switch]');
    const footer = document.querySelector('.mce-footer');
    if (!link && !discord && currencyEls.length === 0 && glassEls.length === 0 && linkCmdEls.length === 0 && !footer) return;
    try {
        const res = await fetch('/api/site-config');
        if (!res.ok) return;
        const cfg = await res.json();
        if (cfg.currencyName) currencyEls.forEach((el) => { el.textContent = cfg.currencyName; });
        if (cfg.linkCommand) linkCmdEls.forEach((el) => { el.textContent = cfg.linkCommand; });
        document.querySelectorAll('[data-source-link]').forEach((el) => { if (cfg.sourceUrl) el.href = cfg.sourceUrl; });
        if (link && cfg.communityUrl) {
            link.href = cfg.communityUrl;
            link.textContent = cfg.communityName || 'コミュニティサイト';
            link.hidden = false;
        }
        if (discord && cfg.discordUrl) {
            discord.href = cfg.discordUrl;
            discord.hidden = false;
        }
        // ガラス版が使えるなら、従来表示から戻れるようにする(「従来の表示で開く」を押すと1日のあいだ従来表示が続くため)
        if (cfg.glassAvailable) {
            glassEls.forEach((el) => { el.hidden = false; });
            if (footer && !footer.querySelector('[data-glass-footer-link]')) {
                const a = document.createElement('a');
                a.href = '/main?classic=0';
                a.setAttribute('data-glass-footer-link', '');
                a.textContent = 'ガラス版で開く';
                a.style.cssText = 'display:block;margin:6px 0;text-decoration:underline;';
                footer.insertBefore(a, footer.firstChild);
            }
        }
        // 区切りの「|」は、リンクが2つとも出るときだけ
        const sep = document.querySelector('[data-community-sep]');
        if (sep) sep.hidden = !(link && cfg.communityUrl && discord && cfg.discordUrl);
    } catch (_) {
        // 取得できなければ既定の表示のまま
    }
});

// 「戻る」ボタン(#backBtn)の共通動作。
//  - 同じサイト内から来ていれば、ブラウザの「戻る」と同じく直前のページへ戻る
//    (履歴を積み増さないので、戻る→進むの往復にならない)
//  - 直接開いた・別タブで開いた・ログイン直後などは、data-back に書いた親ページへ移動する
(function () {
    const btn = document.getElementById('backBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
        const fallback = btn.dataset.back || '/main';
        let cameFromHere = false;
        try {
            if (document.referrer) {
                const ref = new URL(document.referrer);
                cameFromHere = ref.origin === window.location.origin
                    && !['/login', '/reset-password'].includes(ref.pathname);
            }
        } catch (_) { /* referrer が不正なら固定先へ */ }
        if (cameFromHere && window.history.length > 1) window.history.back();
        else window.location.href = fallback;
    });
})();

// スクロール方向に応じてヘッダーを出し入れする(見た目はCSS側の .is-hidden。スマホ幅のときだけ効く)。
//  - 一番上付近、または上にスクロールしているときは表示
//  - 一定量下にスクロールしたら隠す
//  - ヘッダー内の入力欄にフォーカスがあるときは隠さない
(function () {
    const header = document.querySelector('.mce-header');
    if (!header) return;
    let lastY = window.scrollY;
    let ticking = false;
    const THRESHOLD = 8;       // これ未満の動きは無視(細かい揺れでチラつかないように)
    const REVEAL_ZONE = 64;    // ページ上端からこの範囲では常に表示
    const update = () => {
        ticking = false;
        const y = window.scrollY;
        const delta = y - lastY;
        if (y <= REVEAL_ZONE || delta < -THRESHOLD) {
            header.classList.remove('is-hidden');
        } else if (delta > THRESHOLD && !header.contains(document.activeElement)) {
            header.classList.add('is-hidden');
        }
        if (Math.abs(delta) > THRESHOLD) lastY = y;
    };
    window.addEventListener('scroll', () => {
        if (!ticking) {
            ticking = true;
            window.requestAnimationFrame(update);
        }
    }, { passive: true });
})();

// ユーザー情報を取得しないページ(マーケット一覧・アイテム詳細など)でも管理リンクを出すため、
// 他の処理が /api/user/me を取りにいかなかったときだけ、ここで1回取得する。
// 失敗(未ログイン含む)しても何もしない。
setTimeout(async () => {
    if (window.mce._userFetched || !document.querySelector('.mce-header__inner')) return;
    if (['/login', '/reset-password'].includes(window.location.pathname)) return;
    try {
        const res = await fetch('/api/user/me');
        if (res.ok) window.mce.showAdminLink(await res.json());
    } catch (_) { /* 管理リンクが出ないだけ */ }
}, 900);
