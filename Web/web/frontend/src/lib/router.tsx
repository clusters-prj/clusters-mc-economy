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

// 画面の切り替え方。動き(進む/戻る)と、スクロール位置の扱い(戻るでは前の位置へ)を決めるのに使う
export type NavType = 'push' | 'replace' | 'pop'
let lastNav: NavType = 'push'
export const getNavType = () => lastNav

if (typeof window !== 'undefined') {
  window.history.scrollRestoration = 'manual' // ブラウザ任せだと、画面の切り替えが間に合わずに先頭へ戻ってしまう
  window.addEventListener('popstate', () => {
    lastNav = 'pop'
  })
}

/** 画面が切り替わった直後に呼ぶ。戻る/進むでは前のスクロール位置へ、それ以外は先頭へ */
export function applyNavScroll() {
  if (lastNav !== 'pop') return void window.scrollTo(0, 0)
  const y: number = window.history.state?.y ?? 0
  let tries = 0
  const tick = () => {
    window.scrollTo(0, y)
    // 本文がまだ短いと、そこまで動けない。描画を待って、何度か試す
    if (++tries < 10 && Math.abs(window.scrollY - y) > 2) window.setTimeout(tick, 60)
  }
  tick()
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === snapshot()) return
  if (opts.replace) {
    lastNav = 'replace'
    window.history.replaceState({}, '', to)
  } else {
    lastNav = 'push'
    window.history.replaceState({ ...window.history.state, y: window.scrollY }, '') // いまの画面のスクロール位置を覚える
    window.history.pushState({}, '', to)
    navCount += 1
  }
  window.dispatchEvent(new Event('mce:navigate')) // スクロールは、新しい画面に切り替わるときに行う(applyNavScroll)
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
