import { useCallback, useEffect, useState } from 'react'

import { api, type Json } from '@/lib/api'
import { Btn, Card, Muted, NativeInput, NativeSelect, Notice } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'
import { useSession } from '@/lib/session'

type Item = {
  key: string; label: string; description: string; type: string; options: string[] | null
  min: number | null; max: number | null; apply: string; value: string; updated_by: string | null
}
type Group = { id: string; label: string; items: Item[] }

export default function AdminSettings() {
  const { user } = useSession()
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [orig, setOrig] = useState<Record<string, string>>({})
  const [vals, setVals] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { res, data } = await api('/api/admin/settings')
    if (!res.ok) return setMsg({ ok: false, text: (data as Json).error || '設定の取得に失敗しました' })
    const gs = data.groups as Group[]
    const v: Record<string, string> = {}
    gs.forEach((g) => g.items.forEach((i) => (v[i.key] = i.value)))
    setGroups(gs)
    setOrig(v)
    setVals(v)
  }, [])
  useEffect(() => {
    if (user?.is_admin) void load()
  }, [user?.is_admin, load])

  async function save() {
    const changed = Object.fromEntries(Object.entries(vals).filter(([k, v]) => v !== orig[k]))
    if (Object.keys(changed).length === 0) return setMsg({ ok: true, text: '変更はありません' })
    setBusy(true)
    try {
      const { res, data } = await api('/api/admin/settings', { method: 'PUT', json: { values: changed } })
      if (!res.ok) return setMsg({ ok: false, text: data.error || '保存に失敗しました' })
      await load()
      setMsg({ ok: true, text: `${data.changed.length} 件を保存しました（Minecraft 側は最大30秒で反映）` })
    } finally {
      setBusy(false)
    }
  }

  const set = (k: string, v: string) => setVals((cur) => ({ ...cur, [k]: v }))

  const input = (i: Item) => {
    const v = vals[i.key] ?? ''
    if (i.type === 'bool')
      return (
        <NativeSelect value={v} onChange={(e) => set(i.key, e.target.value)}>
          <option value="true">オン</option>
          <option value="false">オフ</option>
        </NativeSelect>
      )
    if (i.type === 'enum')
      return (
        <NativeSelect value={v} onChange={(e) => set(i.key, e.target.value)}>
          {i.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </NativeSelect>
      )
    if (i.type === 'int' || i.type === 'number')
      return <NativeInput type="number" step={i.type === 'int' ? 1 : 0.01} min={i.min ?? undefined} max={i.max ?? undefined} value={v} onChange={(e) => set(i.key, e.target.value)} />
    return <NativeInput type="text" value={v} onChange={(e) => set(i.key, e.target.value)} />
  }

  return (
    <AdminShell title="設定" wide={false}>
      <Muted className="leading-relaxed">
        ここで変更した設定は、Web と全 Minecraft サーバーに共通で反映されます（Minecraft 側は最大30秒後）。DB 接続情報・メール(SMTP)・管理者メールなどの秘密情報は、各サーバーの設定ファイルで管理します。
      </Muted>
      {msg && <Notice tone={msg.ok ? 'info' : 'error'}>{msg.text}</Notice>}
      {!groups && !msg && <Muted className="py-6 text-center">読み込み中...</Muted>}
      {groups?.map((g) => (
        <details key={g.id} open={g.id !== 'messages'}>
          <summary className="mb-2 cursor-pointer select-none text-sm font-black text-white">{g.label}</summary>
          <Card>
            <div className="flex flex-col gap-4">
              {g.items.map((i) => (
                <label key={i.key} className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-white/80">
                    {i.label} <span className="ml-1 font-normal text-white/30">{i.key}</span>
                  </span>
                  {input(i)}
                  {(i.description || i.apply === 'restart' || i.updated_by) && (
                    <span className="text-[11px] text-white/50">
                      {[i.description, i.apply === 'restart' ? '反映にはサーバー再起動が必要' : '', i.updated_by ? `最終更新: ${i.updated_by}` : ''].filter(Boolean).join(' / ')}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </Card>
        </details>
      ))}
      {groups && (
        <div className="sticky bottom-3 z-20">
          <Btn variant="primary" size="lg" disabled={busy} onClick={save} className="w-full">変更を保存</Btn>
        </div>
      )}
    </AdminShell>
  )
}
