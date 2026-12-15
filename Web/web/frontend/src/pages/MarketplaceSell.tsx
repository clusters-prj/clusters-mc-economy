import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api, yen, type Account, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Field, Heading, Muted, NativeInput, NativeSelect, Pill, Textarea } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

const STATUS: Record<string, { text: string; tone: 'green' | 'amber' | 'gray' }> = {
  active: { text: '公開中', tone: 'green' },
  paused: { text: '一時停止', tone: 'amber' },
  removed: { text: '削除済み', tone: 'gray' },
}

export default function MarketplaceSell() {
  const { user, site } = useSession()
  const dialogs = useDialogs()
  const formRef = useRef<HTMLFormElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [seller, setSeller] = useState('')
  const [itemType, setItemType] = useState('world_data')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [editionType, setEditionType] = useState('unique')
  const [maxEditions, setMaxEditions] = useState('')
  const [toolCode, setToolCode] = useState('')
  const [tools, setTools] = useState<Json[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [mine, setMine] = useState<Json[]>([])

  const accounts: Account[] = [...(user?.accounts ?? []), ...(user?.corporate_accounts ?? [])]
  const sellerUuid = seller || accounts[0]?.uuid || ''
  const isTool = itemType === 'tool'

  const loadMine = useCallback(async () => {
    const { res, data } = await api('/api/marketplace/my-listings')
    if (res.ok) setMine(Array.isArray(data) ? data : [])
  }, [])
  useEffect(() => void loadMine(), [loadMine])

  // ツール(item_type='tool')はファイルの代わりに、管理者が登録済みのツールから選ぶ
  useEffect(() => {
    if (!isTool || tools) return
    void (async () => {
      const { res, data } = await api('/api/marketplace/tool-catalog')
      setTools(res.ok && Array.isArray(data) ? data : [])
      if (res.ok && data.length > 0) setToolCode(data[0].tool_code)
    })()
  }, [isTool, tools])

  // 出品前に、選んだ設計図JSONの中身をその場でプレビューできる(サーバーには送らない)
  async function previewBlueprint() {
    const file = fileRef.current?.files?.[0]
    if (!file) return void dialogs.alert('先に設計図ファイル（.json）を選択してください')
    try {
      const parsed = JSON.parse(await file.text())
      if (!parsed || !Array.isArray(parsed.blocks)) throw new Error('{ name, blocks: [...] } の形式が必要です')
      // window.open に noopener を付けると sessionStorage は共有されないので、タブ間で共有される localStorage を使う
      localStorage.setItem('mce_blueprint_preview', JSON.stringify(parsed))
      window.open('/marketplace-preview?source=session', '_blank', 'noopener')
    } catch (e) {
      void dialogs.alert('プレビューできませんでした: ' + (e as Error).message)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      // multer は multipart を順に処理するので、フィールドは file / preview_image より前に append すること
      const fd = new FormData()
      fd.append('seller_uuid', sellerUuid)
      fd.append('item_type', itemType)
      fd.append('title', title)
      fd.append('description', description)
      fd.append('price', price)
      fd.append('edition_type', editionType)
      if (editionType === 'limited') fd.append('max_editions', maxEditions)
      const form = formRef.current!
      if (isTool) fd.append('tool_code', toolCode)
      else {
        const f = (form.elements.namedItem('file') as HTMLInputElement).files?.[0]
        if (f) fd.append('file', f)
      }
      const p = (form.elements.namedItem('preview_image') as HTMLInputElement).files?.[0]
      if (p) fd.append('preview_image', p)
      const res = await fetch('/api/marketplace/listings', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (data.success) {
        await dialogs.alert('出品しました')
        form.reset()
        setTitle(''); setDescription(''); setPrice(''); setMaxEditions('')
        await loadMine()
      } else await dialogs.alert('出品失敗: ' + (data.error || '不明なエラー'))
    } catch (err) {
      void dialogs.alert('出品に失敗しました: ' + (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function setStatus(id: number, status: string) {
    const { data } = await api(`/api/marketplace/listings/${id}/status`, { method: 'PATCH', json: { status } })
    if (!data.success) return void dialogs.alert(data.error || '更新に失敗しました')
    await loadMine()
  }

  return (
    <Shell title="出品する" back="/marketplace" wide>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <Card>
          <form ref={formRef} className="flex flex-col gap-4" onSubmit={submit}>
            <Field label="出品元アカウント">
              <NativeSelect value={sellerUuid} onChange={(e) => setSeller(e.target.value)} required>
                {accounts.length === 0 && <option value="">連携済みアカウントがありません</option>}
                {accounts.map((a) => <option key={a.uuid} value={a.uuid}>{a.player_name} ({a.type})</option>)}
              </NativeSelect>
            </Field>
            <Field label="種別">
              <NativeSelect value={itemType} onChange={(e) => setItemType(e.target.value)} required>
                <option value="world_data">ワールド/建築データ（.zip / .schematic / .schem / .litematic、200MBまで）</option>
                <option value="skin">スキン（.png、2MBまで）</option>
                <option value="media">画像・動画（png/jpg/gif/webp/mp4/webm、100MBまで）</option>
                <option value="blueprint">CustomMobs設計図（.json、1MBまで）</option>
                <option value="tool">便利アイテム（ツール）</option>
              </NativeSelect>
            </Field>
            {isTool && (
              <Field label="ツール" hint="ここに表示されるのは管理者が登録済みのツールのみです。中身(見た目・機能)は出品者側では変更できません。">
                <NativeSelect value={toolCode} onChange={(e) => setToolCode(e.target.value)} required>
                  {tools?.length === 0 && <option value="">現在出品できるツールがありません</option>}
                  {tools?.map((t) => <option key={t.tool_code} value={t.tool_code}>{t.description ? `${t.display_name}（${t.description}）` : t.display_name}</option>)}
                </NativeSelect>
              </Field>
            )}
            <Field label="タイトル">
              <GlassInput maxLength={100} required value={title} onValueChange={setTitle} clearLabel="入力を消す" />
            </Field>
            <Field label="説明">
              <Textarea rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label={`価格（${site.currencyName}）`} hint="ショップ取引と同じ税率が販売時に差し引かれます。受け取れるのは価格から税額を引いた分になります。">
              <NativeInput type="number" min={1} required value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label="発行形式">
              <NativeSelect value={editionType} onChange={(e) => setEditionType(e.target.value)}>
                <option value="unique">1点物（最初に購入した1人だけ）</option>
                <option value="limited">限定数</option>
                <option value="unlimited">無制限</option>
              </NativeSelect>
            </Field>
            {editionType === 'limited' && (
              <Field label="限定数">
                <NativeInput type="number" min={1} required value={maxEditions} onChange={(e) => setMaxEditions(e.target.value)} />
              </Field>
            )}
            {!isTool && (
              <Field label="アップロードするファイル">
                <input ref={fileRef} type="file" name="file" required />
                {itemType === 'blueprint' && <Btn size="sm" type="button" onClick={previewBlueprint} className="mt-2">アップロード内容をプレビュー</Btn>}
              </Field>
            )}
            <Field label="プレビュー画像（任意・png/jpg/webp、5MBまで）">
              <input type="file" name="preview_image" accept=".png,.jpg,.jpeg,.webp" />
            </Field>
            <Btn type="submit" variant="primary" size="lg" disabled={busy || accounts.length === 0}>{busy ? '出品中...' : '出品する'}</Btn>
          </form>
        </Card>

        <Card>
          <Heading>自分の出品</Heading>
          {mine.length === 0 ? (
            <Muted>まだ出品していません。</Muted>
          ) : (
            <ul className="flex flex-col gap-2">
              {mine.map((l) => {
                const st = STATUS[l.status] ?? STATUS.active
                return (
                  <li key={l.id} className="rounded-xl bg-black/20 px-3 py-2">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <b className="truncate">{l.title}</b>
                      <Pill tone={st.tone}>{st.text}</Pill>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-white/50">
                      <span>{yen(l.price)} {site.currencyName} ・ 発行数 {l.minted_count}{l.edition_type === 'limited' ? ` / ${l.max_editions}` : ''}</span>
                      <span className="flex gap-3 font-bold text-violet-300">
                        {l.status === 'active' && <button onClick={() => setStatus(l.id, 'paused')}>一時停止</button>}
                        {l.status === 'paused' && <button onClick={() => setStatus(l.id, 'active')}>再開</button>}
                        {l.status !== 'removed' && (
                          <button
                            className="text-rose-300"
                            onClick={async () => {
                              if (await dialogs.confirm('この出品を削除しますか？（購入済みの人はダウンロードを続けられます）', { okLabel: '削除する', danger: true })) await setStatus(l.id, 'removed')
                            }}
                          >
                            削除
                          </button>
                        )}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>
    </Shell>
  )
}
