// 依存ライブラリなしの小さなルーター(History API)。サーバー側も同じパスでガラス版の index.html を返すので、
// 直接URLを開いても、リロードしても動く。
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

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

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === snapshot()) return
  if (opts.replace) window.history.replaceState({}, '', to)
  else {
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

export function useLocation() {
  const full = useSyncExternalStore(subscribe, snapshot)
  const q = full.indexOf('?')
  const raw = q === -1 ? full : full.slice(0, q)
  const path = raw.length > 1 ? raw.replace(/\/+$/, '') : raw
  return { path, search: new URLSearchParams(q === -1 ? '' : full.slice(q + 1)) }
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
