import { useCallback, useEffect, useRef, useState } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api, yen, type Account, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Heading, Muted, Notice, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'
import { LinkCard } from './Main'

export default function Settings() {
  const { user, site, reload, logout } = useSession()
  const dialogs = useDialogs()
  const unit = site.currencyName
  const accounts = user?.accounts ?? []
  const corp = user?.corporate_accounts ?? []
  const java = accounts.find((a) => (a.type || '').toLowerCase() === 'java')
  const bedrock = accounts.find((a) => (a.type || '').toLowerCase() === 'bedrock')
  const [corpName, setCorpName] = useState('')

  async function createCorp() {
    const name = corpName.trim()
    if (!name) return void dialogs.alert('口座名を入力してください')
    const { data } = await api('/api/corporate-accounts', { json: { name } })
    if (data.success) {
      await dialogs.alert(`法人口座「${name}」を作成しました\n送金時の宛先名: ${data.account.pay_name}`)
      setCorpName('')
      await reload()
    } else await dialogs.alert('作成失敗: ' + data.error)
  }

  async function unlink(a: Account) {
    const message = `「${a.player_name}」の連携を解除しますか？\nゲーム内の残高は変わりません。購入したスキンやツールは、連携し直すまで使えません。`
    if (!(await dialogs.confirm(message, { okLabel: '解除する', danger: true }))) return
    const { res, data } = await api(`/api/auth/link/${a.uuid}`, { method: 'DELETE' })
    if (!res.ok) return void dialogs.alert(data.error || '連携を解除できませんでした')
    await reload()
  }

  const edition = (label: string, a: Account | undefined, missing: string) => (
    <div className="rounded-xl bg-black/20 p-3">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-black">{label}</span>
        <Pill tone={a ? 'green' : 'amber'}>{a ? '連携済み' : '未連携'}</Pill>
      </div>
      {a ? (
        <>
          <p className="text-sm font-bold">{a.player_name}</p>
          <p className="break-all font-mono text-[11px] text-white/50">UUID: {a.uuid}</p>
          <div className="mt-1 flex items-center justify-between">
            <p className="text-xs text-white/70">残高: {yen(a.balance)} {unit}</p>
            <button className="text-[11px] font-bold text-rose-300" onClick={() => void unlink(a)}>連携を解除</button>
          </div>
        </>
      ) : (
        <p className="text-sm text-white/50">{missing}</p>
      )}
    </div>
  )

  return (
    <Shell title="設定" back="/main">
      <Card>
        <Heading right={<Btn size="sm" onClick={() => void reload()}>更新</Btn>}>Minecraft連携ステータス</Heading>
        <div className="grid gap-3 md:grid-cols-2">
          {edition('Java版', java, 'Java版は未連携です。')}
          {edition('統合版', bedrock, '統合版は未連携です。')}
        </div>
      </Card>

      {accounts.length === 0 && <LinkCard onLinked={reload} />}

      <Card>
        <Heading>法人口座</Heading>
        <Muted className="mb-3">マイクラアカウントに紐づかない、商店・団体などの専用口座を作れます（最大5個）。</Muted>
        <div className="flex flex-col gap-3">
          {corp.length === 0 && <p className="text-sm text-white/50">法人口座はまだありません。</p>}
          {corp.map((acc) => (
            <CorpRow key={acc.uuid} acc={acc} unit={unit} onChanged={reload} />
          ))}
        </div>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void createCorp()
          }}
        >
          <GlassInput className="min-w-0 flex-1" placeholder="口座名（例: ○○商店）" maxLength={100} value={corpName} onValueChange={setCorpName} clearLabel="入力を消す" />
          <Btn type="submit" variant="primary">作成する</Btn>
        </form>
      </Card>
      <div className="md:hidden">
        <Btn size="lg" onClick={() => void logout()} className="w-full">
          ログアウト
        </Btn>
      </div>
      <DeleteAccountCard />
    </Shell>
  )
}

const PROVIDER_LABELS: Record<string, string> = { google: 'Google', discord: 'Discord' }

function DeleteAccountCard() {
  const { user, reload } = useSession()
  const { search } = useLocation()
  const dialogs = useDialogs()
  const [reauth] = useState(() => search.get('reauth')) // 外部ログインでの本人確認から戻ってきた結果
  const [open, setOpen] = useState(reauth !== null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [providers, setProviders] = useState<string[]>([])
  const verified = reauth === 'ok'
  const submitRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (reauth === null) return
    window.history.replaceState({}, '', '/settings')
    // 続きの操作が見えるように、退会の欄まで移動する(画面の切り替えで先頭へ戻された後に行う)
    const timer = setTimeout(() => submitRef.current?.scrollIntoView({ block: 'center' }), 300)
    return () => clearTimeout(timer)
  }, [reauth])
  useEffect(() => {
    if (open) void api('/api/auth/providers').then(({ data }) => setProviders((data.providers ?? []).map((p: { id: string }) => p.id)))
  }, [open])
  const usable = (user?.login_providers ?? []).filter((id) => providers.includes(id))

  async function submit() {
    if (!verified && !password) return void dialogs.alert('パスワードを入力してください')
    if (!(await dialogs.confirm('本当に退会しますか？この操作は取り消せません。', { okLabel: '退会する', danger: true }))) return
    setBusy(true)
    const { res, data } = await api('/api/auth/delete-account', { json: verified ? {} : { password } })
    setBusy(false)
    if (!res.ok) return void dialogs.alert(data.error || '退会できませんでした')
    await dialogs.alert('退会しました。ご利用ありがとうございました。')
    await reload()
    navigate('/login', { replace: true })
  }

  return (
    <Card>
      <Heading>退会</Heading>
      <Muted className="mb-3">このサイトのアカウントを削除します。</Muted>
      {!open ? (
        <Btn onClick={() => setOpen(true)}>退会の手続きへ</Btn>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="list-disc space-y-1 pl-5 text-xs text-white/70">
            <li>メールアドレス・パスワード・外部ログインの情報を削除し、すべての端末からログアウトします。</li>
            <li>Minecraftとの連携を解除します。ゲーム内の残高・ショップ・取引履歴は残ります。</li>
            <li>法人口座を閉鎖します。残高が残っていると退会できません。</li>
            <li>出品の販売を終了します。購入済みの人は引き続き利用できます。</li>
          </ul>
          {(reauth === 'failed' || reauth === 'mismatch') && (
            <Notice tone="error">
              {reauth === 'mismatch' ? 'ログイン中のアカウントとは別のアカウントでした。' : '本人確認ができませんでした。もう一度お試しください。'}
            </Notice>
          )}
          {verified ? (
            <p className="text-xs font-bold text-emerald-300">本人確認ができました。10分以内に手続きを終えてください。</p>
          ) : (
            <>
              <GlassInput type="password" autoComplete="current-password" placeholder="パスワード" value={password} onValueChange={setPassword} clearLabel="入力を消す" />
              {usable.map((id) => (
                <a key={id} className="text-xs font-bold text-violet-300 underline" href={`/api/auth/oauth/${id}/start?reauth=1`}>
                  パスワードの代わりに、{PROVIDER_LABELS[id] ?? id} で本人確認する
                </a>
              ))}
            </>
          )}
          <div ref={submitRef}>
            <Btn variant="danger" disabled={busy} onClick={() => void submit()}>退会する</Btn>
          </div>
        </div>
      )}
    </Card>
  )
}

function CorpRow({ acc, unit, onChanged }: { acc: Account; unit: string; onChanged: () => unknown }) {
  const dialogs = useDialogs()
  const [keys, setKeys] = useState<Json[] | null>(null)
  const [keyError, setKeyError] = useState('')

  const loadKeys = useCallback(async () => {
    const { res, data } = await api(`/api/corporate-accounts/${acc.uuid}/api-keys`)
    if (res.ok) setKeys(Array.isArray(data) ? data : [])
    else setKeyError(data.error || 'APIキー一覧の取得に失敗しました')
  }, [acc.uuid])
  useEffect(() => void loadKeys(), [loadKeys])

  async function issue() {
    const { res, data } = await api(`/api/corporate-accounts/${acc.uuid}/api-keys`, { json: { key_name: 'Web発行' } })
    if (!res.ok) return void dialogs.alert(data.error || 'APIキーの発行に失敗しました')
    await dialogs.prompt('新しいAPIキーです。この画面を閉じると二度と表示されません。コピーして安全に保管してください。', data.api_key)
    await loadKeys()
  }
  async function revoke(id: number) {
    if (!(await dialogs.confirm('このAPIキーを失効しますか？', { okLabel: '失効する', danger: true }))) return
    const { res, data } = await api(`/api/corporate-accounts/${acc.uuid}/api-keys/${id}`, { method: 'DELETE' })
    if (!res.ok) return void dialogs.alert(data.error || '失効に失敗しました')
    await loadKeys()
  }
  async function remove() {
    if (!(await dialogs.confirm(`法人口座「${acc.player_name}」を削除しますか？残高が残っている場合は削除できません。`, { okLabel: '削除する', danger: true }))) return
    const { res, data } = await api(`/api/corporate-accounts/${acc.uuid}`, { method: 'DELETE' })
    if (!res.ok) return void dialogs.alert(data.error || '削除に失敗しました')
    await onChanged()
  }

  return (
    <div className="rounded-xl bg-black/20 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-xs">
          <p className="text-sm font-bold">{acc.player_name}</p>
          <p className="break-all font-mono text-white/40">{acc.uuid}</p>
          <p className="mt-0.5 text-white/50">送金時の宛先名: <span className="font-mono text-white/70">{acc.pay_name}</span></p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-sm font-bold">{yen(acc.balance)} {unit}</span>
          <button className="text-[11px] font-bold text-rose-300" onClick={remove}>削除</button>
        </div>
      </div>
      <div className="mt-3 border-t border-white/10 pt-2">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[11px] font-bold text-white/50">APIキー</span>
          <button className="text-[11px] font-bold text-violet-300" onClick={issue}>新規発行</button>
        </div>
        {keyError && <p className="text-xs text-rose-300">{keyError}</p>}
        {keys && keys.length === 0 && <p className="text-xs text-white/40">発行済みのAPIキーはありません。</p>}
        {keys?.map((k) => (
          <div key={k.id} className="mt-1 flex items-center justify-between rounded-lg bg-white/5 px-2 py-1.5 text-xs">
            <span className="font-mono text-white/60">{k.key_name} ****{k.key_hint}</span>
            <button className="font-bold text-rose-300" onClick={() => revoke(k.id)}>失効</button>
          </div>
        ))}
      </div>
    </div>
  )
}
