// 一括給付の入力(貼り付け / CSV)を、API に渡す行の配列へ変える。
export type BulkRow = { to: string; amount?: string; reason?: string }

/** 1行1人: 「名前またはUUID,金額,理由(省略可)」。カンマ・タブ区切り。空行・# で始まる行・先頭の見出し行は無視する。 */
export function parseBulkText(text: string): BulkRow[] {
  const rows: BulkRow[] = []
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const cols = splitLine(line)
    // 見出し行(「名前,金額,理由」など): 先頭行で、2列目が数字でなく「金額/amount」を含むときだけ読み飛ばす
    if (rows.length === 0 && i < 3 && cols[1] !== undefined && !/^[\d,\s]+$/.test(cols[1]) && /金額|amount/i.test(cols[1])) return
    const amount = cols[1]?.replace(/[,\s]/g, '')
    rows.push({ to: cols[0] ?? '', ...(amount ? { amount } : {}), ...(cols.length > 2 && cols.slice(2).join(',').trim() ? { reason: cols.slice(2).join(',').trim() } : {}) })
  })
  return rows
}

// 引用符("...")つきのセルにも対応した、カンマ/タブ分割
function splitLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"' && cur === '') quoted = true
    else if (ch === ',' || ch === '\t') { out.push(cur.trim()); cur = '' }
    else cur += ch
  }
  out.push(cur.trim())
  return out
}
