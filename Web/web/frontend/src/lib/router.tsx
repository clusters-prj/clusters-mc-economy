// 依存ライブラリなしの小さなルーター(History API)。サーバー側も同じパスでガラス版の index.html を返すので、
// 直接URLを開いても、リロードしても動く。
import { createContext, useContext, useMemo, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

let navCount = 0 // このタブでアプリ内移動した回数(戻る操作で history.back してよいかの判定に使う)

function subscribe(cb: () => void) {
  window.addEventListener('popstate', cb)
  window.addEventListener('mce:navigate', cb)
  return () => {
    window.removeEventListener('popstate', cb)
    window.removeEventListener('mce:navigate', cb)
  }
}
const snapshot = () => window.location.pathname + window.location.search

// 「戻る」で、前の画面のスクロール位置に戻す。ブラウザ任せだと、画面の読み込みが間に合わずに先頭へ戻ってしまう
if (typeof window !== 'undefined') {
  window.history.scrollRestoration = 'manual'
  window.addEventListener('popstate', () => {
    const y: number = window.history.state?.y ?? 0
    let tries = 0
    const tick = () => {
      window.scrollTo(0, y)
      // 本文がまだ短いと、そこまで動けない。描画を待って、何度か試す
      if (++tries < 10 && Math.abs(window.scrollY - y) > 2) window.setTimeout(tick, 60)
    }
    window.requestAnimationFrame(tick)
  })
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === snapshot()) return
  if (opts.replace) window.history.replaceState({}, '', to)
  else {
    window.history.replaceState({ ...window.history.state, y: window.scrollY }, '') // いまの画面のスクロール位置を覚える
    window.history.pushState({}, '', to)
    navCount += 1
  }
  window.scrollTo(0, 0)
  window.dispatchEvent(new Event('mce:navigate'))
}

/** アプリ内で1回以上移動していれば、ブラウザの「戻る」と同じ動きをしてよい */
export function goBack(fallback: string) {
  if (navCount > 0) {
    navCount -= 1
    window.history.back()
  } else navigate(fallback)
}

export type Loc = { path: string; search: URLSearchParams; full: string }

export function parseLocation(full: string): Loc {
  const q = full.indexOf('?')
  const raw = q === -1 ? full : full.slice(0, q)
  const path = raw.length > 1 ? raw.replace(/\/+$/, '') : raw
  return { path, search: new URLSearchParams(q === -1 ? '' : full.slice(q + 1)), full }
}

/**
 * 画面の中身に見せるURL。移動先の読み込み中は、古い画面を出したままにするので、その間は「いま表示している画面のURL」を返す
 * (古い画面が、すでに移動先のURLを見て「商品IDがない」などと誤って動くのを防ぐ)。枠(タブの強調など)は、実際のURLを見る
 */
export const PageLocationCtx = createContext<Loc | null>(null)

export function useLocation(): Loc {
  const full = useSyncExternalStore(subscribe, snapshot)
  const page = useContext(PageLocationCtx)
  return useMemo(() => page ?? parseLocation(full), [page, full])
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target === '_blank') return
    e.preventDefault()
    navigate(to)
  }
  return <a href={to} onClick={handle} {...rest} />
}
