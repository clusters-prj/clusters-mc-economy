import { useCallback, useEffect, useMemo, useState } from 'react'

import { GlassButton, GlassCard, GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { fetchCurrencyName, fetchMe, sendMoney, yen, type Account, type Me } from './api'

const NAV = [
  { value: 'home', label: 'ホーム', href: '/main' },
  { value: 'history', label: '履歴', href: '/history' },
  { value: 'market', label: 'マーケット', href: '/marketplace' },
  { value: 'pet', label: 'ペット', href: '/pet-shop' },
  { value: 'arena', label: 'アリーナ', href: '/arena' },
] as const
type NavValue = (typeof NAV)[number]['value']

export function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [unit, setUnit] = useState('円')
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    try {
      const user = await fetchMe()
      if (!user) {
        window.location.href = '/login'
        return
      }
      setMe(user)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void reload()
    void fetchCurrencyName().then(setUnit)
  }, [reload])

  const linked = me?.accounts ?? []
  const accounts: Account[] = useMemo(() => [...linked, ...(me?.corporate_accounts ?? [])], [me, linked])
  const total = accounts.reduce((sum, a) => sum + Number(a.balance), 0)

  return (
    <div className="relative min-h-dvh text-white">
      <div className="sky" aria-hidden="true" />

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-col gap-5 px-4 pt-6 pb-32 md:max-w-3xl md:grid md:grid-cols-2 md:items-start">
        <header className="flex items-center justify-between md:col-span-2">
          <h1 className="flex items-center gap-2 text-xl font-black tracking-tight">
            <span className="rounded-lg bg-violet-500 px-2 py-0.5 text-white shadow-lg shadow-violet-900/50">MC</span>
            ペイ
          </h1>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold text-white shadow ${linked.length > 0 ? 'bg-emerald-500/90' : 'bg-amber-500/90'}`}
            >
              {linked.length > 0 ? '連携済み' : '未連携'}
            </span>
            {me?.is_admin && (
              <GlassButton size="sm" pull={false} onClick={() => { window.location.href = '/admin' }}>
                管理
              </GlassButton>
            )}
            <GlassButton size="sm" pull={false} onClick={() => { window.location.href = '/settings' }}>
              設定
            </GlassButton>
          </div>
        </header>

        {error && <p className="rounded-xl bg-red-500/30 p-3 text-sm md:col-span-2">{error}</p>}

        <section className="flex flex-col gap-5">
          <GlassCard className="w-full p-6">
            <p className="text-xs font-medium text-neutral-500 dark:text-white/70">現在の総残高</p>
            <p className="mt-1 text-4xl font-black tracking-tight text-neutral-900 dark:text-white">
              {me ? yen(total) : '—'} <span className="text-lg font-bold">{unit}</span>
            </p>
            <p className="mt-4 text-xs text-neutral-500 dark:text-white/60">マイクラアカウント</p>
            <p className="text-sm font-bold text-neutral-900 dark:text-white">
              {linked.length > 0 ? linked[0].player_name + (linked.length > 1 ? ` 他${linked.length - 1}件` : '') : '未連携のプレイヤー'}
            </p>
          </GlassCard>

          {accounts.length > 1 && (
            <GlassCard className="w-full p-5">
              <p className="mb-3 text-xs font-bold text-neutral-500 dark:text-white/70">連携中のアカウント一覧</p>
              <ul className="flex flex-col gap-2">
                {accounts.map((a) => (
                  <li key={a.uuid} className="flex items-center justify-between rounded-xl bg-black/10 px-3 py-2 text-sm">
                    <span className="font-bold">
                      {a.player_name} <span className="text-xs font-normal opacity-60">({a.type})</span>
                    </span>
                    <span>{yen(a.balance)} {unit}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>
          )}
        </section>

        <SendCard accounts={accounts} unit={unit} onSent={reload} />
      </main>

      <p className="relative z-10 pb-28 text-center text-xs text-white/50">
        <a className="underline" href="/main?classic=1">従来の表示で開く</a>
      </p>

      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="主要ナビゲーション">
        <GlassTabs<NavValue>
          aria-label="主要ナビゲーション"
          size="md"
          value="home"
          onValueChange={(v) => {
            const target = NAV.find((n) => n.value === v)
            if (target && target.value !== 'home') window.location.href = target.href
          }}
          options={NAV.map((n) => ({ value: n.value, label: n.label }))}
        />
      </nav>
    </div>
  )
}

function SendCard({ accounts, unit, onSent }: { accounts: Account[]; unit: string; onSent: () => void | Promise<void> }) {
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
    try {
      const message = await sendMoney({ from_uuid: fromUuid, to_player: to.trim(), amount: amountNum })
      setNote({ ok: true, text: message })
      setTo('')
      setAmount('')
      await onSent()
    } catch (e) {
      setNote({ ok: false, text: '送金失敗: ' + (e as Error).message })
      throw e
    }
  }

  return (
    <GlassCard className="w-full p-6">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-black text-neutral-900 dark:text-white">
        <span className="h-4 w-1 rounded bg-violet-400" />
        お金を送る
      </h2>
      <div className="flex flex-col gap-4">
        <GlassSelect
          className="!w-full"
          label="送金元アカウント"
          placeholder="アカウントを選択"
          value={fromUuid}
          onValueChange={setFrom}
          options={accounts.map((a) => ({ value: a.uuid, label: `${a.player_name} (${a.type}) - ${yen(a.balance)} ${unit}` }))}
        />
        <label className="flex flex-col gap-2 text-sm font-medium text-neutral-900 dark:text-white">
          送金先（プレイヤー名 または UUID）
          <GlassInput placeholder="相手のIDを入力" value={to} onValueChange={setTo} clearLabel="入力を消す" />
        </label>
        <label className="flex flex-col gap-2 text-sm font-medium text-neutral-900 dark:text-white">
          金額（{unit}）
          <GlassInput placeholder="0" inputMode="numeric" value={amount} onValueChange={(v) => setAmount(v.replace(/[^\d]/g, ''))} clearLabel="入力を消す" />
        </label>
        <GlassSlideToConfirm
          pendingLabel="送金中"
          successLabel="送金しました"
          errorLabel="失敗しました"
          resetAfter={2500}
          fillClassName="bg-violet-500 text-white"
          onConfirm={submit}
        >
          {valid ? `スライドして ${yen(amountNum)} ${unit} を送金` : 'スライドして送金'}
        </GlassSlideToConfirm>
        {note && (
          <p className={`text-xs ${note.ok ? 'text-emerald-300' : 'text-red-300'}`} role="status">
            {note.text}
          </p>
        )}
      </div>
    </GlassCard>
  )
}
