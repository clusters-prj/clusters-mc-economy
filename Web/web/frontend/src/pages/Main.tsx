import { useMemo, useState } from 'react'

import { GlassSlideToConfirm } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { api, yen, type Account } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { Link } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Heading, Muted, Notice } from '@/ui/ui'
import { Field } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

export default function Main() {
  const { user, site, reload } = useSession()
  const unit = site.currencyName
  const linked = user?.accounts ?? []
  const accounts: Account[] = useMemo(() => [...linked, ...(user?.corporate_accounts ?? [])], [linked, user])
  const total = accounts.reduce((s, a) => s + Number(a.balance), 0)
  const [showEmail, setShowEmail] = useState(false)

  return (
    <Shell title="メイン" wide>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-5">
          <Card className="p-6">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-white/70">現在の総残高</p>
                <p className="mt-1 text-4xl font-black tracking-tight">
                  {yen(total)} <span className="text-lg font-bold">{unit}</span>
                </p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${linked.length > 0 ? 'bg-emerald-500/90' : 'bg-amber-500/90'}`}>
                {linked.length > 0 ? '連携済み' : '未連携'}
              </span>
            </div>
            <div className="mt-5 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-white/60">マイクラアカウント</p>
                <p className="truncate text-sm font-bold">
                  {linked.length > 0 ? linked[0].player_name + (linked.length > 1 ? ` 他${linked.length - 1}件` : '') : '未連携のプレイヤー'}
                </p>
              </div>
              <button className="text-right" onClick={() => setShowEmail((v) => !v)} title="タップで表示/非表示">
                <p className="text-[11px] text-white/60">Webアカウント</p>
                <p className="text-xs font-medium">{showEmail ? user?.email : '••••••••'}</p>
              </button>
            </div>
          </Card>

          {accounts.length > 1 && (
            <Card>
              <Heading>連携中のアカウント一覧</Heading>
              <ul className="flex flex-col gap-2">
                {accounts.map((a) => (
                  <li key={a.uuid} className="flex items-center justify-between rounded-xl bg-black/20 px-3 py-2 text-sm">
                    <span className="font-bold">
                      {a.player_name} <span className="text-xs font-normal text-white/50">({a.type})</span>
                    </span>
                    <span>{yen(a.balance)} {unit}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Link to="/shops" className="block text-white">
            <Card className="flex items-center justify-between !p-4 transition hover:-translate-y-0.5">
              <span>
                <b className="text-sm">マイショップ</b>
                <span className="block text-xs text-white/50">ショップの在庫・売上・売れ筋を見る</span>
              </span>
              <span className="text-xl text-white/60" aria-hidden="true">›</span>
            </Card>
          </Link>

          {linked.length === 0 && <LinkCard onLinked={reload} />}
        </div>

        <SendCard accounts={accounts} unit={unit} onSent={reload} />
      </div>
    </Shell>
  )
}

export function LinkCard({ onLinked }: { onLinked: () => unknown }) {
  const dialogs = useDialogs()
  const { user, site } = useSession()
  const [code, setCode] = useState('')
  // 開発用のテスト連携: テスト用プレイヤーを作って、コードを入力欄に入れる
  async function issueTest(type: 'java' | 'bedrock') {
    const { data } = await api('/api/admin/test-link', { json: { type } })
    if (!data.success) return void dialogs.alert('発行失敗: ' + data.error)
    setCode(data.code)
    await dialogs.alert(`テスト用プレイヤー「${data.player_name}」(${data.type})を作りました。コード ${data.code} を入力欄に入れました。「連携する」を押してください(${data.expires_in_minutes}分間有効)。`)
  }
  async function submit() {
    const { data } = await api('/api/auth/link', { json: { code } })
    if (data.success) {
      setCode('')
      await dialogs.alert(data.message)
      await onLinked()
    } else await dialogs.alert('連携失敗: ' + data.error)
  }
  return (
    <Card>
      <Notice tone="warn">マイクラアカウントが連携されていません</Notice>
      <p className="mt-3 text-xs text-white/80">
        ゲーム内で <code className="rounded bg-white/15 px-1.5 py-0.5 font-mono font-bold text-violet-200">{site.linkCommand}</code> を実行し、表示された6桁のコードを入力してください。
      </p>
      <div className="mt-3 flex gap-2">
        {/* min-w-0: 入力欄が縮めないと、ボタンが画面の外へ押し出される */}
        <div className="min-w-0 flex-1">
          <GlassInput
            className="w-full text-center font-mono tracking-widest"
            placeholder="000000"
            maxLength={6}
            inputMode="numeric"
            value={code}
            onValueChange={(v) => setCode(v.replace(/\D/g, ''))}
            clearable={false}
            aria-label="連携コード"
          />
        </div>
        <Btn variant="primary" className="shrink-0 whitespace-nowrap" onClick={submit} disabled={code.length !== 6}>連携する</Btn>
      </div>
      {user?.test_link && (
        <div className="mt-4 border-t border-white/10 pt-3" data-testid="test-link">
          <p className="mb-1 text-xs font-bold text-white/70">テスト連携(開発用・管理者のみ)</p>
          <p className="mb-2 text-[11px] text-white/50">Minecraft サーバーなしで試せます。テスト用のプレイヤー(残高10,000)を作り、連携コードを入力欄に入れます。</p>
          <div className="flex flex-wrap gap-2">
            <Btn size="sm" onClick={() => issueTest('java')}>Java 版で発行</Btn>
            <Btn size="sm" onClick={() => issueTest('bedrock')}>統合版で発行</Btn>
          </div>
        </div>
      )}
    </Card>
  )
}

function SendCard({ accounts, unit, onSent }: { accounts: Account[]; unit: string; onSent: () => unknown }) {
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const fromUuid = from ?? accounts[0]?.uuid ?? null
  const amountNum = Number(amount)
  const valid = Boolean(fromUuid) && to.trim() !== '' && Number.isInteger(amountNum) && amountNum > 0

  async function submit() {
    if (!valid || !fromUuid) {
      setNote({ ok: false, text: '送金先と金額を入力してください' })
      throw new Error('invalid')
    }
    const { data } = await api('/api/wallet/send', { json: { from_uuid: fromUuid, to_player: to.trim(), amount: amountNum } })
    if (!data.success) {
      setNote({ ok: false, text: '送金失敗: ' + data.error })
      throw new Error(data.error)
    }
    setNote({ ok: true, text: data.message })
    setTo('')
    setAmount('')
    await onSent()
  }

  return (
    <Card className="p-6">
      <Heading>お金を送る</Heading>
      {accounts.length === 0 ? (
        <Muted>先にマイクラアカウントを連携してください。</Muted>
      ) : (
        <div className="flex flex-col gap-4">
          <GlassSelect
            className="!w-full"
            label="送金元アカウント"
            placeholder="アカウントを選択"
            value={fromUuid}
            onValueChange={setFrom}
            options={accounts.map((a) => ({ value: a.uuid, label: `${a.player_name} (${a.type}) - ${yen(a.balance)} ${unit}` }))}
          />
          <Field label="送金先（プレイヤー名 または UUID）">
            <GlassInput placeholder="相手のIDを入力" value={to} onValueChange={setTo} clearLabel="入力を消す" />
          </Field>
          <Field label={`金額（${unit}）`}>
            <GlassInput placeholder="0" inputMode="numeric" value={amount} onValueChange={(v) => setAmount(v.replace(/\D/g, ''))} clearLabel="入力を消す" />
          </Field>
          <GlassSlideToConfirm pendingLabel="送金中" successLabel="送金しました" errorLabel="失敗しました" resetAfter={2500} fillClassName="bg-violet-500 text-white" onConfirm={submit}>
            {valid ? `スライドして ${yen(amountNum)} ${unit} を送金` : 'スライドして送金'}
          </GlassSlideToConfirm>
          {note && <p className={`text-xs ${note.ok ? 'text-emerald-300' : 'text-red-300'}`} role="status">{note.text}</p>}
        </div>
      )}
    </Card>
  )
}
