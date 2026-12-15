export const ITEM_TYPE_LABELS: Record<string, string> = {
  world_data: 'ワールド',
  skin: 'スキン',
  media: 'メディア',
  blueprint: '設計図',
  tool: 'ツール',
}

export const ITEM_TYPE_LABELS_LONG: Record<string, string> = {
  world_data: 'ワールドデータ',
  skin: 'スキン',
  media: 'メディア',
  blueprint: '設計図',
  tool: 'ツール',
}

type Edition = { edition_type: string; remaining?: number; max_editions?: number }
export const isSoldOut = (l: Edition) => l.edition_type !== 'unlimited' && Number(l.remaining) <= 0
export function editionLabel(l: Edition, unlimited = '無制限') {
  if (l.edition_type === 'unique') return '1点物'
  if (l.edition_type === 'unlimited') return unlimited
  return `残り ${l.remaining} / ${l.max_editions}`
}
