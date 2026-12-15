import { useEffect, useState } from 'react'

import { GlassTabs } from '@/components/liquid-glass'
import { api, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { editionLabel, isSoldOut, ITEM_TYPE_LABELS } from '@/lib/market'
import { Link, navigate } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Muted, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

const TYPES = ['all', 'world_data', 'skin', 'media', 'blueprint', 'tool'] as const
type Type = (typeof TYPES)[number]

export function Thumb({ src, type, className = '' }: { src?: string | null; type: string; className?: string }) {
  return (
    <div className={`flex items-center justify-center overflow-hidden bg-black/25 ${className}`}>
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <span className="text-3xl text-white/30">{ITEM_TYPE_LABELS[type]?.[0] ?? '?'}</span>}
    </div>
  )
}

export default function Marketplace() {
  const { site } = useSession()
  const dialogs = useDialogs()
  const [type, setType] = useState<Type>('all')
  const [items, setItems] = useState<Json[] | null>(null)

  useEffect(() => {
    setItems(null)
    void (async () => {
      const { res, data } = await api(`/api/marketplace/listings${type === 'all' ? '' : `?item_type=${encodeURIComponent(type)}`}`)
      if (!res.ok) {
        setItems([])
        return void dialogs.alert('出品一覧の取得に失敗しました: ' + (data.error || res.status))
      }
      setItems(data)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type])

  return (
    <Shell title="マーケット" auth={false} nav wide>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <GlassTabs<Type>
            aria-label="種類で絞り込む"
            size="md"
            value={type}
            onValueChange={setType}
            options={TYPES.map((t) => ({ value: t, label: t === 'all' ? 'すべて' : ITEM_TYPE_LABELS[t] }))}
          />
        </div>
        <div className="flex gap-2">
          <Btn size="sm" onClick={() => navigate('/my-collection')}>マイコレクション</Btn>
          <Btn size="sm" variant="primary" onClick={() => navigate('/marketplace-sell')}>出品する</Btn>
        </div>
      </div>

      {items === null && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {items?.length === 0 && (
        <Card>
          <Empty>出品がありません</Empty>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
        {items?.map((l) => {
          const sold = isSoldOut(l)
          return (
            <Link key={l.id} to={`/marketplace-item?id=${l.id}`} className="block text-white">
              <Card className="overflow-hidden !p-0 transition hover:-translate-y-0.5">
                <Thumb src={l.preview_image_path} type={l.item_type} className="aspect-square" />
                <div className="flex flex-col gap-1 p-3">
                  <span><Pill tone="violet">{ITEM_TYPE_LABELS[l.item_type] ?? l.item_type}</Pill></span>
                  <p className="truncate text-sm font-bold">{l.title}</p>
                  <p className="truncate text-[11px] text-white/50">出品者: {l.seller_name || '不明'}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-black text-violet-200">{yen(l.price)} {site.currencyName}</span>
                    <span className={`text-[11px] ${sold ? 'font-bold text-rose-300' : 'text-white/50'}`}>{sold ? '完売' : editionLabel(l)}</span>
                  </div>
                </div>
              </Card>
            </Link>
          )
        })}
      </div>
    </Shell>
  )
}
