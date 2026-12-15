import { useCallback, useEffect, useState } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Field, Heading, Modal, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

const BET: Record<string, { label: string; color: string; tone: 'green' | 'gray' | 'violet' | 'amber' }> = {
  WON: { label: '的中', color: 'text-emerald-300', tone: 'green' },
  LOST: { label: '不的中', color: 'text-white/40', tone: 'gray' },
  REFUNDED: { label: '払い戻し', color: 'text-sky-300', tone: 'violet' },
}
const BET_DEFAULT = { label: '受付中', color: 'text-violet-200', tone: 'amber' as const }

export default function Arena() {
  const { site, user } = useSession()
  const dialogs = useDialogs()
  const unit = site.currencyName
  const [events, setEvents] = useState<Json[] | null>(null)
  const [bets, setBets] = useState<Json[] | null>(null)
  const [target, setTarget] = useState<Json | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [e, b] = await Promise.all([api('/api/arena/events'), api('/api/arena/my-bets')])
    setEvents(e.res.ok && Array.isArray(e.data) ? e.data : [])
    setBets(b.res.ok && Array.isArray(b.data) ? b.data : [])
  }, [])
  useEffect(() => {
    if (user) void load()
  }, [user, load])

  function open(ev: Json) {
    setTarget(ev)
    setPick(null)
    setAmount('')
  }

  async function submit() {
    if (!target) return
    if (!pick) return void dialogs.alert('予想するプレイヤーを選択してください')
    if (!amount || Number(amount) <= 0) return void dialogs.alert('賭け金を正しく入力してください')
    setBusy(true)
    try {
      const { res, data } = await api(`/api/arena/events/${target.id}/bet`, { json: { predicted_uuid: pick, amount } })
      if (!res.ok) return void dialogs.alert(data.error || '賭けに失敗しました')
      setTarget(null)
      await dialogs.alert(data.message || '賭けました')
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title="アリーナ" wide>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <section>
          <Heading>受付中の対戦</Heading>
          {events?.length === 0 && (
            <Card>
              <Empty>現在受付中の対戦はありません</Empty>
            </Card>
          )}
          <div className="flex flex-col gap-3">
            {events?.map((ev) => (
              <Card key={ev.id} className="flex flex-col gap-2 !p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold">{ev.name}</p>
                    <p className="text-xs text-white/50">{(ev.participants as Json[]).map((p) => p.player_name).join(' vs ')}</p>
                  </div>
                  <Pill tone="violet">受付中</Pill>
                </div>
                <div className="flex justify-between text-xs text-white/60">
                  <span>優勝賞金: {yen(ev.prize_amount)} {unit}</span>
                  <span>賭け金プール: {yen(ev.bet_pool)} {unit}</span>
                </div>
                <Btn onClick={() => open(ev)}>この対戦に賭ける</Btn>
              </Card>
            ))}
          </div>
        </section>

        <section>
          <Heading>自分の賭け履歴</Heading>
          {bets?.length === 0 && (
            <Card>
              <Empty>賭け履歴がありません</Empty>
            </Card>
          )}
          <div className="flex flex-col gap-2">
            {bets?.map((b, i) => {
              const m = BET[b.status] ?? BET_DEFAULT
              const shown = b.status === 'WON' || b.status === 'REFUNDED' ? b.payout_amount : b.amount
              return (
                <Card key={b.id ?? i} className="flex items-center justify-between gap-3 !p-4">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span><Pill tone={m.tone}>{m.label}</Pill></span>
                    <span className="truncate text-sm font-bold">{b.event_name}</span>
                    <span className="text-[11px] text-white/50">予想: {b.predicted_player_name || '(不明)'} ・ {fmtDate(b.created_at)}</span>
                  </div>
                  <span className={`shrink-0 text-base font-black ${m.color}`}>{yen(shown)} {unit}</span>
                </Card>
              )
            })}
          </div>
        </section>
      </div>

      {target && (
        <Modal title="優勝者予想ベット" onClose={() => setTarget(null)}>
          <p className="mb-3 text-sm text-white/60">{target.name}</p>
          <div className="mb-4 flex flex-col gap-2">
            {(target.participants as Json[]).map((p) => (
              <button
                key={p.uuid}
                onClick={() => setPick(p.uuid)}
                className={`rounded-xl border px-3 py-2 text-left text-sm font-bold text-white transition ${pick === p.uuid ? 'border-violet-300 bg-violet-500/40' : 'border-white/20 bg-black/20 hover:bg-white/10'}`}
              >
                {p.player_name}
              </button>
            ))}
          </div>
          <Field label={`賭け金（${unit}）`}>
            <GlassInput inputMode="numeric" placeholder="例: 1000" value={amount} onValueChange={(v) => setAmount(v.replace(/\D/g, ''))} clearLabel="入力を消す" />
          </Field>
          <div className="mt-4">
            <Btn variant="primary" size="lg" disabled={busy} onClick={submit} className="w-full">賭ける</Btn>
          </div>
        </Modal>
      )}
    </Shell>
  )
}
