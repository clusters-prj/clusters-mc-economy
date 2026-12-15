import { useCallback, useEffect, useState } from 'react'

import { api, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { ITEM_TYPE_LABELS } from '@/lib/market'
import { Link, navigate } from '@/lib/router'
import { Btn, Card, Empty, Muted, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'
import { Thumb } from './Marketplace'

export default function MyCollection() {
  const dialogs = useDialogs()
  const [items, setItems] = useState<Json[] | null>(null)

  const load = useCallback(async () => {
    const { res, data } = await api('/api/marketplace/my-collection')
    if (!res.ok) {
      setItems([])
      return void dialogs.alert('コレクションの取得に失敗しました: ' + (data.error || res.status))
    }
    setItems(data)
  }, [dialogs])
  useEffect(() => void load(), [load])

  async function skin(nftId: number, use: boolean) {
    const { res, data } = await api(`/api/marketplace/nfts/${nftId}/${use ? 'use' : 'unuse'}`, { method: 'POST' })
    if (!res.ok) return void dialogs.alert(`スキンの${use ? '使用設定' : '解除'}に失敗しました: ` + (data.error || ''))
    await load()
  }

  return (
    <Shell title="マイコレクション" back="/marketplace" wide>
      {items === null && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {items?.length === 0 && (
        <Card>
          <Empty>
            まだ何も持っていません。
            <br />
            <Link to="/marketplace" className="font-bold text-violet-300 underline">マーケットを見る</Link>
          </Empty>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-5">
        {items?.map((n) => (
          <Card key={n.nft_id} className="overflow-hidden !p-0">
            <Thumb src={n.preview_image_path} type={n.item_type} className="aspect-square" />
            <div className="flex flex-col gap-1.5 p-3">
              <span><Pill tone="violet">{ITEM_TYPE_LABELS[n.item_type] ?? n.item_type}</Pill></span>
              <p className="truncate text-sm font-bold">{n.title}</p>
              <p className="text-[11px] text-white/50">#{n.serial_number}{n.edition_type === 'limited' ? ` / ${n.max_editions}` : ''}</p>
              {n.item_type === 'blueprint' && (
                <>
                  <p className="text-[11px] text-white/60">
                    設計図ID: <b className="font-mono">{n.listing_id}</b>（ゲーム内で <code className="text-violet-200">/cmob build {n.listing_id}</code>）
                  </p>
                  <a href={`/marketplace-preview?listingId=${n.listing_id}`} target="_blank" rel="noopener" className="rounded-xl border border-white/20 py-2 text-center text-xs font-bold text-white">プレビュー</a>
                </>
              )}
              {n.item_type === 'tool' && <p className="text-[11px] text-white/60">ゲーム内で <code className="text-violet-200">/tools</code> を実行するとアイテム一覧から受け取れます</p>}
              {n.item_type !== 'tool' && (
                <a href={`/api/marketplace/nfts/${n.nft_id}/download`} target="_blank" rel="noopener" className="mt-1 rounded-xl bg-violet-500 py-2 text-center text-xs font-bold text-white">開く / ダウンロード</a>
              )}
              <Btn size="sm" onClick={() => navigate(`/marketplace-certificate?nft_id=${n.nft_id}`)}>証明書を見る</Btn>
              {n.item_type === 'skin' &&
                (n.is_active_skin ? (
                  <Btn size="sm" variant="primary" onClick={() => skin(n.nft_id, false)}>使用中（押すと元に戻す）</Btn>
                ) : (
                  <Btn size="sm" onClick={() => skin(n.nft_id, true)}>このスキンを使用する</Btn>
                ))}
            </div>
          </Card>
        ))}
      </div>
    </Shell>
  )
}
