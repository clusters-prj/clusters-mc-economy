import { useCallback, useEffect, useState } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Heading, Muted, NativeInput, NativeSelect } from '@/ui/ui'
import { BarChart, DaysTabs, RankBars, Stat } from '@/ui/BarChart'
import { AdminShell } from '@/ui/Shell'

const EMPTY = { q: '', server_id: '', stock: '', sort: 'revenue' }

/** 政府(管理者): 全ショップを、絞り込み・並べ替えして見る。全体の統計つき */
export default function AdminShops() {
  const { user, site } = useSession()
  const unit = site.currencyName
  const admin = Boolean(user?.is_admin)
  const [days, setDays] = useState(30)
  const [stats, setStats] = useState<Json | null>(null)
  const [f, setF] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [page, setPage] = useState(1)
  const [list, setList] = useState<Json | null>(null)

  const query = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ days: String(days) })
    Object.entries(applied).forEach(([k, v]) => v.trim() && p.set(k, v.trim()))
    Object.entries(extra).forEach(([k, v]) => p.set(k, v))
    return p.toString()
  }
  const loadStats = useCallback(async () => {
    const { res, data } = await api(`/api/admin/shops/stats?days=${days}`)
    if (res.ok) setStats(data)
  }, [days])
  const loadList = useCallback(async () => {
    const { res, data } = await api(`/api/admin/shops?${query({ page: String(page) })}`)
    if (res.ok) setList(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, applied, page])
  useEffect(() => void (admin && loadStats()), [admin, loadStats])
  useEffect(() => void (admin && loadList()), [admin, loadList])

  const pages = list ? Math.max(1, Math.ceil(list.total / list.page_size)) : 1
  const s = stats?.summary

  return (
    <AdminShell title="ショップ">
      <div className="flex items-center justify-between gap-3">
        <DaysTabs days={days} onChange={(d) => { setDays(d); setPage(1) }} />
        <Muted>全オーナー・全サーバーの合計です</Muted>
      </div>

      {stats && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
            <Stat label="ショップ数" value={`${stats.shops} 店`} sub={`オーナー ${stats.owners} 人`} />
            <Stat label="在庫なし" value={`${stats.out_of_stock} 店`} tone={stats.out_of_stock ? 'bad' : undefined} />
            <Stat label="在庫の総額" value={`${yen(stats.stock_value)} ${unit}`} />
            <Stat label={`売上（${days}日）`} value={`${yen(s.revenue)} ${unit}`} sub={`${s.sales} 回 ・ ${yen(s.qty)} 個`} />
            <Stat label="税収（ショップ）" value={`${yen(s.tax)} ${unit}`} sub="政府に入った分" />
            <Stat label="オーナーの手取り" value={`${yen(s.net)} ${unit}`} tone="good" />
          </div>

          <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
            <Card>
              <Heading>売上の推移（全体）</Heading>
              <p className="mb-2 flex gap-3 text-[11px] text-white/60">
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-violet-400" />売上</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-400" />オーナーの手取り</span>
              </p>
              <BarChart series={stats.daily} a={{ key: 'revenue', label: '売上', color: '#a78bfa' }} b={{ key: 'net', label: '手取り', color: '#34d399' }} unit={unit} />
              <h3 className="mb-2 mt-4 text-xs font-bold text-white/60">サーバー別</h3>
              <ul className="divide-y divide-white/10 text-xs">
                {stats.servers.map((sv: Json) => (
                  <li key={sv.server} className="flex justify-between gap-2 py-1.5">
                    <span><b>{sv.server}</b> <span className="text-white/50">{sv.shops} 店{sv.out_of_stock ? `（在庫なし ${sv.out_of_stock}）` : ''}</span></span>
                    <span className="text-white/70">{sv.sales} 回 ・ {yen(sv.revenue)} {unit}</span>
                  </li>
                ))}
              </ul>
            </Card>

            <div className="flex flex-col gap-5">
              <Card>
                <Heading>売れ筋アイテム</Heading>
                {stats.top_items.length === 0 ? <Muted>この期間の販売はありません</Muted> : (
                  <RankBars unit={unit} rows={stats.top_items.map((i: Json) => ({ name: i.item, revenue: i.revenue, sub: `${yen(i.qty)} 個` }))} />
                )}
              </Card>
              <Card>
                <Heading>売上の多いオーナー</Heading>
                {stats.top_owners.length === 0 ? <Muted>この期間の販売はありません</Muted> : (
                  <RankBars unit={unit} rows={stats.top_owners.map((o: Json) => ({ name: o.name, revenue: o.revenue, sub: `${o.sales} 回` }))} />
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      <Card>
        <Heading right={<a className="text-xs font-bold text-violet-300 hover:underline" href={`/api/admin/shops/export.csv?${query()}`}>CSVでダウンロード</a>}>全ショップ</Heading>
        <form className="grid grid-cols-2 gap-2 text-xs md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f) }}>
          <NativeInput type="search" className="col-span-2 md:col-span-1" placeholder="オーナー・アイテム・UUID" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <NativeSelect value={f.server_id} onChange={(e) => setF({ ...f, server_id: e.target.value })} aria-label="サーバー">
            <option value="">全サーバー</option>{list?.servers.map((sv: string) => <option key={sv}>{sv}</option>)}
          </NativeSelect>
          <NativeSelect value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} aria-label="在庫">
            <option value="">在庫すべて</option><option value="out">在庫なしのみ</option>
          </NativeSelect>
          <NativeSelect value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} aria-label="並べ替え">
            <option value="revenue">売上が多い順</option><option value="sales">販売回数順</option><option value="stock">在庫が少ない順</option>
            <option value="price">価格が高い順</option><option value="item">アイテム順</option><option value="owner">オーナー順</option>
          </NativeSelect>
          <span className="flex gap-2">
            <Btn type="submit" variant="primary" size="sm" className="flex-1">絞り込む</Btn>
            <Btn type="button" size="sm" onClick={() => { setF(EMPTY); setApplied(EMPTY); setPage(1) }}>解除</Btn>
          </span>
        </form>
        {list && <p className="mt-3 text-xs text-white/60">{Number(list.total).toLocaleString()} 店 ・ オーナー {list.owners} 人 ・ 在庫なし {list.out_of_stock} 店 ・ 在庫の総額 {yen(list.stock_value)} {unit}</p>}
        {list?.shops.length === 0 && <Empty>該当するショップはありません</Empty>}
        <ul className="mt-1 divide-y divide-white/10 text-xs">
          {list?.shops.map((sh: Json) => (
            <li key={`${sh.npc_uuid}-${sh.server_id}`} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 py-2.5">
              <span className="min-w-0">
                <b className="text-sm">{sh.item_material}</b>
                <span className="ml-2 text-white/50">{sh.server_id}</span>
                <button className="ml-2 font-bold text-violet-300 hover:underline" onClick={() => { const z = { ...f, q: sh.owner_name }; setF(z); setApplied(z); setPage(1) }}>{sh.owner_name}</button>
              </span>
              <span className="text-right"><b>{yen(sh.price)} {unit}</b> <span className="text-white/40">/ 個</span></span>
              <span className="text-white/50">
                {sh.stock <= 0 ? <b className="text-rose-300">在庫なし</b> : <>在庫 {sh.stock}</>} ・ {days}日で {sh.sales} 回 ・ {yen(sh.qty)} 個{sh.last_sale ? ` ・ 最終 ${fmtDate(sh.last_sale)}` : ''}
              </span>
              <span className="text-right font-bold text-violet-200">{yen(sh.revenue)} {unit}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between text-xs">
          <Btn size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← 前へ</Btn>
          <span className="text-white/50">{page} / {pages}</span>
          <Btn size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>次へ →</Btn>
        </div>
        <Muted className="mt-3 leading-relaxed">ショップごとの売上は、オーナー・アイテム・サーバーが同じ販売をまとめて数えています。上の合計は重複せずに数えています。オーナー名を押すと、そのオーナーで絞り込みます。</Muted>
      </Card>
    </AdminShell>
  )
}
