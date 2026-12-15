import { useState, type FormEvent } from 'react'

import { GlassInput } from '@/components/liquid-glass/glass-input'
import { api, type Json } from '@/lib/api'
import { ITEM_TYPE_LABELS_LONG } from '@/lib/market'
import { Btn, Card, Field, Muted } from '@/ui/ui'
import { Shell } from '@/ui/Shell'

export default function MarketplaceVerify() {
  const [nftId, setNftId] = useState('')
  const [code, setCode] = useState('')
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'ok' | 'ng' | 'err'; data?: Json; message?: string }>({ kind: 'idle' })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setState({ kind: 'busy' })
    try {
      const { res, data } = await api(`/api/marketplace/certificate/verify?nft_id=${encodeURIComponent(nftId.trim())}&code=${encodeURIComponent(code.trim())}`)
      if (!res.ok) throw new Error(data.error || '確認に失敗しました')
      setState(data.valid ? { kind: 'ok', data } : { kind: 'ng', message: data.reason || '古いスクリーンショットか、偽造の可能性があります。' })
    } catch (err) {
      setState({ kind: 'err', message: (err as Error).message })
    }
  }

  return (
    <Shell title="証明書を確認する" back="/marketplace" auth={false} nav={false}>
      <Card>
        <Muted className="leading-relaxed">
          見せられたスクリーンショットに書かれている「NFT ID」と「確認コード」を入力すると、それが本日時点で本物の証明書か確認できます。日付が変わるとコードは無効になるので、古いスクリーンショットの使い回しは弾かれます。
        </Muted>
      </Card>
      <Card>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <Field label="NFT ID">
            <GlassInput inputMode="numeric" required value={nftId} onValueChange={setNftId} clearLabel="入力を消す" />
          </Field>
          <Field label="確認コード（6桁）">
            <GlassInput className="text-center font-mono tracking-widest" inputMode="numeric" maxLength={6} required value={code} onValueChange={(v) => setCode(v.replace(/\D/g, ''))} clearable={false} />
          </Field>
          <Btn type="submit" variant="primary" size="lg" disabled={state.kind === 'busy'}>確認する</Btn>
        </form>
      </Card>
      {state.kind === 'busy' && <Muted className="text-center">確認中...</Muted>}
      {state.kind === 'ok' && state.data && (
        <Card className="space-y-1 text-center">
          <p className="text-lg font-black text-emerald-300">✔ 本物です（{state.data.checked_date}時点）</p>
          <p className="text-sm font-bold">{state.data.title}</p>
          <p className="text-xs text-white/60">
            {ITEM_TYPE_LABELS_LONG[state.data.item_type] ?? state.data.item_type} ・ #{state.data.serial_number}
            {state.data.edition_type === 'limited' ? ` / ${state.data.max_editions}` : ''}
          </p>
          <p className="text-xs text-white/60">所有者: {state.data.owner_name || '不明'}</p>
        </Card>
      )}
      {state.kind === 'ng' && (
        <Card className="space-y-1 text-center">
          <p className="text-lg font-black text-rose-300">✘ コードが一致しません</p>
          <p className="text-xs text-white/60">{state.message}</p>
        </Card>
      )}
      {state.kind === 'err' && <Card className="text-center text-xs text-rose-300">{state.message}</Card>}
    </Shell>
  )
}
