import { useEffect, type ReactNode } from 'react'

import { GlassTabs } from '@/components/liquid-glass'
import { goBack, Link, navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, Muted, useTitle } from './ui'

const TABS = [
  { value: '/main', label: 'ホーム' },
  { value: '/history', label: '履歴' },
  { value: '/marketplace', label: 'マーケット' },
  { value: '/pet-shop', label: 'ペット' },
  { value: '/arena', label: 'アリーナ' },
] as const

const ADMIN_TABS = [
  { value: '/admin', label: '管理トップ' },
  { value: '/admin/government', label: '政府' },
  { value: '/admin/shops', label: 'ショップ' },
  { value: '/arena-admin', label: 'アリーナ' },
  { value: '/build-admin', label: '建築量集計' },
  { value: '/tool-admin', label: 'ツール' },
  { value: '/admin/settings', label: '設定' },
] as const

export function Sky() {
  return <div className="sky" aria-hidden="true" />
}

function Footer() {
  const { site } = useSession()
  return (
    <footer className="relative z-10 pb-28 pt-8 text-center text-xs text-white/50 md:pb-24">
      {(site.communityUrl || site.discordUrl) && (
        <div className="mb-2 flex items-center justify-center gap-3 font-bold text-white/70">
          {site.communityUrl && (
            <a href={site.communityUrl} target="_blank" rel="noopener" className="hover:underline">
              {site.communityName}
            </a>
          )}
          {site.communityUrl && site.discordUrl && <span className="text-white/30">|</span>}
          {site.discordUrl && (
            <a href={site.discordUrl} target="_blank" rel="noopener" className="hover:underline">
              Discord
            </a>
          )}
        </div>
      )}
      <div className="mx-auto mt-1 max-w-xs border-t border-white/10 px-6 pt-3 leading-relaxed">
        <p className="text-[11px] font-semibold tracking-wide text-white/60">&copy; 2026 Clusters MC Economy / clusters-prj.com</p>
        {/* 句の切れ目でだけ折り返す(最後の行に1〜2文字だけ残らないように) */}
        <p className="mt-1 text-[11px] text-white/40">
          <span className="inline-block">表示される通貨は仮想のものであり、</span>
          <span className="inline-block">現実での取引に使用できるものではありません。</span>
        </p>
        <p className="mt-3">
          <a className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/50 hover:bg-white/10 hover:text-white/80" href="/main?classic=1">
            従来の表示で開く
          </a>
        </p>
      </div>
    </footer>
  )
}

type ShellProps = {
  title: string
  children: ReactNode
  /** 戻るボタン(直前の画面に戻れなければ、ここへ移動)。タブ画面には付けない */
  back?: string
  /** ログインが要らない画面(ログイン・再設定)は false */
  auth?: boolean
  /** 下部タブ(ホーム・履歴…)を出すか。既定は auth と同じ */
  nav?: boolean
  /** 幅を広げる(PCで2〜3列にする画面) */
  wide?: boolean
}

/** 一般向け画面の枠: 夜空の背景・ヘッダー・本文・フッター・下部タブ */
export function Shell({ title, children, back, auth = true, nav = auth, wide = false }: ShellProps) {
  const { loading, user, logout } = useSession()
  const { path } = useLocation()
  useTitle(title)

  useEffect(() => {
    if (auth && !loading && !user) navigate('/login', { replace: true })
  }, [auth, loading, user])

  const tabValue = TABS.some((t) => t.value === path) ? path : null

  return (
    <div className="relative min-h-dvh text-white">
      <Sky />
      <header className="sticky top-0 z-30 border-b border-white/10 bg-indigo-950/40 backdrop-blur-xl">
        <div className={`mx-auto flex items-center justify-between gap-2 px-4 py-2.5 ${wide ? 'max-w-md md:max-w-5xl' : 'max-w-md md:max-w-3xl'}`}>
          <div className="flex min-w-0 items-center gap-1">
            {back && (
              <button
                aria-label="戻る"
                onClick={() => goBack(back)}
                className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-xl text-2xl leading-none text-white/80 active:bg-white/10"
              >
                ←
              </button>
            )}
            {back ? (
              <h1 className="whitespace-nowrap truncate text-lg font-black">{title}</h1>
            ) : (
              <Link to="/main" className="flex items-center gap-2 whitespace-nowrap text-xl font-black tracking-tight">
                <span className="rounded-lg bg-violet-500 px-2 py-0.5 shadow-lg shadow-violet-900/50">MC</span>
                <span>{title === 'メイン' || !auth ? 'ペイ' : title}</span>
              </Link>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {user?.is_admin && (
              <Btn size="sm" onClick={() => navigate('/admin')}>
                管理
              </Btn>
            )}
            {!user && !loading && auth === false && nav && (
              <Btn size="sm" variant="primary" onClick={() => navigate('/login')}>
                ログイン
              </Btn>
            )}
            {user && (
              <>
                <Btn size="sm" onClick={() => navigate('/settings')}>
                  設定
                </Btn>
                {/* スマホは幅が狭いので、ログアウトは設定画面に置く */}
                <span className="hidden md:inline-flex">
                  <Btn size="sm" onClick={() => void logout()}>
                    ログアウト
                  </Btn>
                </span>
              </>
            )}
          </div>
        </div>
      </header>

      <main className={`relative z-10 mx-auto flex w-full flex-col gap-5 px-4 py-6 ${wide ? 'max-w-md md:max-w-5xl' : 'max-w-md md:max-w-3xl'}`}>
        {auth && (loading || !user) ? <Muted className="py-10 text-center">読み込み中...</Muted> : children}
      </main>

      <Footer />

      {nav && (
        <nav
          className="fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          aria-label="主要ナビゲーション"
        >
          {/* すりガラス(後ろの文字は、読めないほどぼかす)。画面が狭い/文字が大きい端末では、はみ出さず横にスクロールする */}
          <div className="max-w-full overflow-x-auto rounded-full border border-white/20 bg-white/[0.07] shadow-lg shadow-black/30 backdrop-blur-2xl backdrop-saturate-150 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <GlassTabs<string>
              aria-label="主要ナビゲーション"
              size="md"
              value={tabValue}
              onValueChange={(v) => navigate(v)}
              options={TABS.map((t) => ({ value: t.value, label: t.label }))}
            />
          </div>
        </nav>
      )}
    </div>
  )
}

/** 管理画面の枠: 専用ナビ(横スクロール)つき。管理者以外には入れない */
export function AdminShell({ title, children, wide = true }: { title: string; children: ReactNode; wide?: boolean }) {
  const { loading, user, logout } = useSession()
  const { path } = useLocation()
  useTitle(`${title}（管理）`)

  useEffect(() => {
    if (!loading && !user) navigate('/login', { replace: true })
  }, [loading, user])

  const width = wide ? 'max-w-md md:max-w-5xl' : 'max-w-md md:max-w-3xl'
  return (
    <div className="relative min-h-dvh text-white">
      <Sky />
      <header className="sticky top-0 z-30 border-b border-white/10 bg-indigo-950/40 backdrop-blur-xl">
        <div className={`mx-auto flex items-center justify-between gap-2 px-4 py-2.5 ${width}`}>
          <div className="flex min-w-0 items-center gap-1">
            <button
              aria-label="戻る"
              onClick={() => goBack('/main')}
              className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-xl text-2xl leading-none text-white/80 active:bg-white/10"
            >
              ←
            </button>
            <h1 className="truncate text-lg font-black">{title}</h1>
          </div>
          <Btn size="sm" onClick={() => void logout()}>
            ログアウト
          </Btn>
        </div>
      </header>
      <main className={`relative z-10 mx-auto flex w-full flex-col gap-5 px-4 py-5 ${width}`}>
        {loading || !user ? (
          <Muted className="py-10 text-center">読み込み中...</Muted>
        ) : !user.is_admin ? (
          <Card>
            <p className="text-center text-sm text-white/70">管理者権限がありません</p>
          </Card>
        ) : (
          <>
            <div className="-mx-4 overflow-x-auto px-4 pb-1">
              <div className="inline-block min-w-max">
                <GlassTabs<string>
                  aria-label="管理メニュー"
                  size="md"
                  value={ADMIN_TABS.some((t) => t.value === path) ? path : null}
                  onValueChange={(v) => navigate(v)}
                  options={ADMIN_TABS.map((t) => ({ value: t.value, label: t.label }))}
                />
              </div>
            </div>
            {children}
          </>
        )}
      </main>
      <div className="relative z-10 pb-10 text-center text-xs text-white/40">&copy; 2026 Clusters MC Economy</div>
    </div>
  )
}
