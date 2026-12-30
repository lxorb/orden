import type { Edit } from '@orden/scan/search/replace'
import { unixLines } from '../../documents/src/api'
import { changeText } from '../../file-writes/src/api'
import { joinPath, look, PAD_NOTE } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { closeScratchpad, padPlaces, padRoot, showScratchpad } from './is.svelte'
import { joined } from './words'

export const handing: { over: Promise<unknown> | null } = { over: null }
export async function handedOver(): Promise<void> {
  while (handing.over) await handing.over
}
class Scratchpad {
  line: number | null = null
  async where(): Promise<string> {
    const { loose } = await padPlaces()
    const root = padRoot()
    return root === null ? loose : joinPath(root, PAD_NOTE)
  }
  async loose(): Promise<string> {
    return (await padPlaces()).loose
  }
  show(line: number | null = null, take = true) {
    this.line = line
    showScratchpad(take)
  }
  async asNote(): Promise<void> {
    const path = await this.where()
    closeScratchpad()
    await workspace.open(path, { asNote: true })
  }
  async text(): Promise<string> {
    return (await workspace.noteText(await this.where())) ?? ''
  }
  async append(words: string): Promise<void> {
    const path = await this.where()
    const { kind } = await changeText(workspace, path, (now) => joined(now, words))
    if (kind === 'left') throw new Error(`${path} would not read`)
  }
  async onDisk(): Promise<string> {
    const path = await this.loose()
    const open = workspace.documentAt(path)
    if (open?.dirty) await workspace.saveNow(open, path)
    const read = await look(path)
    if (read.kind !== 'text') throw new Error(`${path} would not read`)
    return unixLines(read.text)
  }
  async arrived(over: string, edits: readonly Edit[]): Promise<string | null> {
    const { kind, after } = await changeText(workspace, await this.loose(), (_now, past) => past(over, edits), {
      arrived: true,
    })
    return kind === 'written' ? after : null
  }
}
export const scratchpad = new Scratchpad()
