import { useCallback, useEffect, useState } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Field, Heading, NativeInput, Pill, Textarea } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'

const STATUS: Record<string, { label: string; tone: 'violet' | 'green' | 'gray' }> = {
  ACTIVE: { label: '受付中', tone: 'violet' },
  RESOLVED: { label: '終了', tone: 'green' },
}
const EMPTY = { name: '', world: '', x: '', y: '', z: '', radius: '', prize: '', participants: '', loadout: '' }

export default function ArenaAdmin() {
  const { user, site } = useSession()
  const dialogs = useDialogs()
  const unit = site.currencyName
  const [events, setEvents] = useState<Json[] | null>(null)
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof EMPTY, v: string) => setF((cur) => ({ ...cur, [k]: v }))

  const load = useCallback(async () => {
    const { res, data } = await api('/api/admin/arena/events')
    setEvents(res.ok && Array.isArray(data) ? data : [])
  }, [])
  useEffect(() => void (user?.is_admin && load()), [user?.is_admin, load])

  async function create() {
    const participants = f.participants.split(',').map((s) => s.trim()).filter(Boolean)
    if (!f.name.trim() || !f.world.trim() || !f.radius || participants.length < 2)
      return void dialogs.alert('イベント名・ワールド名・半径・2人以上の対戦プレイヤーを入力してください')
    setBusy(true)
    try {
      const { res, data } = await api('/api/admin/arena/events', {
        json: { name: f.name.trim(), world: f.world.trim(), x: f.x, y: f.y, z: f.z, radius: f.radius, prize_amount: f.prize || '0', participants, loadout: f.loadout },
      })
      if (!res.ok) return void dialogs.alert(data.error || 'イベント作成に失敗しました')
      await dialogs.alert('イベントを作成しました')
      setF(EMPTY)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function cancel(id: number) {
    if (!(await dialogs.confirm('このイベントをキャンセルし、ベットを全額返金しますか？', { okLabel: 'キャンセルする', danger: true }))) return
    const { res, data } = await api(`/api/admin/arena/events/${id}/cancel`, { method: 'POST' })
    if (!res.ok) return void dialogs.alert(data.error || 'キャンセルに失敗しました')
    await dialogs.alert(data.message || 'キャンセルしました')
    await load()
  }

  // 過去の試合の設定を作成フォームへ複写する(編集してから作成できる)
  function reuse(ev: Json) {
    setF({
      name: ev.name, world: ev.world, x: String(ev.center_x), y: String(ev.center_y), z: String(ev.center_z), radius: String(ev.radius),
      prize: String(ev.prize_amount), participants: (ev.participants as Json[]).map((p) => p.player_name).join(','), loadout: ev.loadout || '',
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <AdminShell title="アリーナ管理" wide>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <Card>
          <Heading>新規イベント作成</Heading>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void create() }}>
            <NativeInput placeholder="イベント名（例: 第1回闘技場大会）" value={f.name} onChange={(e) => set('name', e.target.value)} />
            <NativeInput placeholder="ワールド名（例: world）" value={f.world} onChange={(e) => set('world', e.target.value)} />
            <div className="grid grid-cols-3 gap-2">
              {(['x', 'y', 'z'] as const).map((k) => <NativeInput key={k} type="number" placeholder={k.toUpperCase()} value={f[k]} onChange={(e) => set(k, e.target.value)} />)}
            </div>
            <NativeInput type="number" min={1} placeholder="半径（ブロック）" value={f.radius} onChange={(e) => set('radius', e.target.value)} />
            <NativeInput type="number" min={0} placeholder="優勝賞金（0で賞金なし）" value={f.prize} onChange={(e) => set('prize', e.target.value)} />
            <NativeInput placeholder="対戦プレイヤー名をカンマ区切りで（例: Alice,Bob）" value={f.participants} onChange={(e) => set('participants', e.target.value)} />
            <Field label="初期装備（任意）。1行1アイテム、「アイテムID:個数」。防具・盾は自動で装備されます">
              <Textarea rows={5} className="font-mono" placeholder={'DIAMOND_SWORD:1\nDIAMOND_CHESTPLATE:1\nCOOKED_BEEF:16'} value={f.loadout} onChange={(e) => set('loadout', e.target.value)} />
            </Field>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>イベントを作成</Btn>
          </form>
        </Card>

        <section>
          <Heading>イベント一覧</Heading>
          {events?.length === 0 && <Card><Empty>イベントはまだありません</Empty></Card>}
          <div className="flex flex-col gap-3">
            {events?.map((ev) => {
              const st = STATUS[ev.status] ?? { label: 'キャンセル', tone: 'gray' as const }
              return (
                <Card key={ev.id} className="flex flex-col gap-2 !p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold">{ev.name}</p>
                      <p className="text-xs text-white/50">{(ev.participants as Json[]).map((p) => p.player_name).join(' vs ')}</p>
                      <p className="text-[10px] text-white/40">{ev.world} ({ev.center_x}, {ev.center_y}, {ev.center_z}) 半径{ev.radius}</p>
                    </div>
                    <Pill tone={st.tone}>{st.label}</Pill>
                  </div>
                  <div className="flex justify-between text-xs text-white/60">
                    <span>賞金: {yen(ev.prize_amount)} {unit}</span>
                    <span>{fmtDate(ev.created_at)}</span>
                  </div>
                  {ev.prize_status === 'PENDING' && <p className="text-xs text-red-300">賞金が未払いです。国庫に残高があれば、自動で支払います</p>}
                  {ev.loadout && <p className="text-[10px] text-white/40">初期装備: {String(ev.loadout).split('\n').join(', ')}</p>}
                  {ev.status === 'ACTIVE' && <Btn variant="danger" size="sm" onClick={() => cancel(ev.id)}>キャンセル（全額返金）</Btn>}
                  <Btn size="sm" onClick={() => reuse(ev)}>この試合設定を使いまわす</Btn>
                </Card>
              )
            })}
          </div>
        </section>
      </div>
    </AdminShell>
  )
}
