import { links } from '../../link-index/src/api'
import { entryOnDisk, isMarkdownPath, log } from '../../platform/src/api'
import { changeText, copyPath, type HoldsOpen, turned, unwritten } from '../../file-writes/src/api'
import { services } from './services'
import { filesOf } from './space-files.svelte'

interface Leaves extends HoldsOpen {
  noteText(path: string): Promise<string | null>
  fileCame(path: string, kind: 'file' | 'folder', back: null): Promise<void>
}
export interface Wrote {
  path: string
  before: string
  after: string
}
export async function leavingSpace(ws: Leaves, from: string, folder: string, to: string) {
  const entry = await entryOnDisk(from)
  const back = await services().chatsCarried(from, folder)
  const along = entry.is_dir ? from : undefined
  const plans: (Wrote & { note: string; carry: { from: string; to: string }[] })[] = []
  for (const { path: note } of filesOf(entry).filter((one) => isMarkdownPath(one.path))) {
    const before = await ws.noteText(note)
    const path = to + note.slice(entry.path.length)
    const left = before === null ? null : await links.leaving(before, note, path, along)
    if (before !== null && left) plans.push({ path, note, before, after: left.text, carry: left.carry })
  }
  const carry = async (): Promise<{ wrote?: Wrote[] }> => {
    for (const one of plans.flatMap((plan) => plan.carry)) {
      await copyPath(one.from, one.to).then(
        () => ws.fileCame(one.to, 'file', null),
        () => undefined,
      )
    }
    const wrote: Wrote[] = []
    for (const one of plans.filter((plan) => plan.after !== plan.before)) {
      const done = await changeText(ws, one.path, turned(one.before, one.after), { at: one.note })
        .catch(unwritten)
        .catch((error: unknown) => log('error', `links in ${one.path} not rewritten after its move - ${String(error)}`))
      if (done && done.kind !== 'left') wrote.push({ path: one.path, before: done.before, after: done.after })
    }
    return wrote.length ? { wrote } : {}
  }
  return { back, carry }
}
