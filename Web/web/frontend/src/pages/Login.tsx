import { useEffect, useState, type FormEvent } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Field, Muted, Notice } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

type Mode = 'login' | 'register' | 'verifyPending' | 'forgot' | 'forgotPending'

const VERIFY_ERRORS: Record<string, string> = {
  TOKEN_EXPIRED_OR_USED: 'リンクの有効期限が切れているか、すでに使用されています。',
  VERIFY_FAILED: 'メール認証処理中にエラーが発生しました。時間をおいて再度お試しください。',
}

const OAUTH_ERRORS: Record<string, string> = {
  denied: 'ログインがキャンセルされました。',
  state: 'ログインの確認に失敗しました。もう一度やり直してください。(開いているURLが、サイトに設定されたURLと違うと起きます)',
  provider: '外部サービスとの通信に失敗しました。時間をおいて再度お試しください。',
  no_email: 'メールアドレスを取得できませんでした。メールアドレスの共有を許可してください。',
  unverified: 'そのアカウントのメールアドレスが確認済みではありません。サービス側でメールアドレスを確認してから、もう一度お試しください。',
  not_enabled: 'この方法は、このサイトでは使えません。',
  server: 'サーバーでエラーが発生しました。時間をおいて再度お試しください。',
}

type Providers = { providers: { id: string; label: string }[]; mail: boolean; baseUrl: string }

const linkCls = 'text-xs font-bold text-violet-300 underline'

export default function Login() {
  const { user, loading, reload } = useSession()
  const { search } = useLocation()
  const dialogs = useDialogs()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [verifyError, setVerifyError] = useState<{ message: string; code: string } | null>(null)
  const [oauthError, setOauthError] = useState('')
  const [cfg, setCfg] = useState<Providers>({ providers: [], mail: true, baseUrl: '' })

  // Google / Discord でのログイン(サーバーで設定されているものだけ出す)
  useEffect(() => {
    void api('/api/auth/providers').then(({ data }) => {
      if (Array.isArray(data.providers)) setCfg({ providers: data.providers, mail: data.mail !== false, baseUrl: data.baseUrl ?? '' })
    })
  }, [])

  useEffect(() => {
    if (!loading && user) navigate('/main', { replace: true })
  }, [loading, user])

  // メール認証の結果(?verified=true / ?verify_error_code=...)を一度だけ表示して、URLからは消す
  useEffect(() => {
    if (search.get('verified') === 'true') {
      void dialogs.alert('メール認証が完了しました！ログインしてください。')
      window.history.replaceState({}, '', '/login')
    }
    const oe = search.get('oauth_error')
    if (oe) {
      setOauthError(OAUTH_ERRORS[oe] ?? OAUTH_ERRORS.server)
      window.history.replaceState({}, '', '/login')
    }
    const code = search.get('verify_error_code')
    if (code) {
      setVerifyError({ message: VERIFY_ERRORS[code] ?? VERIFY_ERRORS.VERIFY_FAILED, code })
      window.history.replaceState({}, '', '/login')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function submit(e: FormEvent, kind: 'login' | 'register' | 'forgot') {
    e.preventDefault()
    if (kind === 'forgot' && !email) return void dialogs.alert('メールアドレスを入力してください')
    setBusy(true)
    try {
      const url = kind === 'login' ? '/api/auth/login' : kind === 'register' ? '/api/auth/register' : '/api/auth/forgot-password'
      const { data } = await api(url, { json: kind === 'forgot' ? { email } : { email, password } })
      if (!data.success) return void dialogs.alert('エラー: ' + data.error)
      if (kind === 'login') {
        await reload()
        navigate('/main')
      } else setMode(kind === 'register' ? 'verifyPending' : 'forgotPending')
    } finally {
      setBusy(false)
    }
  }

  const emailField = (
    <Field label="メールアドレス">
      <GlassInput type="email" autoComplete="email" placeholder="you@example.com" value={email} onValueChange={setEmail} clearLabel="入力を消す" />
    </Field>
  )
  const passField = (hint?: string) => (
    <Field label="パスワード" hint={hint}>
      <GlassInput
        type="password"
        autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
        placeholder="••••••••"
        value={password}
        onValueChange={setPassword}
        clearable={false}
      />
    </Field>
  )

  return (
    <Shell title="ログイン" auth={false} nav={false}>
      {verifyError && (
        <Notice tone="error">
          メール認証に失敗しました: {verifyError.message}
          <br />
          <span className="opacity-70">エラーコード: {verifyError.code}</span>
        </Notice>
      )}

      {oauthError && <Notice tone="error">ログインに失敗しました: {oauthError}</Notice>}

      {mode === 'login' && (
        <Card>
          <h2 className="mb-4 text-center text-lg font-black">ログイン</h2>
          <form className="flex flex-col gap-4" onSubmit={(e) => submit(e, 'login')}>
            {emailField}
            {passField()}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>ログイン</Btn>
            {cfg.providers.length > 0 && cfg.baseUrl && cfg.baseUrl !== window.location.origin && (
              <Notice tone="error">
                今開いているURL({window.location.origin})では、Google / Discord でログインできません。次のURLで開いてください:{' '}
                <a className="font-bold underline" href={`${cfg.baseUrl}/login`} data-testid="base-url-link">{cfg.baseUrl}</a>
              </Notice>
            )}
            {cfg.providers.length > 0 && (!cfg.baseUrl || cfg.baseUrl === window.location.origin) && (
              <div className="flex flex-col gap-2" data-testid="oauth-buttons">
                <Muted className="text-center">または (初めての方は、アカウントが自動で作られます)</Muted>
                {cfg.providers.map((p) => (
                  <a
                    key={p.id}
                    href={`/api/auth/oauth/${encodeURIComponent(p.id)}/start`}
                    className="block rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-center text-sm font-bold text-white hover:bg-white/20"
                  >
                    {p.label} で続ける
                  </a>
                ))}
              </div>
            )}
            <div className="flex justify-between">
              <button type="button" className={linkCls} onClick={() => setMode('forgot')}>パスワードをお忘れですか？</button>
              <button type="button" className={linkCls} onClick={() => setMode('register')}>新規登録</button>
            </div>
          </form>
        </Card>
      )}

      {mode === 'register' && (
        <Card>
          <h2 className="mb-4 text-center text-lg font-black">アカウント新規作成</h2>
          <form className="flex flex-col gap-4" onSubmit={(e) => submit(e, 'register')}>
            {emailField}
            {passField('8文字以上')}
            {!cfg.mail && (
              <Notice tone="error">
                このサイトはメール送信が設定されていないため、メールでの登録はできません。{cfg.providers.length > 0 ? 'ログイン画面の「Google / Discord で続ける」を使ってください。' : '管理者に連絡してください。'}
              </Notice>
            )}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>確認メールを送る</Btn>
            <button type="button" className={linkCls} onClick={() => setMode('login')}>ログインに戻る</button>
          </form>
        </Card>
      )}

      {mode === 'verifyPending' && (
        <Card className="text-center">
          <h2 className="mb-2 text-lg font-black">確認メールを送信しました</h2>
          <Muted className="mb-4 leading-relaxed">
            <span className="font-bold text-white">{email}</span> にメールを送りました。メール内のリンクを開いて、登録を完了してください。
          </Muted>
          <button className={linkCls} onClick={() => setMode('login')}>ログイン画面へ戻る</button>
        </Card>
      )}

      {mode === 'forgot' && (
        <Card>
          <h2 className="mb-2 text-center text-lg font-black">パスワードの再設定</h2>
          <Muted className="mb-4 text-center">登録したメールアドレスに、再設定用のリンクを送ります。</Muted>
          <form className="flex flex-col gap-4" onSubmit={(e) => submit(e, 'forgot')}>
            {emailField}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>再設定メールを送る</Btn>
            <button type="button" className={linkCls} onClick={() => setMode('login')}>ログインに戻る</button>
          </form>
        </Card>
      )}

      {mode === 'forgotPending' && (
        <Card className="text-center">
          <h2 className="mb-2 text-lg font-black">メールを送信しました</h2>
          <Muted className="mb-4 leading-relaxed">登録されているメールアドレスであれば、再設定用のリンクを送りました。メールをご確認ください。</Muted>
          <button className={linkCls} onClick={() => setMode('login')}>ログイン画面へ戻る</button>
        </Card>
      )}
    </Shell>
  )
}
