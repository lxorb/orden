import { isPdfTarget } from '@orden/markdown/links'
import { forReader, invoke, breathe, mark, oneAtATime, waited } from '../../platform/src/api'
import { startup } from '../../launch/src/api'
import type { Entry } from '@orden/contracts'
import { openDocument } from './document'
import { textOnPaper } from './find'
import { type Paper, paperFromStore, paperRead, papersFor, papersListed, papersUnread } from './papers'
import type { PaperText } from './text-cache'

const PAGES = 400
const A_PAPER = 2_000_000
const SETTLE = 1500
let asked: { root: string; seen: string } | null = null
export async function readPapers(root: string, files: readonly Entry[]): Promise<void> {
  const seen = files
    .flatMap((one) => (isPdfTarget(one.name) || one.paper ? `${one.path} ${one.modified}` : []))
    .join('\n')
  if (asked?.root === root && asked.seen === seen) return
  asked = { root, seen }
  await pass()
}
export async function papersChanged(): Promise<void> {
  if (asked) await pass()
}
const pass = oneAtATime(async () => {
  await startup.turn('search')
  if (!asked) return
  const { root, seen } = asked
  const here = () => asked?.root === root
  const tree = seen ? await invoke<Entry>('read_tree', { root, options: { papers: true } }).catch(() => null) : NOTHING
  if (!here()) return
  if (!tree) {
    asked = null
    return
  }
  const listed = new Map(pdfsIn(tree))
  mark(`papers: ${listed.size} in the space`)
  await papersListed(root, listed)
  await papersFor(root)
  const sparing = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true
  for (const paper of papersUnread(root)) {
    if (!here()) return
    await paperFromStore(paper.path)
    if (paper.read || sparing) continue
    await paperRead(paper, await wordsOf(paper))
    await breathe()
  }
  mark('papers read')
  await waited(SETTLE)
})
const NOTHING: Pick<Entry, 'children'> = { children: [] }
const pdfsIn = ({ children }: Pick<Entry, 'children'>): [string, number][] =>
  children.flatMap((one) =>
    one.is_dir ? pdfsIn(one) : isPdfTarget(one.name) ? [[one.path, one.modified] as const] : [],
  )
async function wordsOf({ path, modified }: Paper): Promise<PaperText | null> {
  const held = await openDocument(forReader(path)).catch(() => null)
  if (!held) return null
  const words: PaperText = { path, hash: held.hash, modified, pages: [], characters: 0 }
  try {
    for (let number = 1; number <= Math.min(held.doc.numPages, PAGES); number++) {
      const page = await held.doc.getPage(number)
      const { items } = await page.getTextContent()
      page.cleanup()
      const text = textOnPaper(items)
      if (words.characters + text.length > A_PAPER) break
      words.pages.push([number, text])
      words.characters += text.length
      await breathe()
    }
  } catch {
    // A paper that falls apart half way through has the pages it gave up until
    // then, which is more than it had before.
  } finally {
    await held.close()
  }
  return words
}
