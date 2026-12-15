import { useCallback, useEffect, useState } from 'react'

import { GlassTabs } from '@/components/liquid-glass'
import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Modal, Muted, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

type Tx = Json
type Filter = 'all' | 'received' | 'sent'

const dir = (d: string) =>
  d === 'in'
    ? { sign: '+', color: 'text-emerald-300', tone: 'green' as const, label: '受取' }
    : d === 'out'
      ? { sign: '-', color: 'text-rose-300', tone: 'red' as const, label: '送金' }
      : { sign: '', color: 'text-white/70', tone: 'gray' as const, label: '内部移動' }

const typeLabel = (tx: Tx, withItem = false) =>
  tx.type === 'transfer' ? '個人送金' : tx.type === 'build_reward' ? '建築ボーナス' : withItem ? `ショップ取引 (${tx.item_id})` : 'ショップ取引'

export default function History() {
  const { site } = useSession()
  const dialogs = useDialogs()
  const [filter, setFilter] = useState<Filter>('all')
  const [items, setItems] = useState<Tx[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [detail, setDetail] = useState<Tx | null>(null)

  const load = useCallback(
    async (f: Filter, p: number, reset: boolean) => {
      setLoading(true)
      try {
        const { res, data } = await api(`/api/wallet/history?type=${f}&page=${p}&limit=20`)
        if (!res.ok) throw new Error(data.error || '履歴の取得に失敗しました')
        setItems((cur) => (reset ? data.transactions : cur.concat(data.transactions)))
        setHasMore(Boolean(data.has_more))
        setPage(p + 1)
        setLoaded(true)
      } catch (e) {
        await dialogs.alert('履歴の取得に失敗しました: ' + (e as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [dialogs],
  )

  useEffect(() => {
    setItems([])
    setLoaded(false)
    void load(filter, 1, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter])

  const unit = site.currencyName
  return (
    <Shell title="取引履歴">
      <div className="flex justify-center">
        <GlassTabs<Filter>
          aria-label="履歴の絞り込み"
          size="md"
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: 'all', label: 'すべて' },
            { value: 'received', label: '入金' },
            { value: 'sent', label: '出金' },
          ]}
        />
      </div>

      {loaded && items.length === 0 && (
        <Card>
          <Empty>取引履歴がありません</Empty>
        </Card>
      )}

      <div className="flex flex-col gap-2">
        {items.map((tx) => {
          const m = dir(tx.direction)
          return (
            <button key={tx.id} className="w-full text-left text-white" onClick={() => setDetail(tx)}>
              <Card className="flex items-center justify-between gap-3 !p-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <span><Pill tone={m.tone}>{m.label}</Pill></span>
                  <span className="truncate text-sm font-bold">{tx.counterpart_name}</span>
                  <span className="text-[11px] text-white/50">{typeLabel(tx, true)} ・ {fmtDate(tx.timestamp)}</span>
                </div>
                <span className={`shrink-0 text-base font-black ${m.color}`}>{m.sign}{yen(tx.amount)} {unit}</span>
              </Card>
            </button>
          )
        })}
      </div>

      {loading && <Muted className="py-2 text-center">読み込み中...</Muted>}
      {hasMore && loaded && !loading && (
        <Btn onClick={() => load(filter, page, false)}>さらに読み込む</Btn>
      )}

      {detail && (
        <Modal title="取引の詳細" onClose={() => setDetail(null)}>
          <dl className="flex flex-col gap-3 text-sm">
            {[
              ['日時', fmtDate(detail.timestamp)],
              ['種別', typeLabel(detail)],
              ['相手', detail.counterpart_name],
              ['サーバー', detail.server_id],
              ...(detail.type === 'shop' ? [['アイテム', detail.item_id], ['税額', `${yen(detail.tax_amount)} ${unit}`]] : []),
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-white/50">{k}</dt>
                <dd className="break-all text-right font-bold">{v}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-white/15 pt-3">
              <dt className="font-bold text-white/70">金額</dt>
              <dd className={`text-lg font-black ${dir(detail.direction).color}`}>{dir(detail.direction).sign}{yen(detail.amount)} {unit}</dd>
            </div>
          </dl>
        </Modal>
      )}
    </Shell>
  )
}
