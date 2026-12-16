import { yen, type Json } from '@/lib/api'

const num = (v: unknown) => Number(v || 0)

/** 日別の棒グラフ(ライブラリなしのSVG)。a=濃い色、b=薄い色の2本を並べる。tooltip は <title> */
export function BarChart({ series, a, b, unit }: {
  series: Json[]
  a: { key: string; label: string; color: string }
  b?: { key: string; label: string; color: string }
  unit: string
}) {
  const W = 600, H = 170, padL = 6, padR = 6, padT = 14, padB = 22
  const max = Math.max(1, ...series.map((d) => Math.max(num(d[a.key]), b ? num(d[b.key]) : 0)))
  const innerW = W - padL - padR, innerH = H - padT - padB
  const slot = innerW / Math.max(1, series.length)
  const bw = Math.max(1.5, Math.min(14, (b ? slot / 2 : slot) - 1))
  const y = (v: unknown) => padT + innerH - (num(v) / max) * innerH
  const xc = (i: number) => padL + i * slot + slot / 2
  const label = (i: number) => series[i]?.date.slice(5) ?? ''
  const mid = Math.floor(series.length / 2)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${a.label}の日別グラフ`}>
      <line x1={padL} x2={W - padR} y1={padT + innerH} y2={padT + innerH} stroke="rgba(255,255,255,.2)" />
      <text x={padL} y={padT - 3} fontSize="10" fill="rgba(255,255,255,.5)">{yen(max)} {unit}</text>
      {series.map((d, i) => (
        <g key={d.date}>
          <title>{`${d.date}  ${a.label} ${yen(d[a.key])}${b ? ` / ${b.label} ${yen(d[b.key])}` : ''} ${unit}`}</title>
          <rect x={b ? xc(i) - bw - 0.5 : xc(i) - bw / 2} y={y(d[a.key])} width={bw} height={padT + innerH - y(d[a.key])} rx="1.5" fill={a.color} />
          {b && <rect x={xc(i) + 0.5} y={y(d[b.key])} width={bw} height={padT + innerH - y(d[b.key])} rx="1.5" fill={b.color} />}
        </g>
      ))}
      <text x={xc(0)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)">{label(0)}</text>
      <text x={xc(mid)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)" textAnchor="middle">{label(mid)}</text>
      <text x={xc(series.length - 1)} y={H - 6} fontSize="10" fill="rgba(255,255,255,.5)" textAnchor="end">{label(series.length - 1)}</text>
    </svg>
  )
}

/** 期間(7/30/90日)の切り替え */
export function DaysTabs({ days, onChange }: { days: number; onChange: (d: number) => void }) {
  return (
    <span className="flex gap-1 text-xs font-bold">
      {[7, 30, 90].map((d) => (
        <button key={d} onClick={() => onChange(d)} className={`rounded-full px-3 py-1 ${days === d ? 'bg-violet-500 text-white' : 'bg-white/10 text-white/60'}`}>{d}日</button>
      ))}
    </span>
  )
}

export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5">
      <p className="text-[11px] text-white/50">{label}</p>
      <p className={`text-lg font-black ${tone === 'good' ? 'text-emerald-300' : tone === 'bad' ? 'text-rose-300' : ''}`}>{value}</p>
      {sub && <p className="text-[10px] text-white/40">{sub}</p>}
    </div>
  )
}

/** 横棒の順位表示(売れ筋・オーナー別など) */
export function RankBars({ rows, unit }: { rows: { name: string; revenue: string | number; sub?: string }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => num(r.revenue)))
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r, i) => (
        <li key={r.name + i}>
          <div className="flex justify-between gap-2 text-xs">
            <b className="min-w-0 truncate">{i + 1}. {r.name}</b>
            <span className="shrink-0 text-white/60">{yen(r.revenue)} {unit}{r.sub ? ` ・ ${r.sub}` : ''}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-white/10"><div className="h-1.5 rounded-full bg-violet-400" style={{ width: `${Math.max(2, (num(r.revenue) / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  )
}
