// Google / Discord でのログイン(OAuth 2.0 認可コードフロー)。メール送信なしでアカウントを作れる。
//   GET /api/auth/providers                  : 使える方法の一覧(ログイン画面用)
//   GET /api/auth/oauth/:provider/start      : 各社の同意画面へ飛ばす
//                                              ログイン中に ?reauth=1 を付けると、退会前の本人確認(ログインはし直さない)
//   GET /api/auth/oauth/:provider/callback   : 戻ってきたコードをユーザー情報に換え、ログインさせる
// 有効にするには .env に <GOOGLE|DISCORD>_CLIENT_ID / _CLIENT_SECRET と APP_BASE_URL を書く(秘密なので DB 設定ではなく環境変数)。
// 各社が「確認済み」と返したメールアドレスだけを信用する。ADMIN_EMAILS と一致すれば管理者になる(= 最初の管理者もこれで作れる)。
const crypto = require('crypto');
const bcrypt = require('bcrypt');

// *_TOKEN_URL / *_USER_URL は、テストで偽の認証サーバーに向けるための上書き用(通常は設定しない)
const PROVIDERS = {
    google: {
        label: 'Google',
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        userUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
        scope: 'openid email',
        extraAuthParams: { prompt: 'select_account' },
        parse: (u) => ({ id: u.sub, email: u.email, verified: u.email_verified === true }),
    },
    discord: {
        label: 'Discord',
        authUrl: 'https://discord.com/oauth2/authorize',
        tokenUrl: 'https://discord.com/api/oauth2/token',
        userUrl: 'https://discord.com/api/users/@me',
        scope: 'identify email',
        extraAuthParams: { prompt: 'none' },
        parse: (u) => ({ id: u.id, email: u.email, verified: u.verified === true, discordId: u.id }),
    },
};

const envName = (id, suffix) => `${id.toUpperCase()}_${suffix}`;
const urlOf = (id, key, suffix) => process.env[envName(id, suffix)] || PROVIDERS[id][key];

function enabledProviders(appBaseUrl) {
    if (!appBaseUrl) return []; // 戻り先のURLが決まらないので使えない
    return Object.keys(PROVIDERS).filter((id) => process.env[envName(id, 'CLIENT_ID')] && process.env[envName(id, 'CLIENT_SECRET')]);
}

const TIMEOUT = () => AbortSignal.timeout(10000);

async function exchange(id, code, redirectUri) {
    const tokenRes = await fetch(urlOf(id, 'tokenUrl', 'TOKEN_URL'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
            client_id: process.env[envName(id, 'CLIENT_ID')],
            client_secret: process.env[envName(id, 'CLIENT_SECRET')],
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
        }),
        signal: TIMEOUT(),
    });
    const token = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !token.access_token) throw new Error(`token ${tokenRes.status}`);

    const userRes = await fetch(urlOf(id, 'userUrl', 'USER_URL'), {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' },
        signal: TIMEOUT(),
    });
    const user = await userRes.json().catch(() => ({}));
    if (!userRes.ok) throw new Error(`userinfo ${userRes.status}`);
    return PROVIDERS[id].parse(user);
}

/** 外部ログインのユーザーに対応する web_users の id を返す(無ければ作る)。 */
async function findOrCreateUser(pool, id, info) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        let userId;
        const byIdentity = await conn.query('SELECT web_user_id FROM web_user_identities WHERE provider = ? AND provider_user_id = ?', [id, info.id]);
        if (byIdentity.length > 0) {
            userId = byIdentity[0].web_user_id;
        } else {
            const byEmail = await conn.query('SELECT id FROM web_users WHERE email = ?', [info.email]);
            if (byEmail.length > 0) {
                userId = byEmail[0].id; // 確認済みの同じメールアドレス = 同じ人
            } else {
                // パスワードでのログインはできない(推測不能なハッシュ)。必要なら「パスワード再設定」で後から設定できる
                const hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
                const r = await conn.query('INSERT INTO web_users (email, password_hash) VALUES (?, ?)', [info.email, hash]);
                userId = Number(r.insertId);
            }
            await conn.query('INSERT IGNORE INTO web_user_identities (provider, provider_user_id, web_user_id) VALUES (?, ?, ?)', [id, info.id, userId]);
        }
        if (info.discordId) await conn.query('UPDATE web_users SET discord_id = ? WHERE id = ? AND discord_id IS NULL', [info.discordId, userId]);
        await conn.commit();
        return userId;
    } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
    } finally {
        conn.release();
    }
}

function register(app, { pool, appBaseUrl, limiter, mailConfigured }) {
    const redirectUriOf = (id) => `${appBaseUrl}/api/auth/oauth/${id}/callback`;
    const fail = (res, code) => res.redirect(`/login?oauth_error=${encodeURIComponent(code)}`);

    // 本人確認の結果を持って設定画面へ戻す。アカウントの作成や切り替えはしない
    const finishReauth = async (req, res, id, saved) => {
        const back = (result) => res.redirect(`/settings?reauth=${result}`);
        try {
            if (req.query.error || saved.provider !== id || !req.query.state || saved.state !== req.query.state || !req.query.code) return back('failed');
            const info = await exchange(id, String(req.query.code), redirectUriOf(id));
            const rows = await pool.query('SELECT web_user_id FROM web_user_identities WHERE provider = ? AND provider_user_id = ?', [id, String(info.id)]);
            if (rows.length === 0 || rows[0].web_user_id !== req.session.webUserId || saved.reauthUserId !== req.session.webUserId) return back('mismatch');
            req.session.reauthAt = Date.now();
            req.session.save(() => back('ok'));
        } catch (e) {
            console.error(`[OAuth] ${id} での本人確認に失敗しました:`, e.message);
            back('failed');
        }
    };

    app.get('/api/auth/providers', (req, res) => {
        res.json({
            providers: enabledProviders(appBaseUrl).map((id) => ({ id, label: PROVIDERS[id].label })),
            mail: !!mailConfigured,
            baseUrl: appBaseUrl ? new URL(appBaseUrl).origin : '', // 画面が、開いているURLとの食い違いを案内するため
        });
    });

    app.get('/api/auth/oauth/:provider/start', limiter, (req, res) => {
        const id = req.params.provider;
        if (!enabledProviders(appBaseUrl).includes(id)) return fail(res, 'not_enabled');
        const state = crypto.randomBytes(24).toString('hex');
        // 退会前の本人確認。ログイン中のアカウントと同じ人かどうかを、戻ってきたときに確かめる
        const reauth = req.query.reauth === '1' && !!req.session.webUserId;
        req.session.oauthState = { state, provider: id, reauthUserId: reauth ? req.session.webUserId : null };
        const p = PROVIDERS[id];
        const url = new URL(urlOf(id, 'authUrl', 'AUTH_URL'));
        url.search = new URLSearchParams({
            client_id: process.env[envName(id, 'CLIENT_ID')],
            redirect_uri: redirectUriOf(id),
            response_type: 'code',
            scope: p.scope,
            state,
            ...p.extraAuthParams,
            ...(reauth && id === 'discord' ? { prompt: 'consent' } : {}), // 無確認で素通りさせない
        }).toString();
        req.session.save(() => res.redirect(url.toString()));
    });

    app.get('/api/auth/oauth/:provider/callback', limiter, async (req, res) => {
        const id = req.params.provider;
        if (!enabledProviders(appBaseUrl).includes(id)) return fail(res, 'not_enabled');
        const saved = req.session.oauthState;
        delete req.session.oauthState;
        if (saved && saved.reauthUserId) return finishReauth(req, res, id, saved);
        if (req.query.error) return fail(res, 'denied'); // 利用者が同意画面でキャンセルした
        if (!saved || saved.provider !== id || !req.query.state || saved.state !== req.query.state || !req.query.code) return fail(res, 'state');

        let info;
        try {
            info = await exchange(id, String(req.query.code), redirectUriOf(id));
        } catch (e) {
            console.error(`[OAuth] ${id} との通信に失敗しました:`, e.message);
            return fail(res, 'provider');
        }
        if (!info.id || !info.email) return fail(res, 'no_email');
        if (!info.verified) return fail(res, 'unverified'); // 確認済みでないメールアドレスは信用しない(他人のメールを名乗れてしまう)

        try {
            const userId = await findOrCreateUser(pool, id, info);
            // セッション固定攻撃を避けるため、ログイン時はセッションを作り直す
            req.session.regenerate((err) => {
                if (err) return fail(res, 'server');
                req.session.webUserId = userId;
                req.session.save(() => res.redirect('/main'));
            });
        } catch (e) {
            console.error('[OAuth] ユーザーの作成/検索に失敗しました:', e);
            fail(res, 'server');
        }
    });
}

module.exports = { register, enabledProviders, PROVIDERS };
