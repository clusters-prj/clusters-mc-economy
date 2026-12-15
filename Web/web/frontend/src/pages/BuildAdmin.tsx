import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Heading, Muted, NativeInput, NativeSelect, Notice, Pill } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'

// 集計は Minecraft 側プラグインが非同期で行うので、登録後は完了までポーリングする
const POLL_MS = 2000
const POLL_TIMEOUT_MS = 5 * 60 * 1000

const STATUS: Record<string, { label: string; tone: 'gray' | 'violet' | 'green' | 'red' }> = {
  PENDING: { label: '待機中', tone: 'gray' },
  RUNNING: { label: '集計中', tone: 'violet' },
  DONE: { label: '完了', tone: 'green' },
}
const statusOf = (s: string) => STATUS[s] ?? { label: 'エラー', tone: 'red' as const }

const pad = (n: number) => String(n).padStart(2, '0')
const toLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

// 期間プリセット(ローカル時刻。週は月曜はじまり)
function preset(name: string): [Date, Date] | null {
  const now = new Date()
  const day = (o: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + o)
  const eod = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59)
  const sinceMon = (now.getDay() + 6) % 7
  switch (name) {
    case 'today': return [day(0), now]
    case 'yesterday': return [day(-1), eod(day(-1))]
    case 'thisweek': return [day(-sinceMon), now]
    case 'lastweek': return [day(-sinceMon - 7), eod(day(-sinceMon - 1))]
    case 'thismonth': return [new Date(now.getFullYear(), now.getMonth(), 1), now]
    default: return null
  }
}
const PRESETS = [['today', '今日'], ['yesterday', '昨日'], ['thisweek', '今週'], ['lastweek', '先週'], ['thismonth', '今月']]

type Sort = 'score' | 'blocks_placed' | 'blocks_broken' | 'player_name'
const SORTERS: Record<Sort, (a: Json, b: Json) => number> = {
  score: (a, b) => b.score - a.score,
  blocks_placed: (a, b) => b.blocks_placed - a.blocks_placed,
  blocks_broken: (a, b) => b.blocks_broken - a.blocks_broken,
  player_name: (a, b) => String(a.player_name).localeCompare(String(b.player_name), 'ja'),
}
const MEDAL = ['bg-amber-400', 'bg-gray-300 !text-gray-700', 'bg-orange-300']

// CSV: 先頭が = + - @ のセルは数式として実行されないよう ' を前置する
const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export default function BuildAdmin() {
  const { user, site } = useSession()
  const dialogs = useDialogs()
  const admin = Boolean(user?.is_admin)
  const [servers, setServers] = useState<string[]>([])
  const [server, setServer] = useState('')
  const [start, setStart] = useState(() => toLocal(new Date(Date.now() - 864e5)))
  const [end, setEnd] = useState(() => toLocal(new Date()))
  const [queries, setQueries] = useState<Json[]>([])
  const [result, setResult] = useState<Json | null>(null)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('score')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [note, setNote] = useState('')

  const loadQueries = useCallback(async () => {
    const { res, data } = await api('/api/admin/build/queries')
    if (res.ok && Array.isArray(data)) setQueries(data)
  }, [])

  useEffect(() => {
    if (!admin) return
    void loadQueries()
    void (async () => {
      const { res, data } = await api('/api/admin/build/servers')
      const list: string[] = res.ok && Array.isArray(data) && data.length > 0 ? data : ['Town', 'Live', 'Beta']
      setServers(list)
      setServer(list[0])
    })()
    return () => clearTimeout(timer.current)
  }, [admin, loadQueries])

  const poll = useCallback(async (id: number, startedAt: number) => {
    const { res, data } = await api(`/api/admin/build/queries/${id}`)
    if (!res.ok) return void dialogs.alert(data.error || '集計結果の取得に失敗しました')
    setResult(data)
    setNote('')
    if (data.status === 'DONE' || data.status === 'ERROR') return void loadQueries()
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) return setNote('マイクラサーバーからの応答がありません。プラグインが起動しているか確認してください。')
    timer.current = setTimeout(() => void poll(id, startedAt), POLL_MS)
  }, [dialogs, loadQueries])

  async function run() {
    if (!server || !start || !end) return void dialogs.alert('対象サーバーと集計期間を入力してください')
    const { res, data } = await api('/api/admin/build/queries', { json: { server_id: server, range_start: start, range_end: end } })
    if (!res.ok) return void dialogs.alert(data.error || '集計リクエストの登録に失敗しました')
    clearTimeout(timer.current)
    void loadQueries()
    void poll(data.query_id, Date.now())
  }

  function applyPreset(name: string) {
    const r = preset(name)
    if (!r) return
    setStart(toLocal(r[0]))
    setEnd(toLocal(r[1]))
  }

  // ---- ランキング ----
  const ranking: Json[] = result?.ranking ?? []
  const sorted = useMemo(() => [...ranking].sort(SORTERS[sort]), [ranking, sort])
  const metric = sort === 'player_name' ? 'score' : sort
  const maxMetric = Math.max(1, ...sorted.map((r) => Number(r[metric]) || 0))
  const totals = ranking.reduce((a, r) => ({ p: a.p + Number(r.blocks_placed), b: a.b + Number(r.blocks_broken), s: a.s + Number(r.score) }), { p: 0, b: 0, s: 0 })
  const kw = search.trim().toLowerCase()

  function downloadCsv() {
    if (!result || ranking.length === 0) return void dialogs.alert('ダウンロードできる結果がありません')
    const rows: unknown[][] = [['順位', 'プレイヤー', '設置', '破壊', 'スコア']]
    ;[...ranking].sort(SORTERS.score).forEach((r, i) => rows.push([i + 1, r.player_name, r.blocks_placed, r.blocks_broken, r.score]))
    const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
    const safe = (t: string) => String(t).replace(/[^0-9A-Za-z]+/g, '')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `build-ranking_${result.server_id}_${safe(result.range_start).slice(0, 12)}-${safe(result.range_end).slice(0, 12)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const st = result ? statusOf(result.status) : null
  return (
    <AdminShell title="建築量集計">
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-5">
          <Card>
            <Heading>期間を指定して集計</Heading>
            <Notice tone="warn">CoreProtect のログ（WorldEdit の設置分を含む）を集計します。この集計ではポイントは付与されません。</Notice>
            <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run() }}>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-white/80">対象サーバー
                <NativeSelect value={server} onChange={(e) => setServer(e.target.value)}>{servers.map((s) => <option key={s}>{s}</option>)}</NativeSelect>
              </label>
              <div>
                <p className="mb-1.5 text-xs font-bold text-white/80">期間のプリセット</p>
                <div className="flex flex-wrap gap-2 text-xs font-bold">
                  {PRESETS.map(([k, l]) => <button key={k} type="button" onClick={() => applyPreset(k)} className="rounded-full bg-white/10 px-3 py-1.5 text-white/80 hover:bg-white/20">{l}</button>)}
                </div>
                <p className="mt-1 text-[11px] text-white/40">週は月曜はじまり。選ぶと下の開始・終了日時が入ります（あとから調整できます）。</p>
              </div>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-white/80">開始日時<NativeInput type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></label>
              <label className="flex flex-col gap-1.5 text-xs font-bold text-white/80">終了日時<NativeInput type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
              <Btn type="submit" variant="primary" size="lg">集計する</Btn>
            </form>
          </Card>

          <Card>
            <Heading>過去の集計</Heading>
            {queries.length === 0 && <Muted>まだ集計していません</Muted>}
            <ul className="flex flex-col gap-2">
              {queries.map((q) => {
                const s = statusOf(q.status)
                return (
                  <li key={q.id}>
                    <button className="flex w-full items-center justify-between rounded-xl bg-black/20 px-3 py-2 text-left text-white hover:bg-white/10" onClick={() => { clearTimeout(timer.current); void poll(q.id, Date.now()) }}>
                      <span><b className="block text-xs">{q.server_id}</b><span className="text-[11px] text-white/50">{fmtDate(q.range_start)} 〜 {fmtDate(q.range_end)}</span></span>
                      <Pill tone={s.tone}>{s.label}</Pill>
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          {result && st && (
            <Card>
              <Heading right={<Pill tone={st.tone}>{st.label}</Pill>}>集計結果</Heading>
              <p className="text-[11px] text-white/50">{result.server_id} ・ {fmtDate(result.range_start)} 〜 {fmtDate(result.range_end)}</p>
              {(result.error_message || note) && <div className="mt-2"><Notice tone="warn">{result.error_message || note}</Notice></div>}
              {ranking.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <NativeInput type="search" className="col-span-2" placeholder="プレイヤー名で検索" value={search} onChange={(e) => setSearch(e.target.value)} />
                  <NativeSelect value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="並べ替え">
                    <option value="score">スコア順</option><option value="blocks_placed">設置数順</option><option value="blocks_broken">破壊数順</option><option value="player_name">名前順</option>
                  </NativeSelect>
                  <Btn size="sm" onClick={downloadCsv}>CSVでダウンロード</Btn>
                  <p className="col-span-2 text-[11px] text-white/60">{ranking.length}人 ・ 設置 {yen(totals.p)} / 破壊 {yen(totals.b)} / スコア合計 {yen(totals.s)}</p>
                </div>
              )}
              {result.status === 'DONE' && ranking.length === 0 && <Empty>該当する建築ログはありませんでした</Empty>}
              <ul className="mt-3 flex flex-col gap-2">
                {sorted.map((r, i) => {
                  if (kw && !String(r.player_name).toLowerCase().includes(kw)) return null
                  const rank = i + 1 // 検索しても順位は全体のまま
                  return (
                    <li key={r.player_name + i} className="rounded-xl bg-black/20 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-3">
                          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black text-white ${sort !== 'player_name' && rank <= 3 ? MEDAL[rank - 1] : 'bg-white/15'}`}>{sort === 'player_name' ? '' : rank}</span>
                          <span className="min-w-0"><b className="block truncate text-sm">{r.player_name}</b><span className="text-[11px] text-white/50">設置 {yen(r.blocks_placed)} ・ 破壊 {yen(r.blocks_broken)}</span></span>
                        </span>
                        <b className="shrink-0 text-base text-violet-200">{yen(r.score)}</b>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-1.5 rounded-full bg-violet-400" style={{ width: `${Math.max(2, ((Number(r[metric]) || 0) / maxMetric) * 100)}%` }} /></div>
                    </li>
                  )
                })}
              </ul>
            </Card>
          )}
          <Rewards unit={site.currencyName} enabled={admin} />
        </div>
      </div>
    </AdminShell>
  )
}

function Rewards({ unit, enabled }: { unit: string; enabled: boolean }) {
  const [f, setF] = useState({ server_id: '', from: '', to: '', q: '' })
  const [applied, setApplied] = useState(f)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Json | null>(null)
  const qs = (extra: Record<string, string> = {}) => {
    const p = new URLSearchParams()
    Object.entries(applied).forEach(([k, v]) => v.trim() && p.set(k, v.trim()))
    Object.entries(extra).forEach(([k, v]) => p.set(k, v))
    return p.toString()
  }
  useEffect(() => {
    if (!enabled) return
    void (async () => {
      const { res, data: d } = await api(`/api/admin/build/rewards?${qs({ page: String(page) })}`)
      if (res.ok) setData(d)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, applied, page])
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1
  return (
    <Card>
      <Heading right={<a className="whitespace-nowrap text-xs font-bold text-violet-300 hover:underline" href={`/api/admin/build/rewards/export.csv?${qs()}`}>CSV</a>}>
        付与実績（定期集計で実際に付与されたポイント）
      </Heading>
      <form className="grid grid-cols-2 gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f) }}>
        <NativeSelect value={f.server_id} onChange={(e) => setF({ ...f, server_id: e.target.value })}>
          <option value="">全サーバー</option>{data?.servers.map((s: string) => <option key={s}>{s}</option>)}
        </NativeSelect>
        <NativeInput type="search" placeholder="プレイヤー名" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <NativeInput type="date" aria-label="開始日" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <NativeInput type="date" aria-label="終了日" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <span className="col-span-2 flex gap-2">
          <Btn type="submit" variant="primary" size="sm" className="flex-1">絞り込む</Btn>
          <Btn type="button" size="sm" onClick={() => { const z = { server_id: '', from: '', to: '', q: '' }; setF(z); setApplied(z); setPage(1) }}>解除</Btn>
        </span>
      </form>
      {data && <p className="mt-3 text-xs text-white/60">{Number(data.total).toLocaleString()} 件 ・ {data.players}人 ・ 付与ポイント合計 {yen(data.points)}</p>}
      {data?.rows.length === 0 && <Empty>該当する付与実績はありません</Empty>}
      <ul className="divide-y divide-white/10 text-xs">
        {data?.rows.map((r: Json) => (
          <li key={r.id} className="flex justify-between gap-3 py-2">
            <span className="min-w-0"><b>{r.player_name}</b> <span className="text-white/40">{r.server_id}</span>
              <span className="block text-[10px] text-white/40">{fmtDate(r.period_start)} 〜 {fmtDate(r.period_end)} ・ 設置 {yen(r.blocks_placed)} / 破壊 {yen(r.blocks_broken)} / スコア {yen(r.score)}</span></span>
            <b className="whitespace-nowrap text-violet-200">+{yen(r.points_granted)}</b>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between text-xs">
        <Btn size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← 前へ</Btn>
        <span className="text-white/50">{page} / {pages}</span>
        <Btn size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>次へ →</Btn>
      </div>
    </Card>
  )
}
