import { lazy, Suspense, type ComponentType } from 'react'

import { DialogProvider } from '@/lib/dialogs'
import { Link, useLocation } from '@/lib/router'
import { SessionProvider } from '@/lib/session'
import { Sky } from '@/ui/Shell'

// 画面ごとに分割して読み込む(最初に開く画面だけ取得する)
const page = (loader: () => Promise<{ default: ComponentType }>) => lazy(loader)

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
  const { path } = useLocation()
  const Page = ROUTES[path]
  if (!Page) return <NotFound />
  return (
    <Suspense fallback={<div className="relative min-h-dvh"><Sky /></div>}>
      <Page />
    </Suspense>
  )
}

export function App() {
  return (
    <SessionProvider>
      <DialogProvider>
        <Routes />
      </DialogProvider>
    </SessionProvider>
  )
}
