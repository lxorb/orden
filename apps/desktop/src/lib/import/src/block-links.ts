const EMBED = String.raw`\{\{\s*(?:\[\[)?embed(?:-path)?(?:\]\])?\s*:?\s*`
export const BLOCK_EMBED = new RegExp(String.raw`${EMBED}\(\(([^()\s]+)\)\)\s*\}\}`, 'gi')
const PAGE_EMBED = new RegExp(String.raw`${EMBED}\[\[([^\]\n]+)\]\]\s*\}\}`, 'gi')
const LABELLED_BLOCK = /\[([^\]\n]+)\]\(\(\(([^()\s]+)\)\)\)/g
const BLOCK = /\(\(([^()\s]+)\)\)/g
const LABELLED_PAGE = /\[([^\]\n]+)\]\(\[\[([^\]\n]+)\]\]\)/g
const PAGE = /\[\[([^[\]\n]+)\]\]/g
const HIGHLIGHT = /\^\^([^^]+)\^\^/g
export interface Graph {
  block: (id: string, words?: string) => string | null
  page: (name: string, words?: string | null, embed?: boolean) => string
}
export const graphLinks = (text: string, { block, page }: Graph): string =>
  text
    .replace(HIGHLIGHT, '==$1==')
    .replace(LABELLED_BLOCK, (whole, words: string, id: string) => block(id, words) ?? whole)
    .replace(BLOCK_EMBED, (whole, id: string) => block(id) ?? whole)
    .replace(BLOCK, (whole, id: string) => block(id) ?? whole)
    .replace(PAGE_EMBED, (_whole, name: string) => page(name, null, true))
    .replace(LABELLED_PAGE, (_whole, words: string, name: string) => page(name, words))
    .replace(PAGE, (whole, name: string) => (name.includes('|') ? whole : page(name)))
