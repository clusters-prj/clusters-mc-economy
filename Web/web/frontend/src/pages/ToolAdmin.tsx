import { useEffect, useState } from 'react'

import { api, type Json } from '@/lib/api'
import { useDialogs } from '@/lib/dialogs'
import { useSession } from '@/lib/session'
import { Btn, Card, Field, Heading, Muted, NativeInput, Textarea } from '@/ui/ui'
import { AdminShell } from '@/ui/Shell'

// このページは YAML/Skript のテキストを生成するだけで、DB やサーバーのファイルには一切書き込まない
// (Web とマイクラサーバーは別マシンのため、物理的に書き込めない)。生成されたテキストは管理者が手動でサーバーに置く。
const q = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'

function buildYaml(v: { material: string; displayName: string; lore: string[]; cmd: string; description: string }) {
  let y = `material: ${v.material}\ndisplay_name: ${q(v.displayName)}\n`
  if (v.lore.length) y += 'lore:\n' + v.lore.map((l) => `  - ${q(l)}\n`).join('')
  if (v.cmd !== '') y += `custom_model_data: ${v.cmd}\n`
  if (v.description) y += `description: ${q(v.description)}\n`
  return y
}

// Skript のアイテム名は Bukkit の Material 名と表記が違う。アンダースコアを空白にするだけの目安なので、必ず確認すること
function buildSkript(toolCode: string, material: string, displayName: string) {
  const m = material.trim().toLowerCase().replace(/_/g, ' ') || '<material>'
  return `# 目安のテンプレート。material名の表記はSkriptのアイテムエイリアス一覧で要確認。
on right click holding ${m}:
    if name of player's tool is "${displayName}":
        cancel event
        if player has permission "mce.tool.${toolCode}":
            # ここに実際の処理を書く
        else:
            send "&cこのツールは購入していません" to player
`
}

export default function ToolAdmin() {
  const { user } = useSession()
  const dialogs = useDialogs()
  const [f, setF] = useState({ code: '', material: '', name: '', lore: '', cmd: '', desc: '' })
  const [out, setOut] = useState<{ yaml: string; skript: string } | null>(null)
  const [catalog, setCatalog] = useState<Json[] | null>(null)
  const set = (k: keyof typeof f, v: string) => setF((c) => ({ ...c, [k]: v }))

  useEffect(() => {
    if (!user?.is_admin) return
    void (async () => {
      const { res, data } = await api('/api/admin/tool-catalog')
      setCatalog(res.ok && Array.isArray(data) ? data : [])
    })()
  }, [user?.is_admin])

  function generate() {
    const code = f.code.trim(), material = f.material.trim(), name = f.name.trim()
    if (!code || !material || !name) return void dialogs.alert('tool_code・material・display_name は必須です')
    if (!/^[a-zA-Z0-9_]+$/.test(code)) return void dialogs.alert('tool_code は英数字とアンダースコアのみ使用してください（ファイル名になるため）')
    setOut({
      yaml: buildYaml({ material, displayName: name, lore: f.lore.split('\n').map((l) => l.trim()).filter(Boolean), cmd: f.cmd.trim(), description: f.desc.trim() }),
      skript: buildSkript(code, material, name),
    })
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      void dialogs.alert('コピーに失敗しました。手動で選択してコピーしてください。')
    }
  }

  return (
    <AdminShell title="ツールカタログ" wide>
      <Muted className="leading-relaxed">
        ここで生成した YAML / Skript は、このサイトからは一切書き込まれません（Web とマイクラサーバーは別マシンのため）。生成されたテキストをコピーして、サーバー側に手動で配置してください。
      </Muted>
      <div className="flex flex-col gap-5 md:grid md:grid-cols-2 md:items-start">
        <Card>
          <Heading>ツールの内容を入力</Heading>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); generate() }}>
            <Field label="tool_code（ファイル名にもなる。英数字とアンダースコアのみ推奨）"><NativeInput placeholder="例: worldedit_command" value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
            <Field label="material（Bukkitのアイテム名）"><NativeInput placeholder="例: DIAMOND" value={f.material} onChange={(e) => set('material', e.target.value)} /></Field>
            <Field label="display_name（&で色コード可）"><NativeInput placeholder="例: &b&lWorldEdit command&7(右クリック)" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="lore（説明文、1行ずつ改行で入力）"><Textarea rows={3} placeholder="クリックでWEの主要コマンドを選択し使用します" value={f.lore} onChange={(e) => set('lore', e.target.value)} /></Field>
            <Field label="custom_model_data（任意・数値。リソースパック側と番号を合わせる）"><NativeInput type="number" placeholder="例: 1005" value={f.cmd} onChange={(e) => set('cmd', e.target.value)} /></Field>
            <Field label="description（出品プルダウンに出る説明・任意）"><NativeInput placeholder="例: WorldEdit主要コマンドの選択メニューを開く" value={f.desc} onChange={(e) => set('desc', e.target.value)} /></Field>
            <Btn type="submit" variant="primary" size="lg">生成する</Btn>
          </form>
        </Card>

        <div className="flex flex-col gap-5">
          {out && (
            <>
              <Card>
                <Heading right={<Btn size="sm" onClick={() => copy(out.yaml)}>コピー</Btn>}>plugins/MCEconomy/tools/&lt;tool_code&gt;.yml</Heading>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-xs">{out.yaml}</pre>
              </Card>
              <Card>
                <Heading right={<Btn size="sm" onClick={() => copy(out.skript)}>コピー</Btn>}>Skriptテンプレート（挙動は要実装）</Heading>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 text-xs">{out.skript}</pre>
              </Card>
            </>
          )}
          <Card>
            <Heading>登録済みカタログ（参照用）</Heading>
            {catalog?.length === 0 && <Muted>まだ登録されたツールがありません。</Muted>}
            <ul className="flex flex-col gap-2">
              {catalog?.map((c) => (
                <li key={c.tool_code} className="rounded-xl bg-black/20 px-3 py-2 text-xs">
                  <div className="flex justify-between"><b className="font-mono">{c.tool_code}</b><span className="text-white/50">{c.material}</span></div>
                  <div className="text-white/80">{c.display_name}</div>
                  {c.description && <div className="text-[10px] text-white/40">{c.description}</div>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </AdminShell>
  )
}
