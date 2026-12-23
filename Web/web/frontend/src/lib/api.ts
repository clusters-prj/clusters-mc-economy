// 既存の Express API(同一オリジン・セッションCookie)を呼ぶ薄いラッパー。
export type Account = { uuid: string; player_name: string; type: string; balance: number | string; pay_name?: string }
export type Me = {
  id?: number
  email: string
  is_admin?: boolean
  /** 開発用: テスト連携を使えるか(サーバーで ENABLE_TEST_LINK=true + 管理者) */
  test_link?: boolean
  discord_id?: string | null
  /** 結びついている外部ログイン(google / discord) */
  login_providers?: string[]
  accounts?: Account[]
  corporate_accounts?: Account[]
}
export type SiteConfig = {
  communityUrl: string
  communityName: string
  discordUrl: string
  /** ソースコードの入手先(AGPL-3.0) */
  sourceUrl: string
  currencyName: string
  linkCommand: string
  /** ロゴの枠に入る文字(サイト名 = brandMark + brandText) */
  brandMark: string
  brandText: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any

/** 既存の fetchJson と同じ形: レスポンスが JSON でなくても落ちない */
export async function api(url: string, init: RequestInit & { json?: unknown } = {}): Promise<{ res: Response; data: Json }> {
  const { json, ...rest } = init
  if (json !== undefined) {
    rest.method ??= 'POST'
    rest.headers = { 'Content-Type': 'application/json', ...(rest.headers as Record<string, string>) }
    rest.body = JSON.stringify(json)
  }
  const res = await fetch(url, rest)
  let data: Json = {}
  try {
    data = await res.json()
  } catch {
    data = {}
  }
  return { res, data }
}

export const yen = (v: number | string | null | undefined) => Number(v || 0).toLocaleString('ja-JP')

export const fmtDate = (ts: string | number | Date) =>
  new Date(ts).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
