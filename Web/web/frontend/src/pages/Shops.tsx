import { useCallback, useEffect, useMemo, useState } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { navigate } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Heading, Muted, Pill } from '@/ui/ui'
import { BarChart, DaysTabs, RankBars, Stat } from '@/ui/BarChart'
import { Shell } from '@/ui/Shell'

type Sort = 'revenue' | 'stock' | 'item'

/** 自分のショップ(連携アカウント・法人口座のぶん)。売上は期間ごと。 */
export default function Shops() {
  const { user, site } = useSession()
  const unit = site.currencyName
  const [days, setDays] = useState(30)
  const [data, setData] = useState<Json | null>(null)
  const [sort, setSort] = useState<Sort>('revenue')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { res, data: d } = await api(`/api/shops/mine?days=${days}`)
    if (!res.ok) return setError(d.error || 'ショップ情報の取得に失敗しました')
    setError('')
    setData(d)
  }, [days])
  useEffect(() => void (user && load()), [user, load])

  const shops: Json[] = useMemo(() => {
    const list = [...(data?.shops ?? [])]
    if (sort === 'revenue') list.sort((a, b) => Number(b.revenue) - Number(a.revenue) || a.item_material.localeCompare(b.item_material))
    else if (sort === 'stock') list.sort((a, b) => a.stock - b.stock)
    else list.sort((a, b) => a.item_material.localeCompare(b.item_material))
    return list
  }, [data, sort])
  const multiOwner = (data?.accounts?.length ?? 0) > 1
  const s = data?.summary

  return (
    <Shell title="ショップ" back="/main" wide>
      <div className="flex items-center justify-between gap-3">
        <DaysTabs days={days} onChange={setDays} />
        {user?.is_admin && <Btn size="sm" onClick={() => navigate('/admin/shops')}>全体を見る（政府）</Btn>}
      </div>
      {error && <p className="rounded-xl bg-rose-500/25 px-3 py-2 text-xs text-rose-100">{error}</p>}
      {!data && !error && <Muted className="py-6 text-center">読み込み中...</Muted>}

      {data && data.shop_count === 0 && (
        <Card>
          <Empty>
            ショップがありません。
            <br />
            ゲーム内でショップ（NPC）を作ると、ここに出ます。
          </Empty>
        </Card>
      )}

      {data && data.shop_count > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="ショップ数" value={`${data.shop_count} 店`} sub={data.out_of_stock ? `在庫なし ${data.out_of_stock} 店` : '在庫切れなし'} tone={data.out_of_stock ? 'bad' : undefined} />
            <Stat label={`売上（${days}日）`} value={`${yen(s.revenue)} ${unit}`} sub={`${s.sales} 回 ・ ${yen(s.qty)} 個`} />
            <Stat label="手取り" value={`${yen(s.net)} ${unit}`} tone="good" />
            <Stat label="納めた税" value={`${yen(s.tax)} ${unit}`} />
            <Stat label="在庫の総額" value={`${yen(data.stock_value)} ${unit}`} sub="価格 × 在庫" />
          </div>

          <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
            <Card>
              <Heading>売上の推移</Heading>
              <p className="mb-2 flex gap-3 text-[11px] text-white/60">
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-violet-400" />売上</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-400" />手取り</span>
              </p>
              <BarChart series={data.daily} a={{ key: 'revenue', label: '売上', color: '#a78bfa' }} b={{ key: 'net', label: '手取り', color: '#34d399' }} unit={unit} />
              <h3 className="mb-2 mt-4 text-xs font-bold text-white/60">売れ筋（売上順）</h3>
              {data.top_items.length === 0 ? <Muted>この期間の販売はありません</Muted> : (
                <RankBars unit={unit} rows={data.top_items.map((i: Json) => ({ name: i.item, revenue: i.revenue, sub: `${yen(i.qty)} 個` }))} />
              )}
            </Card>

            <Card>
              <Heading>直近の販売</Heading>
              {data.recent.length === 0 ? <Muted>まだ販売がありません</Muted> : (
                <ul className="divide-y divide-white/10 text-xs">
                  {data.recent.map((r: Json) => (
                    <li key={r.id} className="flex justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <b>{r.item_id}</b> <span className="text-white/50">× {r.amount}</span>
                        <span className="block text-[10px] text-white/40">{fmtDate(r.timestamp)} ・ {r.server_id} ・ 購入: {r.buyer_name || '不明'}{multiOwner ? ` ・ 店主: ${r.owner_name}` : ''}</span>
                      </span>
                      <span className="shrink-0 text-right"><b>{yen(r.price_total)} {unit}</b><span className="block text-[10px] text-emerald-300">手取り {yen(r.net_profit)}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card>
            <Heading right={
              <select aria-label="並べ替え" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-white/20 bg-black/25 px-2 py-1 text-xs text-white [&>option]:text-black">
                <option value="revenue">売上が多い順</option><option value="stock">在庫が少ない順</option><option value="item">アイテム順</option>
              </select>
            }>
              ショップ一覧
            </Heading>
            <ul className="grid gap-3 md:grid-cols-2">
              {shops.map((sh) => (
                <li key={`${sh.npc_uuid}-${sh.server_id}`} className="rounded-xl bg-black/20 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black">{sh.item_material}</p>
                      <p className="text-[11px] text-white/50">{sh.server_id}{multiOwner ? ` ・ ${sh.owner_name}` : ''}</p>
                    </div>
                    <span className="shrink-0 text-right text-sm font-black text-violet-200">{yen(sh.price)} {unit}<span className="block text-[10px] font-normal text-white/40">1個あたり</span></span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                    {sh.stock <= 0 ? <Pill tone="red">在庫なし</Pill> : sh.stock < 10 ? <Pill tone="amber">在庫 {sh.stock}</Pill> : <Pill tone="gray">在庫 {sh.stock}</Pill>}
                    <span className="text-white/60">{days}日で {sh.sales} 回 ・ {yen(sh.qty)} 個 ・ 売上 {yen(sh.revenue)} {unit}</span>
                  </div>
                  {sh.last_sale && <p className="mt-1 text-[10px] text-white/40">最終販売 {fmtDate(sh.last_sale)}</p>}
                </li>
              ))}
            </ul>
            <Muted className="mt-3 leading-relaxed">
              ショップごとの売上は、オーナー・アイテム・サーバーが同じ販売をまとめて数えています（同じアイテムの店を同じサーバーに複数持っていると、同じ数字になります）。上の合計は重複せずに数えています。
            </Muted>
          </Card>
        </>
      )}
    </Shell>
  )
}
