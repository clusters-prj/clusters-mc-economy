import { useEffect, useState } from 'react'

import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { api, yen, type Account, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { editionLabel, isSoldOut, ITEM_TYPE_LABELS_LONG } from '@/lib/market'
import { navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Heading, Muted, Pill } from '@/ui/ui'
import { Shell } from '@/ui/Shell'
import { Thumb } from './Marketplace'

export default function MarketplaceItem() {
  const { search } = useLocation()
  const id = search.get('id')
  const { user, site, loading, reload } = useSession()
  const dialogs = useDialogs()
  const [item, setItem] = useState<Json | null>(null)
  const [buyer, setBuyer] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!id) {
      void dialogs.alert('アイテムが指定されていません')
      navigate('/marketplace', { replace: true })
      return
    }
    void (async () => {
      const { res, data } = await api(`/api/marketplace/listings/${id}`)
      if (!res.ok) return void dialogs.alert('アイテム情報の取得に失敗しました: ' + (data.error || res.status))
      setItem(data)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const accounts: Account[] = [...(user?.accounts ?? []), ...(user?.corporate_accounts ?? [])]
  const buyerUuid = buyer ?? accounts[0]?.uuid ?? null
  const sold = item ? isSoldOut(item) : false

  async function purchase() {
    if (!item || !buyerUuid) return
    if (!(await dialogs.confirm(`「${item.title}」を購入します。よろしいですか？`, { okLabel: '購入する' }))) return
    setBusy(true)
    try {
      const { data } = await api(`/api/marketplace/listings/${id}/purchase`, { json: { buyer_uuid: buyerUuid } })
      if (data.success) {
        await dialogs.alert(data.message)
        await reload()
        navigate('/my-collection')
      } else await dialogs.alert('購入失敗: ' + data.error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title="アイテム詳細" back="/marketplace" auth={false} nav>
      {!item && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {item && (
        <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
          <Card className="overflow-hidden !p-0">
            <Thumb src={item.preview_image_path} type={item.item_type} className="aspect-video" />
            <div className="flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Pill tone="violet">{ITEM_TYPE_LABELS_LONG[item.item_type] ?? item.item_type}</Pill>
                  <h2 className="mt-1 break-words text-lg font-black">{item.title}</h2>
                </div>
                <span className="whitespace-nowrap text-xl font-black text-violet-200">{yen(item.price)} {site.currencyName}</span>
              </div>
              {item.description && <p className="whitespace-pre-wrap break-words text-sm text-white/80">{item.description}</p>}
              {item.item_type === 'blueprint' && (
                <Btn size="sm" onClick={() => window.open(`/marketplace-preview?listingId=${id}`, '_blank', 'noopener')}>設計図をプレビュー</Btn>
              )}
              <div className="flex justify-between border-t border-white/10 pt-3 text-xs text-white/50">
                <span>出品者: <b className="text-white/80">{item.seller_name || '不明'}</b></span>
                <b className={sold ? 'text-rose-300' : 'text-white/80'}>{sold ? '完売' : editionLabel(item, '無制限発行')}</b>
              </div>
            </div>
          </Card>

          <div className="flex flex-col gap-5">
            <Card>
              <Heading>購入</Heading>
              {loading ? null : !user ? (
                <div className="flex flex-col gap-3">
                  <Muted>購入するにはログインが必要です。</Muted>
                  <Btn variant="primary" size="lg" onClick={() => navigate('/login')}>ログインして購入する</Btn>
                </div>
              ) : accounts.length === 0 ? (
                <Muted>連携済みのアカウントがありません。先にマイクラアカウントを連携してください。</Muted>
              ) : (
                <div className="flex flex-col gap-3">
                  <GlassSelect
                    className="!w-full"
                    label="購入元アカウント"
                    value={buyerUuid}
                    onValueChange={setBuyer}
                    options={accounts.map((a) => ({ value: a.uuid, label: `${a.player_name} (${a.type}) - ${yen(a.balance)} ${site.currencyName}` }))}
                  />
                  <Btn variant="primary" size="lg" disabled={sold || busy} onClick={purchase}>{sold ? '完売しました' : '購入する'}</Btn>
                </div>
              )}
            </Card>

            <Card>
              <Heading>発行済みエディション</Heading>
              {(item.editions ?? []).length === 0 ? (
                <Muted>まだ誰も購入していません。</Muted>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(item.editions as Json[]).map((e) => (
                    <li key={e.serial_number} className="flex justify-between rounded-xl bg-black/20 px-3 py-2 text-xs">
                      <b>#{e.serial_number}</b>
                      <span className="text-white/60">{e.owner_name || '不明'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </Shell>
  )
}
