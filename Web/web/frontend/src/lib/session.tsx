import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, type Me, type SiteConfig } from './api'
import { navigate } from './router'

type SessionState = {
  loading: boolean
  user: Me | null
  site: SiteConfig
  /** ユーザー情報を取得し直す(送金・連携の後など) */
  reload: () => Promise<Me | null>
  logout: () => Promise<void>
}

// サイト名(ロゴ)は、サーバーが index.html に埋め込んだ値を最初から使う(設定を取りに行く間に「MC」が一瞬出ないように)
const boot = (typeof window !== 'undefined' && (window as unknown as { __MCE_BRAND__?: Partial<SiteConfig> }).__MCE_BRAND__) || {}
const defaultSite: SiteConfig = {
  communityUrl: '',
  communityName: 'コミュニティサイト',
  discordUrl: '',
  sourceUrl: 'https://github.com/clusters-prj/clusters-mc-economy',
  currencyName: '円',
  linkCommand: '/mce link',
  brandMark: boot.brandMark || 'MC',
  brandText: boot.brandText ?? 'ペイ',
}
const Ctx = createContext<SessionState | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<Me | null>(null)
  const [site, setSite] = useState<SiteConfig>(defaultSite)

  const reload = useCallback(async () => {
    const { res, data } = await api('/api/user/me')
    const me = res.ok ? (data as Me) : null
    setUser(me)
    return me
  }, [])

  useEffect(() => {
    void (async () => {
      const [, cfg] = await Promise.all([reload().catch(() => null), api('/api/site-config')])
      if (cfg.res.ok) setSite({ ...defaultSite, ...cfg.data })
      setLoading(false)
    })()
  }, [reload])

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' })
    setUser(null)
    navigate('/login')
  }, [])

  const value = useMemo(() => ({ loading, user, site, reload, logout }), [loading, user, site, reload, logout])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const v = useContext(Ctx)
  if (!v) throw new Error('SessionProvider がありません')
  return v
}
