import { useEffect, useState } from 'react'

import { api, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { ITEM_TYPE_LABELS_LONG } from '@/lib/market'
import { Link, navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Card, Muted } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

export default function MarketplaceCertificate() {
  const { search } = useLocation()
  const nftId = search.get('nft_id')
  const { user } = useSession()
  const dialogs = useDialogs()
  const [cert, setCert] = useState<Json | null>(null)

  useEffect(() => {
    if (!user) return
    if (!nftId) {
      void dialogs.alert('アイテムが指定されていません')
      navigate('/my-collection', { replace: true })
      return
    }
    void (async () => {
      const { res, data } = await api(`/api/marketplace/nfts/${nftId}/certificate`)
      if (!res.ok) return void dialogs.alert('証明書の取得に失敗しました: ' + (data.error || res.status))
      setCert(data)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nftId, user])

  const edition = !cert
    ? ''
    : cert.edition_type === 'unique'
      ? '1点物'
      : cert.edition_type === 'limited'
        ? `#${cert.serial_number} / ${cert.max_editions}`
        : `#${cert.serial_number}（無制限発行）`

  return (
    <Shell title="購入証明書" back="/my-collection">
      {!cert && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {cert && (
        <>
          <Card className="flex flex-col gap-4 p-6">
            <div>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold">{ITEM_TYPE_LABELS_LONG[cert.item_type] ?? cert.item_type}</span>
              <h2 className="mt-2 break-words text-lg font-black">{cert.title}</h2>
              <p className="mt-1 text-xs text-white/70">{edition}</p>
              <p className="text-xs text-white/70">所有者: {cert.owner_name || '不明'}</p>
            </div>
            <div className="rounded-2xl bg-black/25 p-4 text-center">
              <p className="text-[11px] text-white/60">本日 ({cert.date}) の確認コード</p>
              <p className="mt-1 font-mono text-4xl font-black tracking-[0.2em]">{cert.code}</p>
              <p className="mt-2 text-[11px] text-white/60">
                このコードは日本時間で日付が変わると無効になります。古いスクリーンショットは確認ページで無効と判定されます。
              </p>
            </div>
          </Card>
          <Card className="space-y-2 text-xs text-white/70">
            <p className="font-bold text-white">この証明書の確認方法</p>
            <p>
              <Link to="/marketplace-verify" className="font-bold text-violet-300 underline">証明書を確認するページ</Link>
              で、NFT ID「<b className="font-mono text-white">{cert.nft_id}</b>」と上のコードを入力すると、本物かどうか誰でも確認できます。
            </p>
          </Card>
        </>
      )}
    </Shell>
  )
}
