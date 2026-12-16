import { useEffect, useState } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { Link } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Card, Heading, Muted } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'

const MENU = [
  { to: '/admin/government', title: '政府', desc: '残高・収支グラフ・台帳・入出金と給付' },
  { to: '/admin/shops', title: 'ショップ', desc: '全ショップ・売上・在庫・全体の統計' },
  { to: '/arena-admin', title: 'アリーナ', desc: '対戦イベントの作成・キャンセル' },
  { to: '/build-admin', title: '建築量集計', desc: 'CoreProtect の建築量を照会・付与実績' },
  { to: '/tool-admin', title: 'ツールカタログ', desc: '便利アイテムの一覧・登録' },
  { to: '/admin/settings', title: '設定', desc: '税率・通貨・ボーナス・メッセージなど全設定' },
]

export default function Admin() {
  const { user, site } = useSession()
  const unit = site.currencyName
  const [sum, setSum] = useState<Json | null>(null)
  const [ledger, setLedger] = useState<Json[] | null>(null)

  useEffect(() => {
    if (!user?.is_admin) return
    void (async () => {
      const [s, l] = await Promise.all([api('/api/admin/economy/summary'), api('/api/admin/government/ledger')])
      if (s.res.ok) setSum(s.data)
      setLedger(l.res.ok && Array.isArray(l.data) ? l.data.slice(0, 20) : [])
    })()
  }, [user?.is_admin])

  return (
    <AdminShell title="管理トップ">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {MENU.map((m) => (
          <Link key={m.to} to={m.to} className="block text-white">
            <Card className="h-full !p-4 transition hover:-translate-y-0.5">
              <p className="text-sm font-black">{m.title}</p>
              <p className="mt-1 text-xs text-white/50">{m.desc}</p>
            </Card>
          </Link>
        ))}
        <a href="/api-docs" className="block text-white">
          <Card className="h-full !p-4 transition hover:-translate-y-0.5">
            <p className="text-sm font-black">API仕様書</p>
            <p className="mt-1 text-xs text-white/50">外部連携API (/api/v1)</p>
          </Card>
        </a>
      </div>

      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <Card>
          <Heading>経済サマリー</Heading>
          <dl className="flex flex-col gap-2 text-sm">
            {[
              ['市場の通貨総量', sum?.market_money_supply],
              ['政府の準備金', sum?.government_reserve],
              ['累計の徴収税額', sum?.total_tax_collected],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between">
                <dt className="text-white/60">{k}</dt>
                <dd className="font-black">{sum ? `${yen(v as number)} ${unit}` : '-'}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <Heading right={<Link to="/admin/government" className="text-xs font-bold text-violet-300 hover:underline">すべて見る →</Link>}>
            政府収支台帳（直近20件）
          </Heading>
          {ledger === null ? (
            <Muted>読み込み中...</Muted>
          ) : ledger.length === 0 ? (
            <Muted>台帳はまだありません</Muted>
          ) : (
            <ul className="divide-y divide-white/10 text-xs">
              {ledger.map((r, i) => (
                <li key={i} className="flex justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <b>{r.type}</b> <span className="break-words text-white/50">{r.description || ''}</span>
                    <span className="block text-[10px] text-white/40">{fmtDate(r.timestamp)}</span>
                  </span>
                  <b className="whitespace-nowrap">{yen(r.amount)} {unit}</b>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </AdminShell>
  )
}
