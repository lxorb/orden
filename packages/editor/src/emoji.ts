import { emojiTable, loadEmoji } from '@orden/markdown/engines'

export function emojiFor(shortcode: string): string | null {
  const table = emojiTable()
  if (!table) {
    void loadEmoji()
    return null
  }
  return table.get(shortcode) ?? null
}
