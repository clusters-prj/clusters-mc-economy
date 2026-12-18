import { useEffect, useState, type ComponentType } from 'react'
import { flushSync } from 'react-dom'

import { DialogProvider } from '@/lib/dialogs'
import { applyNavScroll, getNavType, Link, PageLocationCtx, parseLocation, useLocation, type Loc } from '@/lib/router'
import { SessionProvider } from '@/lib/session'
import { ChromeProvider, PageKeyCtx, Sky, TAB_PATHS } from '@/ui/Shell'

// 画面ごとに分割して読み込む(最初に開く画面だけ取得する)
type Loader = () => Promise<{ default: ComponentType }>
const RELOAD_KEY = 'mce:chunk-reload'
const LOADERS: Record<string, Loader> = {
  '/': () => import('./pages/Main'),
  '/main': () => import('./pages/Main'),
  '/login': () => import('./pages/Login'),
  '/reset-password': () => import('./pages/ResetPassword'),
  '/history': () => import('./pages/History'),
  '/settings': () => import('./pages/Settings'),
  '/pet-shop': () => import('./pages/PetShop'),
  '/arena': () => import('./pages/Arena'),
  '/admin': () => import('./pages/Admin'),
  '/admin/government': () => import('./pages/AdminGovernment'),
  '/admin/settings': () => import('./pages/AdminSettings'),
  '/arena-admin': () => import('./pages/ArenaAdmin'),
  '/build-admin': () => import('./pages/BuildAdmin'),
  '/tool-admin': () => import('./pages/ToolAdmin'),
  '/shops': () => import('./pages/Shops'),
  '/admin/shops': () => import('./pages/AdminShops'),
  '/marketplace': () => import('./pages/Marketplace'),
  '/marketplace-item': () => import('./pages/MarketplaceItem'),
  '/marketplace-sell': () => import('./pages/MarketplaceSell'),
  '/my-collection': () => import('./pages/MyCollection'),
  '/marketplace-certificate': () => import('./pages/MarketplaceCertificate'),
  '/marketplace-verify': () => import('./pages/MarketplaceVerify'),
}

// 読み込み済みの画面。React.lazy は使わず、取れてから描画する(切り替えの瞬間に「読み込み中」の画面を挟まないため)
const loaded = new Map<string, ComponentType>()
function loadPage(path: string): Promise<ComponentType> {
  const hit = loaded.get(path)
  if (hit) return Promise.resolve(hit)
  const loader = LOADERS[path]
  if (!loader) return Promise.resolve(NotFound)
  return loader().then(
    (m) => {
      loaded.set(path, m.default)
      return m.default
    },
    (e) => {
      // 作り直し(デプロイ)で、開きっぱなしのタブが古いファイル名を要求して取れなくなったとき: 1度だけ読み込み直す
      if (!sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, '1')
        window.location.reload()
        return new Promise<never>(() => {})
      }
      throw e
    },
  )
}

function NotFound() {
  return (
    <div className="relative grid min-h-dvh place-items-center text-white">
      <Sky />
      <div className="relative z-10 text-center">
        <p className="mb-3 text-sm text-white/70">ページが見つかりません</p>
        <Link to="/main" className="font-bold text-violet-300 underline">メインへ戻る</Link>
      </div>
    </div>
  )
}

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<unknown> } }
const canTransition = () =>
  typeof document !== 'undefined' && !!(document as ViewTransitionDoc).startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

let swapSeq = 0

/** 画面の入れ替えを、動き(View Transitions)つきで行う。対応していない端末では、そのまま入れ替える(本文のふわっと出る動きだけ) */
function swap(update: () => void, dir: string) {
  const doc = document as ViewTransitionDoc
  if (!canTransition()) {
    update()
    applyNavScroll()
    return
  }
  const root = document.documentElement
  const id = String(++swapSeq)
  root.dataset.navDir = dir
  root.dataset.navId = id
  const vt = doc.startViewTransition!(() => {
    flushSync(update) // 新しい画面を、この中で確実に描画し終える
    applyNavScroll()
  })
  // 素早く続けて移動したとき、前の移動の終了処理が、次の移動の向きの指定を消さないように、自分の指定だけを消す
  void vt.finished.finally(() => {
    if (root.dataset.navId === id) {
      delete root.dataset.navDir
      delete root.dataset.navId
    }
  })
}

/** 動きの向き。進む=左へ、戻る=右へ。下のタブどうしは、並びの順で左右。リダイレクトは重ねて消すだけ */
function direction(from: string, to: string): string {
  const type = getNavType()
  if (type === 'pop') return 'back'
  if (type === 'replace') return 'fade'
  const a = TAB_PATHS.indexOf(from), b = TAB_PATHS.indexOf(to)
  if (a !== -1 && b !== -1) return b > a ? 'tab-next' : 'tab-prev'
  return 'forward'
}

type Shown = { loc: Loc; Comp: ComponentType | null }

function Routes() {
  const live = useLocation() // ここは Provider の外なので、実際のURL
  // 表示中の画面。移動先を読み込み終わるまでは、いまの画面を出したままにする(白い画面・枠の消えるちらつきを避ける)
  const [shown, setShown] = useState<Shown>(() => ({ loc: parseLocation(live.full), Comp: null }))
  const moving = live.full !== shown.loc.full

  useEffect(() => {
    if (shown.Comp && live.full === shown.loc.full) return
    let cancelled = false
    const target = parseLocation(live.full)
    void loadPage(target.path).then((Comp) => {
      if (cancelled) return
      const first = shown.Comp === null // 最初の表示は動きなし
      const dir = direction(shown.loc.path, target.path)
      const update = () => setShown({ loc: target, Comp })
      if (first) update()
      else swap(update, dir)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.full])

  // 最初の画面が出たら、他の画面のファイルも空き時間に先に取っておく(移動が即座になる)。読み込み直しの目印も消す
  useEffect(() => {
    const t = window.setTimeout(() => sessionStorage.removeItem(RELOAD_KEY), 3000)
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500))
    idle(() => Object.keys(LOADERS).forEach((p) => void loadPage(p).catch(() => {})))
    return () => window.clearTimeout(t)
  }, [])

  const Comp = shown.Comp
  return (
    <>
      {/* 移動の読み込みに時間がかかるときだけ出る、上の細い線(すぐ終わるなら出ない) */}
      {moving && <div className="progress-bar" role="progressbar" aria-label="読み込み中" />}
      {Comp ? (
        <PageKeyCtx.Provider value={shown.loc.path}>
          <PageLocationCtx.Provider value={shown.loc}>
            {/* Shell を使わない画面(管理画面・404)は、全体を1つの塊として動かす。Shell の画面は、枠の中の本文が動く */}
            <div className="vt-full">
              <Comp />
            </div>
          </PageLocationCtx.Provider>
        </PageKeyCtx.Provider>
      ) : (
        <div className="relative grid min-h-dvh place-items-center text-white">
          <Sky />
        </div>
      )}
    </>
  )
}

export function App() {
  return (
    <SessionProvider>
      <DialogProvider>
        <ChromeProvider>
          <Routes />
        </ChromeProvider>
      </DialogProvider>
    </SessionProvider>
  )
}
