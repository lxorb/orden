import { findLinks, rowsOf } from '@orden/markdown/links'

const LINES = 2
const LONGEST = 160
function plain(line: string): string {
  return line
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)/, '')
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => (alias ?? target).trim())
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|==|\*|_|`)(.+?)\1/g, '$2')
    .trim()
}
export function cardLines(text: string, name: string): string[] {
  const lines: string[] = []
  for (const row of rowsOf(text)) {
    if (row.matter || row.code) continue
    const line = plain(row.text)
    if (!line || (lines.length === 0 && line.toLowerCase() === name.toLowerCase())) continue
    lines.push(line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line)
    if (lines.length === LINES) break
  }
  return lines
}
export function cardTarget(body: string): string | null {
  const rows = rowsOf(body)
  const links = findLinks(body).filter((link) => link.kind === 'wikilink' && !link.embed && !rows[link.line]?.quoted)
  return links.find((link) => link.target)?.target ?? null
}
