// alert / confirm / prompt の代わり。ガラスのモーダルで、Promise で結果を返す。
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'

type Req =
  | { kind: 'alert'; message: string; resolve: () => void }
  | { kind: 'confirm'; message: string; okLabel: string; danger: boolean; resolve: (v: boolean) => void }
  | { kind: 'prompt'; message: string; value: string; resolve: (v: string | null) => void }

type Dialogs = {
  alert: (message: string) => Promise<void>
  confirm: (message: string, opts?: { okLabel?: string; danger?: boolean }) => Promise<boolean>
  /** 値を見せて、コピーしてもらう用途(APIキーなど) */
  prompt: (message: string, value: string) => Promise<string | null>
}
const Ctx = createContext<Dialogs | null>(null)

export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Req | null>(null)
  const queue = useRef<Req[]>([])

  const push = useCallback((r: Req) => {
    setReq((cur) => {
      if (cur) {
        queue.current.push(r)
        return cur
      }
      return r
    })
  }, [])
  const next = () => setReq(queue.current.shift() ?? null)

  const api: Dialogs = {
    alert: (message) => new Promise((resolve) => push({ kind: 'alert', message, resolve })),
    confirm: (message, opts) =>
      new Promise((resolve) => push({ kind: 'confirm', message, okLabel: opts?.okLabel ?? 'OK', danger: opts?.danger ?? false, resolve })),
    prompt: (message, value) => new Promise((resolve) => push({ kind: 'prompt', message, value, resolve })),
  }

  const close = (result?: boolean | string | null) => {
    if (!req) return
    if (req.kind === 'alert') req.resolve()
    else if (req.kind === 'confirm') req.resolve(Boolean(result))
    else req.resolve((result as string | null) ?? null)
    next()
  }

  return (
    <Ctx.Provider value={api}>
      {children}
      {req && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          onKeyDown={(e) => e.key === 'Escape' && close(req.kind === 'confirm' ? false : null)}
        >
          <GlassCard className="w-full max-w-sm p-5">
            <p className="whitespace-pre-line break-words text-sm text-white">{req.message}</p>
            {req.kind === 'prompt' && (
              <div className="mt-3">
                <GlassInput value={req.value} readOnly aria-label="値" onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              {req.kind === 'confirm' && (
                <GlassButton size="sm" pull={false} onClick={() => close(false)}>
                  キャンセル
                </GlassButton>
              )}
              <GlassButton
                size="sm"
                pull={false}
                material="tinted"
                className={req.kind === 'confirm' && req.danger ? 'bg-rose-500 text-white' : 'bg-violet-500 text-white'}
                onClick={() => close(req.kind === 'prompt' ? req.value : true)}
              >
                {req.kind === 'confirm' ? req.okLabel : '閉じる'}
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      )}
    </Ctx.Provider>
  )
}

export function useDialogs() {
  const v = useContext(Ctx)
  if (!v) throw new Error('DialogProvider がありません')
  return v
}
