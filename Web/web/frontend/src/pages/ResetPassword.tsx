import { useState, type FormEvent } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { Link, useLocation } from '@/lib/router'
import { Btn, Card, Field, Muted } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

export default function ResetPassword() {
  const { search } = useLocation()
  const token = search.get('token')
  const dialogs = useDialogs()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [state, setState] = useState<'form' | 'done' | 'error'>(token ? 'form' : 'error')
  const [error, setError] = useState(
    token ? '' : 'リンクが不正です。パスワード再設定は「パスワードをお忘れですか？」からやり直してください。',
  )
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 8) return void dialogs.alert('パスワードは8文字以上で入力してください')
    if (pw !== pw2) return void dialogs.alert('パスワードが一致しません')
    setBusy(true)
    try {
      const { data } = await api('/api/auth/reset-password', { json: { token, password: pw } })
      if (data.success) setState('done')
      else {
        setError(data.error || 'パスワードの再設定に失敗しました。')
        setState('error')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title="パスワード再設定" auth={false} nav={false}>
      {state === 'form' && (
        <Card>
          <h2 className="mb-4 text-center text-lg font-black">新しいパスワードを設定</h2>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            <Field label="新しいパスワード（8文字以上）">
              <GlassInput type="password" autoComplete="new-password" placeholder="••••••••" value={pw} onValueChange={setPw} clearable={false} />
            </Field>
            <Field label="新しいパスワード（確認）">
              <GlassInput type="password" autoComplete="new-password" placeholder="••••••••" value={pw2} onValueChange={setPw2} clearable={false} />
            </Field>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>パスワードを更新する</Btn>
          </form>
        </Card>
      )}
      {state === 'done' && (
        <Card className="text-center">
          <h2 className="mb-2 text-lg font-black">パスワードを更新しました</h2>
          <Muted className="mb-4">新しいパスワードでログインしてください。</Muted>
          <Link to="/login" className="text-sm font-bold text-violet-300 underline">ログイン画面へ</Link>
        </Card>
      )}
      {state === 'error' && (
        <Card className="text-center">
          <h2 className="mb-2 text-lg font-black">リンクが無効です</h2>
          <Muted className="mb-4 leading-relaxed">{error || 'リンクの有効期限が切れているか、無効なリンクです。'}</Muted>
          <Link to="/login" className="text-sm font-bold text-violet-300 underline">ログイン画面へ戻る</Link>
        </Card>
      )}
    </Shell>
  )
}
