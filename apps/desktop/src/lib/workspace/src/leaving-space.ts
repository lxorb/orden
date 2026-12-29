import { keptAway } from '../../away/src/api'
import { links } from '../../link-index/src/api'
import { entryOnDisk, isMarkdownPath, log, onDisk, removeTaking } from '../../platform/src/api'
import { changeText, copyPath, type HoldsOpen, turned, unwritten } from '../../file-writes/src/api'
import type { Rewrote } from '../../file-undo/src/api'
import { services, type Workspace } from './services'
import { filesOf } from './space-files.svelte'
import type { Shifted } from './relocating'

type Leaves = HoldsOpen & Pick<Workspace, 'noteText' | 'fileCame'>
type Turn = Rewrote & { note?: string }
export async function turnWords(ws: HoldsOpen, turns: readonly Turn[]): Promise<Rewrote[]> {
  const wrote: Rewrote[] = []
  for (const { path, note = path, before, after } of turns) {
    const done = await changeText(ws, path, turned(before, after), { at: note })
      .catch(unwritten)
      .catch((error: unknown) => log('error', `links in ${path} not rewritten after its move - ${String(error)}`))
    if (done && done.kind !== 'left') wrote.push({ path, before: done.before, after: done.after })
  }
  return wrote
}
async function pictureCame(from: string, to: string): Promise<boolean> {
  try {
    await copyPath(from, to)
    return true
  } catch (error) {
    if ((await onDisk(to)) !== 'there' && (await onDisk(from)) !== 'gone') throw error
    return false
  }
}
export async function leavingSpace(ws: Leaves, from: string, folder: string, to: string) {
  const entry = await entryOnDisk(from)
  const chatsBack = await services().chatsCarried(from, folder)
  const along = entry.is_dir ? from : undefined
  const words: Turn[] = []
  const came = new Set<string>()
  const pictures: Shifted[] = []
  const bring = async (some: readonly Shifted[]) => {
    for (const { from, to } of some) if (await pictureCame(from, to)) came.add(to)
  }
  const back = async () => {
    for (const path of came) await removeTaking(path).catch(() => log('warn', `${path} stays without its note`))
    await chatsBack()
  }
  try {
    const notes = filesOf(entry).flatMap(({ path }) => (isMarkdownPath(path) ? [path] : []))
    await keptAway.bringAhead(notes)
    for (const note of notes) {
      const before = await ws.noteText(note)
      const path = to + note.slice(entry.path.length)
      const left = before === null ? null : await links.leaving(before, note, path, along)
      if (before === null || !left) continue
      if (left.text !== before) words.push({ path, note, before, after: left.text })
      pictures.push(...left.carry)
      await bring(left.carry)
    }
  } catch (error) {
    await back()
    throw error
  }
  const carry = async (): Promise<{ wrote?: Rewrote[] }> => {
    await bring(pictures).catch((error: unknown) => log('warn', `a picture stays behind - ${String(error)}`))
    for (const path of came) await ws.fileCame(path, 'file', null)
    const wrote = await turnWords(ws, words)
    return wrote.length ? { wrote } : {}
  }
  return { back, words, carry }
}
