import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { GlassCard, GlassTabs } from '@/components/liquid-glass'
import { goBack, Link, navigate, useLocation } from '@/lib/router'
import { useSession } from '@/lib/session'
import { Btn, Card, GLASS_BLUR, GLASS_OPTICS, GLASS_TINT, Muted, useTitle } from './ui'

const TABS = [
  { value: '/main', label: 'ホーム' },
  { value: '/history', label: '履歴' },
  { value: '/marketplace', label: 'マーケット' },
  { value: '/pet-shop', label: 'ペット' },
  { value: '/arena', label: 'アリーナ' },
] as const

/** 下のタブの並び(タブどうしの移動で、動きの左右を決める) */
export const TAB_PATHS: string[] = TABS.map((t) => t.value)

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
        <p className="text-[11px] font-semibold tracking-wide text-white/60">
          <span className="inline-block">Powered by Clusters MC Economy</span>{' / '}
          <a href={site.sourceUrl} target="_blank" rel="noopener" className="inline-block underline hover:text-white/80">
            ソースコード (AGPL-3.0)
          </a>
        </p>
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

// ── 枠(ヘッダー・背景・フッター・下部タブ)は、画面を移っても作り直さず、1つを使い回す ──
// 各画面は <Shell> で「タイトル・戻る・幅」を枠に伝え、本文だけを枠の中(slot)へ差し込む(portal)。
// こうしないと、移動のたびにヘッダーやナビが一瞬消えて作り直され、ちらつく。
type ChromeProps = { title: string; back?: string; auth: boolean; nav: boolean; wide: boolean; gated: boolean }
type ChromeApi = {
  slot: HTMLElement | null
  register: (p: ChromeProps) => void
  /** Shell が出ている間は枠を残す。戻り値を呼ぶと解除(続けて別の Shell が出なければ枠を消す) */
  acquire: () => () => void
}
const ChromeCtx = createContext<ChromeApi | null>(null)
/** いま表示している画面の識別(移動中は古い画面のまま。本文のふわっと出る動きを、画面が切り替わった時にだけ行う) */
export const PageKeyCtx = createContext('')

const shallowEqual = (a: ChromeProps | null, b: ChromeProps | null) =>
  a === b || (!!a && !!b && (Object.keys(a) as (keyof ChromeProps)[]).every((k) => a[k] === b[k]))

export function ChromeProvider({ children }: { children: ReactNode }) {
  const [props, setProps] = useState<ChromeProps | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const active = useRef(0)

  const register = useCallback((p: ChromeProps) => {
    setProps((prev) => (shallowEqual(prev, p) ? prev : p))
  }, [])
  // 画面が切り替わる瞬間は、古い Shell の解除と新しい Shell の取得が続けて起きる。続けて取得されなかったときだけ枠を消す
  const acquire = useCallback(() => {
    active.current += 1
    return () => {
      active.current -= 1
      queueMicrotask(() => {
        if (active.current === 0) setProps(null)
      })
    }
  }, [])
  const api = useMemo<ChromeApi>(() => ({ slot, register, acquire }), [slot, register, acquire])

  return (
    <ChromeCtx.Provider value={api}>
      {children}
      {props && <ChromeFrame props={props} setSlot={setSlot} />}
    </ChromeCtx.Provider>
  )
}

function ChromeFrame({ props, setSlot }: { props: ChromeProps; setSlot: (el: HTMLElement | null) => void }) {
  const { loading, user, logout, site } = useSession()
  const { path } = useLocation()
  const { title, back, auth, nav, wide, gated } = props
  const tabValue = TABS.some((t) => t.value === path) ? path : null
  const width = wide ? 'max-w-md md:max-w-5xl' : 'max-w-md md:max-w-3xl'

  // ログインの確認が終わるまで(または未ログインでログイン画面へ飛ばす間)は、背景と「読み込み中」だけ。ホームなどの枠は見せない
  if (gated) {
    return (
      <div className="relative grid min-h-dvh place-items-center text-white">
        <Sky />
        <Muted className="relative z-10">読み込み中...</Muted>
      </div>
    )
  }

  return (
    <div className="relative flex min-h-dvh flex-col text-white">
      <Sky />
      <header className="vt-header sticky top-0 z-30 border-b border-white/10 bg-indigo-950/40 backdrop-blur-xl">
        {/* 高さは固定(戻るボタンの有無・ボタンの表示で、ヘッダーの大きさが変わらないように) */}
        <div className={`mx-auto flex h-14 items-center justify-between gap-2 px-4 ${width}`}>
          <div className="flex min-w-0 items-center gap-1">
            {back && (
              <button
                aria-label="戻る"
                onClick={() => goBack(back)}
                className="-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-2xl leading-none text-white/80 active:bg-white/10"
              >
                ←
              </button>
            )}
            {back ? (
              <h1 className="truncate whitespace-nowrap text-lg font-black">{title}</h1>
            ) : (
              <Link to="/main" className="flex items-center gap-2 whitespace-nowrap text-xl font-black tracking-tight">
                <span className="rounded-lg bg-violet-500 px-2 py-0.5 shadow-lg shadow-violet-900/50">{site.brandMark}</span>
                <span>{title === 'メイン' || !auth ? site.brandText : title}</span>
              </Link>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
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

      <main ref={setSlot} className={`vt-page relative z-10 mx-auto w-full flex-1 px-4 py-6 ${width}`} />

      <Footer />

      {nav && (
        <nav
          className="vt-nav fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          aria-label="主要ナビゲーション"
        >
          {/* ナビ自体もガラス(後ろの文字は、ぼかして曲げるので重ならない)。収まらない端末でも、動かさない */}
          <GlassCard tint={GLASS_TINT} blur={GLASS_BLUR + 3} optics={GLASS_OPTICS} className="max-w-full rounded-full p-1">
            <GlassTabs<string>
              aria-label="主要ナビゲーション"
              size="nav"
              value={tabValue}
              onValueChange={(v) => navigate(v)}
              options={TABS.map((t) => ({ value: t.value, label: t.label }))}
            />
          </GlassCard>
        </nav>
      )}
    </div>
  )
}

/** 一般向け画面の枠。ヘッダー・背景・フッター・下部タブは、画面を移っても使い回す(ChromeProvider)。ここでは本文だけを渡す */
export function Shell({ title, children, back, auth = true, nav = auth, wide = false }: ShellProps) {
  const chrome = useContext(ChromeCtx)
  const pageKey = useContext(PageKeyCtx)
  const { loading, user } = useSession()
  useTitle(title)
  const gated = auth && (loading || !user)

  useEffect(() => {
    if (auth && !loading && !user) navigate('/login', { replace: true })
  }, [auth, loading, user])

  // 描画の前に、タイトルや幅を枠へ伝える(伝え終わる前の枠を一瞬でも見せない)
  useLayoutEffect(() => {
    chrome?.register({ title, back, auth, nav, wide, gated })
  }, [chrome?.register, title, back, auth, nav, wide, gated]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => chrome?.acquire(), []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!chrome?.slot || gated) return null
  return createPortal(
    <div key={pageKey} className="page-enter flex flex-col gap-5">
      {children}
    </div>,
    chrome.slot,
  )
}

/** 管理画面の枠: 専用ナビ(横スクロール)つき。管理者以外には入れない */
export function AdminShell({ title, children, wide = true }: { title: string; children: ReactNode; wide?: boolean }) {
  const { loading, user, logout } = useSession()
  const { path } = useLocation()
  useTitle(`${title}（管理）`)
  // スクロールバーを出さないので、狭い画面でも、いま開いているタブが見える位置から始める
  const menuRef = useCallback((el: HTMLDivElement | null) => {
    const tab = el?.querySelector('[data-glass-highlight]')?.parentElement
    if (!el || !tab) return
    const box = el.getBoundingClientRect(), t = tab.getBoundingClientRect()
    el.scrollLeft += t.left + t.width / 2 - (box.left + box.width / 2)
  }, [])

  useEffect(() => {
    if (!loading && !user) navigate('/login', { replace: true })
  }, [loading, user])

  const width = wide ? 'max-w-md md:max-w-5xl' : 'max-w-md md:max-w-3xl'
  // ログインの確認が終わるまで(未ログインなら、ログイン画面へ飛ばす間)は、管理画面の枠を見せない
  if (loading || !user) {
    return (
      <div className="relative grid min-h-dvh place-items-center text-white">
        <Sky />
        <Muted className="relative z-10">読み込み中...</Muted>
      </div>
    )
  }
  return (
    <div className="relative min-h-dvh text-white">
      <Sky />
      <header className="sticky top-0 z-30 border-b border-white/10 bg-indigo-950/40 backdrop-blur-xl">
        <div className={`mx-auto flex h-14 items-center justify-between gap-2 px-4 ${width}`}>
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
            {/* 横にだけ動かす。タブが動く間はガラスが上下にはみ出すので、縦も auto だとスクロールバーの矢印が一瞬出る。
                上下の余白は、そのガラスが切れて見えないようにするため */}
            <div ref={menuRef} className="-mx-4 -my-3 overflow-x-auto overflow-y-hidden px-4 pb-4 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
