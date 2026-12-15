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

  useEffect(() => {
    if (!loading && user) navigate('/main', { replace: true })
  }, [loading, user])

  // メール認証の結果(?verified=true / ?verify_error_code=...)を一度だけ表示して、URLからは消す
  useEffect(() => {
    if (search.get('verified') === 'true') {
      void dialogs.alert('メール認証が完了しました！ログインしてください。')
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

      {mode === 'login' && (
        <Card>
          <h2 className="mb-4 text-center text-lg font-black">ログイン</h2>
          <form className="flex flex-col gap-4" onSubmit={(e) => submit(e, 'login')}>
            {emailField}
            {passField()}
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>ログイン</Btn>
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
