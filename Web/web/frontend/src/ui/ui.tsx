// 画面共通の小さな部品。ガラス部品(GlassCard/GlassButton/GlassInput...)を、このアプリの見た目で使うための薄いラッパー。
import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { useSession } from '@/lib/session'

export function useTitle(title: string) {
  const { site } = useSession()
  const name = `${site.brandMark}${site.brandText}`
  useEffect(() => {
    document.title = `${name} | ${title}`
  }, [name, title])
}

// ガラスの見た目(カード・ナビ共通)。既定は暗い色でほぼ覆うので、平らな半透明に見える。
// 覆いを薄くして、縁で背景を曲げ(bezel)、縁に光の線と色のにじみを足し、鮮やかにする。
export const GLASS_TINT = 0.3
export const GLASS_BLUR = 5
export const GLASS_OPTICS = {
  bendMode: 'bezel',
  bendDepth: 0.45,
  refraction: 2.2,
  dispersion: 0.55,
  rimShine: 0.85,
  saturation: 1.7,
  borderAlpha: 0.5,
} as const

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <GlassCard tint={GLASS_TINT} blur={GLASS_BLUR} optics={GLASS_OPTICS} className={`w-full p-5 ${className}`}>
      {children}
    </GlassCard>
  )
}

export function Heading({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      {/* 長い見出しは折り返す(右のボタンを画面の外へ押し出さない) */}
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-black text-white [overflow-wrap:anywhere]">
        <span className="h-4 w-1 shrink-0 rounded bg-violet-400" />
        <span className="min-w-0">{children}</span>
      </h2>
      {right && <span className="shrink-0">{right}</span>}
    </div>
  )
}

export const Muted = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <p className={`text-xs text-white/60 ${className}`}>{children}</p>
)

type BtnProps = Omit<ComponentProps<typeof GlassButton>, 'material'> & { variant?: 'primary' | 'ghost' | 'danger' }
/** primary=紫の塗り / danger=赤の塗り / ghost=透明ガラス */
export function Btn({ variant = 'ghost', className = '', pull = false, ...rest }: BtnProps) {
  const tone = variant === 'primary' ? 'bg-violet-500 text-white' : variant === 'danger' ? 'bg-rose-500 text-white' : ''
  return <GlassButton {...rest} pull={pull} material={variant === 'ghost' ? 'clear' : 'tinted'} className={`${tone} ${className}`} />
}

const field =
  'w-full rounded-xl border border-white/20 bg-black/25 px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-violet-300 disabled:opacity-50'

export const NativeInput = (p: ComponentProps<'input'>) => <input {...p} className={`${field} ${p.className ?? ''}`} />
export const Textarea = (p: ComponentProps<'textarea'>) => <textarea {...p} className={`${field} ${p.className ?? ''}`} />
export const NativeSelect = (p: ComponentProps<'select'>) => (
  <select {...p} className={`${field} [&>option]:text-black ${p.className ?? ''}`} />
)

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-bold text-white/80">
      {label}
      {children}
      {hint && <span className="text-[11px] font-normal text-white/50">{hint}</span>}
    </label>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-white/50">{children}</p>

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const c = tone === 'error' ? 'bg-rose-500/25 text-rose-100' : tone === 'warn' ? 'bg-amber-500/25 text-amber-100' : 'bg-white/10 text-white/80'
  return <p className={`rounded-xl px-3 py-2 text-xs ${c}`}>{children}</p>
}

export function Pill({ tone, children }: { tone: 'green' | 'red' | 'amber' | 'gray' | 'violet'; children: ReactNode }) {
  const c = {
    green: 'bg-emerald-500/80',
    red: 'bg-rose-500/80',
    amber: 'bg-amber-500/80',
    gray: 'bg-white/20',
    violet: 'bg-violet-500/80',
  }[tone]
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white ${c}`}>{children}</span>
}

/** 画面中央のモーダル(スマホでは下から)。背景クリック・Escで閉じる。
 *  <main> の中だと、後ろにあるフッター等の重なり順に負けてクリックを奪われるので、body 直下に描く */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <GlassCard className="max-h-[85dvh] w-full max-w-md overflow-y-auto p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-black text-white">{title}</h3>
          <button aria-label="閉じる" onClick={onClose} className="h-8 w-8 rounded-lg text-xl leading-none text-white/70 hover:bg-white/10">
            ×
          </button>
        </div>
        {children}
      </GlassCard>
    </div>,
    document.body,
  )
}
