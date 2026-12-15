import { useCallback, useEffect, useState } from 'react'

import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { api, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { navigate } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Muted } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

export default function PetShop() {
  const { user, site, loading, reload } = useSession()
  const dialogs = useDialogs()
  const unit = site.currencyName
  const accounts = user?.accounts ?? []
  const [buyer, setBuyer] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<Json[] | null>(null)
  const buyerUuid = buyer ?? accounts[0]?.uuid ?? null

  const load = useCallback(async () => {
    const { res, data } = await api('/api/pets/catalog')
    if (!res.ok) {
      setCatalog([])
      return void dialogs.alert('カタログの取得に失敗しました: ' + (data.error || res.status))
    }
    setCatalog(data)
  }, [dialogs])

  useEffect(() => {
    if (loading || !user) return
    if (accounts.length === 0) {
      void dialogs.alert('マイクラアカウントが連携されていません。設定画面から連携してください').then(() => navigate('/settings'))
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.email])

  async function purchase(pet: Json) {
    if (!buyerUuid) return void dialogs.alert('購入元のアカウントを選択してください')
    if (!(await dialogs.confirm(`「${pet.display_name}」を${yen(pet.tame_cost)} ${unit}で購入しますか?`, { okLabel: '購入する' }))) return
    const { res, data } = await api('/api/pets/purchase', { json: { mob_type: pet.mob_type, buyer_uuid: buyerUuid } })
    if (!res.ok) return void dialogs.alert('購入に失敗しました: ' + (data.error || '購入に失敗しました'))
    await dialogs.alert(data.message || '購入しました')
    await Promise.all([load(), reload()])
  }

  return (
    <Shell title="ペットショップ">
      <Card>
        <GlassSelect
          className="!w-full"
          label="購入するアカウント"
          value={buyerUuid}
          onValueChange={setBuyer}
          options={accounts.map((a) => ({ value: a.uuid, label: `${a.player_name} (${yen(a.balance)} ${unit})` }))}
        />
      </Card>

      {catalog === null && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {catalog?.length === 0 && (
        <Card>
          <Empty>現在販売中のペットはありません</Empty>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {catalog?.map((p) => (
          <Card key={p.mob_type} className="flex flex-col gap-2 !p-4">
            <p className="truncate text-sm font-bold">{p.display_name}</p>
            <p className="text-sm font-black text-violet-200">{yen(p.tame_cost)} {unit}</p>
            <Btn variant="primary" size="sm" onClick={() => purchase(p)}>購入する</Btn>
          </Card>
        ))}
      </div>

      <Card className="text-xs leading-relaxed text-white/70">
        購入後、ゲーム内で <code className="rounded bg-white/15 px-1 text-violet-200">/cmob claim</code> を実行すると現在地にペットが受け取れます。
      </Card>
    </Shell>
  )
}
