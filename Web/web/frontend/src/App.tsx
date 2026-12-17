import { lazy, Suspense, useDeferredValue, useEffect, useMemo, type ComponentType } from 'react'

import { DialogProvider } from '@/lib/dialogs'
import { Link, PageLocationCtx, parseLocation, useLocation } from '@/lib/router'
import { SessionProvider } from '@/lib/session'
import { ChromeProvider, PageKeyCtx, Sky } from '@/ui/Shell'

// 画面ごとに分割して読み込む(最初に開く画面だけ取得する)
const loaders: Array<() => Promise<unknown>> = []
const RELOAD_KEY = 'mce:chunk-reload'
const page = (loader: () => Promise<{ default: ComponentType }>) => {
  loaders.push(loader)
  return lazy(() =>
    loader().catch((e) => {
      // 作り直し(デプロイ)で、開きっぱなしのタブが古いファイル名を要求して取れなくなったとき: 1度だけ読み込み直す
      if (!sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, '1')
        window.location.reload()
        return new Promise<never>(() => {})
      }
      throw e
    }),
  )
}

const ROUTES: Record<string, ReturnType<typeof page>> = {
  '/': page(() => import('./pages/Main')),
  '/main': page(() => import('./pages/Main')),
  '/login': page(() => import('./pages/Login')),
  '/reset-password': page(() => import('./pages/ResetPassword')),
  '/history': page(() => import('./pages/History')),
  '/settings': page(() => import('./pages/Settings')),
  '/pet-shop': page(() => import('./pages/PetShop')),
  '/arena': page(() => import('./pages/Arena')),
  '/admin': page(() => import('./pages/Admin')),
  '/admin/government': page(() => import('./pages/AdminGovernment')),
  '/admin/settings': page(() => import('./pages/AdminSettings')),
  '/arena-admin': page(() => import('./pages/ArenaAdmin')),
  '/build-admin': page(() => import('./pages/BuildAdmin')),
  '/tool-admin': page(() => import('./pages/ToolAdmin')),
  '/shops': page(() => import('./pages/Shops')),
  '/admin/shops': page(() => import('./pages/AdminShops')),
  '/marketplace': page(() => import('./pages/Marketplace')),
  '/marketplace-item': page(() => import('./pages/MarketplaceItem')),
  '/marketplace-sell': page(() => import('./pages/MarketplaceSell')),
  '/my-collection': page(() => import('./pages/MyCollection')),
  '/marketplace-certificate': page(() => import('./pages/MarketplaceCertificate')),
  '/marketplace-verify': page(() => import('./pages/MarketplaceVerify')),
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

function Routes() {
  const live = useLocation() // ここは Provider の外なので、実際のURL
  // 移動先の画面を読み込む間は、いまの画面を出したままにする(白い画面・枠の消えるちらつきを避ける)
  const deferredFull = useDeferredValue(live.full)
  const loc = useMemo(() => parseLocation(deferredFull), [deferredFull])
  const shown = loc.path
  const Page = ROUTES[shown]
  const moving = deferredFull !== live.full

  // 画面の読み込みが成功したら、読み込み直しの目印を消す。あいたあと、他の画面のファイルも先に取っておく(移動が即座になる)
  useEffect(() => {
    const t = window.setTimeout(() => sessionStorage.removeItem(RELOAD_KEY), 3000)
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500))
    idle(() => loaders.forEach((l) => void l().catch(() => {})))
    return () => window.clearTimeout(t)
  }, [])

  return (
    <>
      {/* 移動の読み込み中だけ出る、上の細い線 */}
      {moving && <div className="progress-bar" role="progressbar" aria-label="読み込み中" />}
      {!Page ? (
        <NotFound />
      ) : (
        <PageKeyCtx.Provider value={shown}>
          <PageLocationCtx.Provider value={loc}>
          <Suspense
            fallback={
              <div className="relative grid min-h-dvh place-items-center text-white">
                <Sky />
              </div>
            }
          >
            <Page />
          </Suspense>
          </PageLocationCtx.Provider>
        </PageKeyCtx.Provider>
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
