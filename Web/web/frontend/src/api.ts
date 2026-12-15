// 既存の Express API(同一オリジン、セッションCookie)を呼ぶだけの薄いラッパー。
export type Account = { uuid: string; player_name: string; type: string; balance: number | string }
export type Me = { id: number; email: string; is_admin?: boolean; accounts?: Account[]; corporate_accounts?: Account[] }

export async function fetchMe(): Promise<Me | null> {
  const res = await fetch('/api/user/me')
  if (res.status === 401) return null
  if (!res.ok) throw new Error('ユーザー情報の取得に失敗しました')
  return res.json()
}

export async function fetchCurrencyName(): Promise<string> {
  try {
    const res = await fetch('/api/site-config')
    if (!res.ok) return '円'
    return (await res.json()).currencyName || '円'
  } catch {
    return '円'
  }
}

export async function sendMoney(body: { from_uuid: string; to_player: string; amount: number }): Promise<string> {
  const res = await fetch('/api/wallet/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!data.success) throw new Error(data.error || '送金に失敗しました')
  return data.message as string
}

export const yen = (v: number | string) => Number(v || 0).toLocaleString('ja-JP')
