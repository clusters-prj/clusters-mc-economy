import { useCallback, useEffect, useState, type FormEvent } from 'react'

import { api, fmtDate, yen, type Json } from '@/lib/api'
import { useSession } from '@/lib/session'
import { Btn, Card, Empty, Field, Heading, Muted, NativeInput, NativeSelect } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'
import { useDialogs } from '@/lib/dialogs'

const num = (v: unknown) => Number(v || 0)
type Op = 'add' | 'withdraw' | 'distribute'
const OPS: Record<Op, { label: string; help: string }> = {
  add: { label: '入金（資金追加）', help: '政府口座に資金を追加します（通貨を新しく発行する操作です）。ゲーム内の /mcgovernment add と同じです。' },
  withdraw: { label: '出金', help: '政府口座から資金を引き出します。残高が足りないと実行できません。ゲーム内の withdraw と同じです。' },
  distribute: { label: '給付', help: '政府口座から指定したプレイヤーへ送ります。ゲーム内の distribute と同じです。削除済みの法人口座は選べません。' },
}

function Chart({ series, unit }: { series: Json[]; unit: string }) {
  const W = 600, H = 170, padL = 6, padR = 6, padT = 14, padB = 22
  const max = Math.max(1, ...series.map((d) => Math.max(num(d.income), num(d.outflow))))
  const innerW = W - padL - padR, innerH = H - padT - padB
  const slot = innerW / Math.max(1, series.length)
  const bw = Math.max(1.5, Math.min(14, slot / 2 - 1))
  const y = (v: unknown) => padT + innerH - (num(v) / max) * innerH
  const xc = (i: number) => padL + i * slot + slot / 2
  const label = (i: number) => series[i]?.date.slice(5) ?? ''
  const mid = Math.floor(series.length / 2)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="収入と支出の日別グラフ">
      <line x1={padL} x2={W - padR} y1={padT + innerH} y2={padT + innerH} stroke="rgba(255,255,255,.2)" />
      <text x={padL} y={padT - 3} fontSize="10" fill="rgba(255,255,255,.5)">{yen(max)} {unit}</text>
      {series.map((d, i) => (
        <g key={d.date}>
          <title>{`${d.date}  収入 ${yen(d.income)} / 支出 ${yen(d.outflow)} ${unit}`}</title>
          <rect x={xc(i) - bw - 0.5} y={y(d.income)} width={bw} height={padT + innerH - y(d.income)} rx="1.5" fill="#10b981" />
          <rect x={xc(i) + 0.5} y={y(d.outflow)} width={bw} height={padT + innerH - y(d.outflow)} rx="1.5" fill="#f43f5e" />
        </g>
      ))}
      <text x={xc(0)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)">{label(0)}</text>
      <text x={xc(mid)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)" textAnchor="middle">{label(mid)}</text>
      <text x={xc(series.length - 1)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)" textAnchor="end">{label(series.length - 1)}</text>
    </svg>
  )
}

export default function AdminGovernment() {
  const { user, site } = useSession()
  const dialogs = useDialogs()
  const unit = site.currencyName
  const [ov, setOv] = useState<Json | null>(null)
  const [days, setDays] = useState(30)
  const [stats, setStats] = useState<Json | null>(null)
  // 台帳
  const [f, setF] = useState({ type: '', from: '', to: '', q: '' })
  const [applied, setApplied] = useState(f)
  const [page, setPage] = useState(1)
  const [ledger, setLedger] = useState<Json | null>(null)
  // 操作
  const [op, setOp] = useState<Op>('add')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [to, setTo] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const query = (fl: typeof f, extra: Record<string, string> = {}) => {
    const p = new URLSearchParams()
    if (fl.type === '__in') p.set('direction', 'in')
    else if (fl.type === '__out') p.set('direction', 'out')
    else if (fl.type) p.set('type', fl.type)
    if (fl.from) p.set('from', fl.from)
    if (fl.to) p.set('to', fl.to)
    if (fl.q.trim()) p.set('q', fl.q.trim())
    Object.entries(extra).forEach(([k, v]) => p.set(k, v))
    return p.toString()
  }

  const loadOverview = useCallback(async () => {
    const { res, data } = await api('/api/admin/government/overview')
    if (res.ok) setOv(data)
  }, [])
  const loadStats = useCallback(async () => {
    const { res, data } = await api(`/api/admin/government/stats?days=${days}`)
    if (res.ok) setStats(data)
  }, [days])
  const loadLedger = useCallback(async () => {
    const { res, data } = await api(`/api/admin/government/ledger/search?${query(applied, { page: String(page) })}`)
    if (res.ok) setLedger(data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, page])

  const admin = Boolean(user?.is_admin)
  useEffect(() => void (admin && loadOverview()), [admin, loadOverview])
  useEffect(() => void (admin && loadStats()), [admin, loadStats])
  useEffect(() => void (admin && loadLedger()), [admin, loadLedger])

  async function run() {
    const clean = amount.replace(/[,\s]/g, '')
    if (!/^\d+$/.test(clean) || Number(clean) <= 0) return setMsg({ ok: false, text: '金額は1以上の整数で入力してください' })
    if (!reason.trim()) return setMsg({ ok: false, text: '理由を入力してください' })
    if (op === 'distribute' && !to.trim()) return setMsg({ ok: false, text: '給付先を入力してください' })
    const amt = `${yen(Number(clean))} ${unit}`
    const line = op === 'add' ? `政府口座に ${amt} を追加します。` : op === 'withdraw' ? `政府口座から ${amt} を引き出します。` : `${to.trim()} さんに ${amt} を給付します（政府口座から支払い）。`
    if (!(await dialogs.confirm(`${line}\n理由: ${reason.trim()}\n\n実行すると政府の残高と台帳に反映され、取り消せません（実行者のメールも台帳に残ります）。`, { okLabel: '実行する' }))) return
    setBusy(true)
    try {
      const { res, data } = await api('/api/admin/government/funds', {
        json: { action: op, amount: clean, reason: reason.trim(), ...(op === 'distribute' ? { to_player: to.trim() } : {}) },
      })
      if (!res.ok) return setMsg({ ok: false, text: data.error || (res.status === 429 ? '操作が多すぎます。しばらく待ってください' : '実行に失敗しました') })
      setMsg({ ok: true, text: data.message })
      setAmount(''); setReason(''); setTo('')
      setPage(1)
      await Promise.all([loadOverview(), loadStats(), loadLedger()])
    } finally {
      setBusy(false)
    }
  }

  const pages = ledger ? Math.max(1, Math.ceil(ledger.total / ledger.page_size)) : 1
  const types: Json[] = ledger?.types ?? []

  return (
    <AdminShell title="政府">
      {ov && !ov.exists && <p className="rounded-xl bg-amber-500/25 px-3 py-2 text-xs text-amber-100">政府口座がまだありません。Minecraft サーバーを一度起動すると作成されます。</p>}

      <div className="grid grid-cols-3 gap-3">
        <Card className="col-span-3 !p-5 md:col-span-1">
          <p className="text-xs text-white/70">政府の残高</p>
          <p className="mt-1 text-3xl font-black tracking-tight">{ov ? yen(ov.balance) : '-'} <span className="text-base font-bold">{unit}</span></p>
        </Card>
        <Card className="col-span-3 !p-4 md:col-span-1">
          <p className="text-xs text-white/50">直近30日の収入</p>
          <p className="mt-1 text-xl font-black text-emerald-300">+{ov ? yen(ov.income_30d) : '-'} <span className="text-xs font-bold">{unit}</span></p>
        </Card>
        <Card className="col-span-3 !p-4 md:col-span-1">
          <p className="text-xs text-white/50">直近30日の支出</p>
          <p className="mt-1 text-xl font-black text-rose-300">-{ov ? yen(ov.outflow_30d) : '-'} <span className="text-xs font-bold">{unit}</span></p>
        </Card>
      </div>

      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <Card>
          <Heading
            right={
              <span className="flex gap-1 text-xs font-bold">
                {[7, 30, 90].map((d) => (
                  <button key={d} onClick={() => setDays(d)} className={`rounded-full px-3 py-1 ${days === d ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/60'}`}>{d}日</button>
                ))}
              </span>
            }
          >
            収支の推移
          </Heading>
          <p className="mb-2 flex gap-3 text-[11px] text-white/60">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500" />収入</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-rose-500" />支出</span>
          </p>
          {stats && <Chart series={stats.series} unit={unit} />}
          <h3 className="mb-2 mt-4 text-xs font-bold text-white/60">種類ごとの内訳</h3>
          {stats && stats.breakdown.length === 0 && <Muted>この期間の取引はありません</Muted>}
          <div className="flex flex-col gap-2">
            {stats?.breakdown.map((b: Json) => {
              const max = Math.max(...stats.breakdown.map((x: Json) => num(x.total)), 1)
              const color = b.direction === 'in' ? 'bg-emerald-500' : b.direction === 'out' ? 'bg-rose-500' : 'bg-white/40'
              return (
                <div key={b.type}>
                  <div className="flex justify-between text-xs"><b>{b.label}</b><span className="text-white/60">{b.direction === 'in' ? '+' : b.direction === 'out' ? '-' : ''}{yen(b.total)} {unit}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/10"><div className={`h-1.5 rounded-full ${color}`} style={{ width: `${Math.max(2, (num(b.total) / max) * 100)}%` }} /></div>
                </div>
              )
            })}
          </div>
        </Card>

        <Card>
          <Heading>入金・出金・給付</Heading>
          <div className="mb-3 flex gap-1 rounded-xl bg-black/25 p-1 text-xs font-bold">
            {(Object.keys(OPS) as Op[]).map((k) => (
              <button key={k} onClick={() => { setOp(k); setMsg(null) }} className={`flex-1 rounded-lg py-2 ${op === k ? 'bg-white/90 text-violet-800' : 'text-white/60'}`}>{OPS[k].label}</button>
            ))}
          </div>
          <Muted className="mb-3">{OPS[op].help}</Muted>
          <form className="flex flex-col gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); void run() }}>
            {op === 'distribute' && (
              <Field label="給付先（プレイヤー名 または UUID）"><NativeInput value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" /></Field>
            )}
            <Field label={`金額（${unit}）`}><NativeInput inputMode="numeric" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            <Field label="理由（台帳に記録されます・100文字まで）"><NativeInput maxLength={100} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Btn type="submit" variant="primary" size="lg" disabled={busy}>確認する</Btn>
            {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-300' : 'text-rose-300'}`} role="status">{msg.text}</p>}
          </form>
        </Card>
      </div>

      <Card>
        <Heading right={<a className="text-xs font-bold text-violet-300 hover:underline" href={`/api/admin/government/ledger/export.csv?${query(applied)}`}>CSVでダウンロード</a>}>政府収支台帳</Heading>
        <form className="grid grid-cols-2 gap-2 text-xs md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f) }}>
          <NativeSelect className="col-span-2 md:col-span-1" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            <option value="">すべての種類</option>
            <option value="__in">収入のみ</option>
            <option value="__out">支出のみ</option>
            {types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
          </NativeSelect>
          <NativeInput type="date" aria-label="開始日" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          <NativeInput type="date" aria-label="終了日" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          <NativeInput type="search" className="col-span-2 md:col-span-1" placeholder="キーワード（説明）" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <span className="col-span-2 flex gap-2 md:col-span-1">
            <Btn type="submit" variant="primary" size="sm" className="flex-1">絞り込む</Btn>
            <Btn type="button" size="sm" onClick={() => { const z = { type: '', from: '', to: '', q: '' }; setF(z); setApplied(z); setPage(1) }}>解除</Btn>
          </span>
        </form>
        {ledger && (
          <p className="mt-3 text-xs text-white/60">
            {Number(ledger.total).toLocaleString()} 件 ・ 収入 +{yen(ledger.income)} / 支出 -{yen(ledger.outflow)} {unit}
          </p>
        )}
        {ledger?.rows.length === 0 && <Empty>該当する記録はありません</Empty>}
        <ul className="mt-1 divide-y divide-white/10 text-xs">
          {ledger?.rows.map((r: Json) => {
            const color = r.direction === 'in' ? 'text-emerald-300' : r.direction === 'out' ? 'text-rose-300' : ''
            const sign = r.direction === 'in' ? '+' : r.direction === 'out' ? '-' : ''
            return (
              <li key={r.id} className="flex justify-between gap-3 py-2">
                <span className="min-w-0"><b>{r.label}</b> <span className="break-words text-white/50">{r.description || ''}</span><span className="block text-[10px] text-white/40">{fmtDate(r.timestamp)}</span></span>
                <b className={`whitespace-nowrap ${color}`}>{sign}{yen(r.amount)} {unit}</b>
              </li>
            )
          })}
        </ul>
        <div className="mt-3 flex items-center justify-between text-xs">
          <Btn size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← 前へ</Btn>
          <span className="text-white/50">{page} / {pages}</span>
          <Btn size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>次へ →</Btn>
        </div>
      </Card>
    </AdminShell>
  )
}
